import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { MIGRATIONS_DIR, migrate } from '../../scripts/db/migrate.js';
import { AlmacenRedisPostgres } from '../../apps/api/src/modules/carrito/infraestructura/almacen-redis-postgres.js';
import { CarritoService } from '../../apps/api/src/modules/carrito/aplicacion/carrito.service.js';
import { OlvidarClienteEliminado } from '../../apps/api/src/modules/carrito/aplicacion/olvidar-cliente.js';
import { ConflictoCarrito } from '../../apps/api/src/modules/carrito/aplicacion/puertos.js';
import type { Carrito } from '../../apps/api/src/modules/carrito/dominio/tipos.js';
import { CotizadorPromociones } from '../../apps/api/src/modules/promociones/index.js';

// T007 (migración 030), T008 (almacén Redis + Postgres), T012 (dos dispositivos), T013 (purga)
// y T014 (borrar el carrito de una cuenta eliminada).
const prefijo = 'cafeteria:test';
const T0 = new Date('2026-12-01T15:00:00.000Z');

const completo: Carrito = {
  cuentaId: 'cuenta-1',
  lineas: [
    {
      productoId: 'cafe',
      cantidad: 2,
      agregadaEn: T0,
      vista: { precioBaseCentavos: 250, promocionIds: ['navidad'] },
    },
    { productoId: 'pan', cantidad: 1, agregadaEn: new Date('2026-12-01T15:05:00.000Z') },
  ],
  codigoCupon: 'NAVIDAD',
  ultimaEliminacion: {
    tipo: 'linea',
    linea: { productoId: 'jugo', cantidad: 1, agregadaEn: T0 },
    posicion: 2,
  },
  ultimaActividad: new Date('2026-12-01T15:10:00.000Z'),
  version: 0,
};

