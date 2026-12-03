import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { MIGRATIONS_DIR, migrate } from '../../scripts/db/migrate.js';
import {
  DemasiadosIntentosCupon,
  crearPromociones,
} from '../../apps/api/src/modules/promociones/index.js';

// Conexión del módulo Promociones para la raíz de composición (tarea «conectar el módulo»).
const AHORA = new Date('2026-12-23T15:00:00.000Z');
const cafe = {
  productoId: 'cafe',
  categoriaIds: ['calientes'],
  menuId: 'desayuno',
  cantidad: 2,
  precioBaseCentavos: 250,
};

describe('crearPromociones — módulo conectado con Postgres y Redis reales', () => {
  let infrastructure: Infrastructure;
  let pool: Pool;
  let redis: ReturnType<typeof createClient>;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    await migrate({ databaseUrl: infrastructure.databaseUrl, directory: MIGRATIONS_DIR });
    pool = new Pool({ connectionString: infrastructure.databaseUrl, max: 4 });
    redis = createClient({ url: infrastructure.redisUrl });
    await redis.connect();
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE promotions.promotions CASCADE');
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

  const crear = () =>
    crearPromociones({ pool, redis, prefijo: 'cafeteria:test', reloj: () => AHORA });

  test('una promoción creada con el administrador se aplica al cotizar', async () => {
    const promociones = crear();
    await promociones.administrar.crear(
      {
        nombre: 'Navidad',
        valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
        alcance: { productoIds: [], categoriaIds: ['calientes'], menuIds: [] },
        inicio: new Date('2026-12-20T05:00:00.000Z'),
        fin: new Date('2026-12-26T05:00:00.000Z'),
        prioridad: 0,
        acumulable: false,
        cupon: { codigo: 'NAVIDAD', limiteUsos: 1 },
      },
      'admin-1',
    );
    const c = await promociones.cotizador.cotizar({
      lineas: [cafe],
      codigoCupon: 'navidad',
      sujeto: 'cuenta-1',
    });
    expect(c).toMatchObject({ descuentoCentavos: 100, totalCentavos: 400 });
    expect(c.cupon).toMatchObject({ estado: 'aplicado' });
  });

  test('crear, editar y cambiar de estado invalidan la caché al momento', async () => {
    const promociones = crear();
    expect((await promociones.cotizador.cotizar({ lineas: [cafe] })).descuentoCentavos).toBe(0);
    const datos = {
      nombre: 'Navidad',
      valor: { tipo: 'porcentaje' as const, puntosBasicos: 2000 },
      alcance: { productoIds: [], categoriaIds: ['calientes'], menuIds: [] },
      inicio: new Date('2026-12-20T05:00:00.000Z'),
      fin: new Date('2026-12-26T05:00:00.000Z'),
      prioridad: 0,
      acumulable: false,
    };
    const p = await promociones.administrar.crear(datos, 'admin-1');
    expect((await promociones.cotizador.cotizar({ lineas: [cafe] })).descuentoCentavos).toBe(100);
    const editada = await promociones.administrar.actualizar(
      p.id,
      p.version,
      { ...datos, valor: { tipo: 'porcentaje', puntosBasicos: 5000 } },
      'admin-1',
    );
    expect((await promociones.cotizador.cotizar({ lineas: [cafe] })).descuentoCentavos).toBe(250);
    await promociones.administrar.cambiarEstado(editada.id, editada.version, 'pausar', 'admin-1');
    expect((await promociones.cotizador.cotizar({ lineas: [cafe] })).descuentoCentavos).toBe(0);
    expect((await promociones.administrar.obtener(p.id))?.estado).toBe('pausada');
    const pausadas = await promociones.administrar.listar({ estado: 'pausada' });
    expect(pausadas.map((x) => x.id)).toEqual([p.id]);
  });

  test('los intentos fallidos de cupón se limitan con Redis', async () => {
    const promociones = crear();
    for (let i = 0; i < 10; i += 1)
      await promociones.cotizador.cotizar({
        lineas: [cafe],
        codigoCupon: `MAL${String(i)}`,
        sujeto: 'ip-1',
      });
    await expect(
      promociones.cotizador.cotizar({ lineas: [cafe], codigoCupon: 'OTRO', sujeto: 'ip-1' }),
    ).rejects.toThrow(DemasiadosIntentosCupon);
  });

  test('expone el consumo de usos para Pedidos y el historial para Reportes', async () => {
    const promociones = crear();
    const p = await promociones.administrar.crear(
      {
        nombre: 'Cupón',
        valor: { tipo: 'monto_fijo', centavos: 50 },
        alcance: { productoIds: ['cafe'], categoriaIds: [], menuIds: [] },
        inicio: new Date('2026-12-20T05:00:00.000Z'),
        fin: new Date('2026-12-26T05:00:00.000Z'),
        prioridad: 0,
        acumulable: false,
        cupon: { codigo: 'UNICO', limiteUsos: 1 },
      },
      'admin-1',
    );
    expect(await promociones.usos.registrarUsos('pedido-1', [p.id])).toEqual({ ok: true });
    expect(await promociones.usos.registrarUsos('pedido-2', [p.id])).toEqual({
      ok: false,
      agotadas: [p.id],
    });
    await promociones.usos.liberarUsos('pedido-1');
    expect(await promociones.usos.registrarUsos('pedido-2', [p.id])).toEqual({ ok: true });
    expect((await promociones.administrar.historial(p.id)).map((c) => c.accion)).toEqual(['crear']);
  });
});