describe('T007/T008/T012/T013 — almacén del carrito con Redis y Postgres reales', () => {
  let infrastructure: Infrastructure;
  let pool: Pool;
  let redis: ReturnType<typeof createClient>;
  let almacen: AlmacenRedisPostgres;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    const r = await migrate({ databaseUrl: infrastructure.databaseUrl, directory: MIGRATIONS_DIR });
    expect(r.applied).toContain('030');
    pool = new Pool({ connectionString: infrastructure.databaseUrl, max: 6 });
    redis = createClient({ url: infrastructure.redisUrl });
    await redis.connect();
    almacen = new AlmacenRedisPostgres(pool, redis, { prefijo });
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE cart.carts');
    await redis.flushDb();
  });
  afterAll(async () => {
    try {
      redis?.destroy();
      await pool?.end();
    } finally {
      await infrastructure?.stop();
    }
  });

  const clave = (cuentaId: string) => `${prefijo}:carrito:${cuentaId}`;

  test('guardar un carrito nuevo le da la versión 1 y se lee igual (fechas incluidas)', async () => {
    const guardado = await almacen.guardar(completo);
    expect(guardado).toEqual({ ...completo, version: 1 });
    expect(await almacen.obtener('cuenta-1')).toEqual(guardado);
    expect((await almacen.obtener('cuenta-1'))?.lineas[1]?.agregadaEn).toBeInstanceOf(Date);
    expect(await almacen.obtener('otra-cuenta')).toBeUndefined();
  });

  test('T017: los pedidos atendidos se conservan en Redis y en Postgres', async () => {
    const guardado = await almacen.guardar({
      ...completo,
      lineas: [],
      pedidosAtendidos: ['pedido-1', 'pedido-2'],
    });
    expect((await almacen.obtener('cuenta-1'))?.pedidosAtendidos).toEqual(['pedido-1', 'pedido-2']);
    await redis.del(clave('cuenta-1'));
    expect(await almacen.obtener('cuenta-1')).toEqual(guardado);
  });

  test('la lectura sale de Redis; si falta, la repone desde Postgres', async () => {
    await almacen.guardar(completo);
    await pool.query(
      `UPDATE cart.carts SET documento = '{"lineas":[]}' WHERE cuenta_id = 'cuenta-1'`,
    );
    expect((await almacen.obtener('cuenta-1'))?.lineas).toHaveLength(2); // copia de Redis
    await redis.del(clave('cuenta-1'));
    expect((await almacen.obtener('cuenta-1'))?.lineas).toEqual([]); // fuente de verdad
    expect(await redis.exists(clave('cuenta-1'))).toBe(1); // repuesta
  });

  test('la copia de Redis caduca a los 30 días sin actividad', async () => {
    await almacen.guardar(completo);
    const ttl = await redis.ttl(clave('cuenta-1'));
    expect(ttl).toBeGreaterThan(29 * 86_400);
    expect(ttl).toBeLessThanOrEqual(30 * 86_400);
  });

  test('bloqueo optimista: una versión vieja se rechaza', async () => {
    const v1 = await almacen.guardar(completo);
    await almacen.guardar({ ...v1, lineas: [] });
    await expect(almacen.guardar({ ...v1, codigoCupon: 'OTRO' })).rejects.toThrow(ConflictoCarrito);
    await expect(almacen.guardar(completo)).rejects.toThrow(ConflictoCarrito); // otra versión 0
  });

  test('dos guardados a la vez sobre la misma versión: solo uno gana', async () => {
    const v1 = await almacen.guardar(completo);
    const r = await Promise.allSettled([
      almacen.guardar({ ...v1, codigoCupon: 'A' }),
      almacen.guardar({ ...v1, codigoCupon: 'B' }),
    ]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect((await almacen.obtener('cuenta-1'))?.version).toBe(2);
  });

  test('una copia vieja en Redis se corrige sola tras el conflicto', async () => {
    const v1 = await almacen.guardar(completo);
    const v2 = await almacen.guardar({ ...v1, codigoCupon: 'NUEVO' });
    // Simula una copia vieja (p. ej. tras una caída de Redis durante una escritura).
    await redis.set(clave('cuenta-1'), JSON.stringify({ ...v1, version: 1 }));
    const leido = await almacen.obtener('cuenta-1');
    expect(leido?.version).toBe(1);
    await expect(almacen.guardar(leido as Carrito)).rejects.toThrow(ConflictoCarrito);
    expect(await almacen.obtener('cuenta-1')).toEqual(v2);
  });

  test('una lectura lenta no puede dejar en Redis una versión más vieja', async () => {
    const v1 = await almacen.guardar(completo);
    await almacen.guardar({ ...v1, codigoCupon: 'NUEVO' });
    // Carrera: alguien leyó v1 de Postgres antes del último guardado e intenta copiarlo a Redis.
    const interno = almacen as unknown as { escribirRedis(c: Carrito): Promise<void> };
    await interno.escribirRedis(v1);
    const copia = JSON.parse((await redis.get(clave('cuenta-1'))) ?? '{}') as Carrito;
    expect(copia.version).toBe(2);
    expect(copia.codigoCupon).toBe('NUEVO');
  });

  test('con Redis caído, todo funciona solo con Postgres', async () => {
    const caido: ReturnType<typeof createClient> = createClient({ url: infrastructure.redisUrl });
    await caido.connect();
    caido.destroy();
    const sinRedis = new AlmacenRedisPostgres(pool, caido, { prefijo });
    const v1 = await sinRedis.guardar(completo);
    expect(await sinRedis.obtener('cuenta-1')).toEqual(v1);
    await expect(sinRedis.guardar(completo)).rejects.toThrow(ConflictoCarrito);
    // Borrar sí exige la copia: falla para que se reintente, aunque Postgres ya quedó limpio.
    await expect(sinRedis.borrar('cuenta-1')).rejects.toThrow();
    expect(await sinRedis.obtener('cuenta-1')).toBeUndefined();
  });

  test('T014: cliente.eliminado borra el carrito de su cuenta en Postgres y Redis', async () => {
    await almacen.guardar(completo);
    await almacen.guardar({ ...completo, cuentaId: 'cuenta-2' });
    const olvidar = new OlvidarClienteEliminado({
      almacen,
      cuentas: { cuentaDe: (p) => Promise.resolve(p === 'persona-1' ? 'cuenta-1' : null) },
    });
    expect(await olvidar.manejar({ personaId: 'persona-1' })).toBe('borrado');
    expect(await olvidar.manejar({ personaId: 'persona-1' })).toBe('borrado'); // repetido
    expect(await almacen.obtener('cuenta-1')).toBeUndefined();
    expect(await redis.exists(clave('cuenta-1'))).toBe(0);
    const { rowCount } = await pool.query("SELECT 1 FROM cart.carts WHERE cuenta_id = 'cuenta-1'");
    expect(rowCount).toBe(0);
    expect(await almacen.obtener('cuenta-2')).toBeDefined();
  });

  test('borrar elimina el carrito de Postgres y de Redis', async () => {
    await almacen.guardar(completo);
    await almacen.borrar('cuenta-1');
    expect(await almacen.obtener('cuenta-1')).toBeUndefined();
    expect(await redis.exists(clave('cuenta-1'))).toBe(0);
  });

  test('T013: la purga borra solo los carritos sin actividad desde la fecha límite', async () => {
    await almacen.guardar({
      ...completo,
      cuentaId: 'vieja',
      ultimaActividad: new Date('2026-10-01T00:00:00Z'),
    });
    await almacen.guardar({ ...completo, cuentaId: 'reciente' });
    expect(await almacen.purgarCaducados(new Date('2026-11-01T00:00:00Z'))).toBe(1);
    expect(await almacen.obtener('vieja')).toBeUndefined();
    expect(await redis.exists(clave('vieja'))).toBe(0);
    expect(await almacen.obtener('reciente')).toBeDefined();
  });

  test('T012: dos dispositivos añaden a la vez al mismo carrito y no se pierde nada', async () => {
    const catalogo = {
      productos: (ids: readonly string[]) =>
        Promise.resolve(
          new Map(
            ids.map((id) => [
              id,
              {
                productoId: id,
                nombre: id,
                estado: 'disponible' as const,
                precioBaseCentavos: 100,
                categoriaIds: [],
                menuId: 'm',
                dentroDeHorario: true,
              },
            ]),
          ),
        ),
    };
    const precios = new CotizadorPromociones(
      { candidatas: () => Promise.resolve([]) },
      {
        limitador: {
          estaBloqueado: () => Promise.resolve(false),
          registrarFallo: () => Promise.resolve(),
        },
      },
    );
    const dispositivo = () =>
      new CarritoService({
        almacen: new AlmacenRedisPostgres(pool, redis, { prefijo }),
        catalogo,
        precios,
      });
    const productos = ['a', 'b', 'c', 'd', 'a', 'b'];
    const resultados = await Promise.allSettled(
      productos.map((p) => dispositivo().agregar('cuenta-1', p, 1)),
    );
    const aceptados = resultados.filter((r) => r.status === 'fulfilled').length;
    const rechazados = resultados.filter((r) => r.status === 'rejected');
    // Un rechazo solo puede ser por conflicto tras agotar los reintentos, nunca otro error.
    rechazados.forEach((r) =>
      expect(r.status === 'rejected' && r.reason).toBeInstanceOf(ConflictoCarrito),
    );
    expect(aceptados).toBeGreaterThan(0);
    const vista = await dispositivo().ver('cuenta-1');
    // Cada añadido aceptado queda reflejado exactamente una vez: ninguno se pierde ni se duplica.
    expect(vista.lineas.reduce((s, l) => s + l.cantidad, 0)).toBe(aceptados);
    expect((await almacen.obtener('cuenta-1'))?.version).toBe(vista.version);
  });
});
