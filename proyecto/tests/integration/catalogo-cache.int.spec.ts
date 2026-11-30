import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { CatalogoCache } from '../../apps/api/src/modules/catalogo/catalogo.cache.js';
import type { DatosPublicosCacheados } from '../../apps/api/src/modules/catalogo/catalogo.cache.js';

const datosConPrecio = (precioCentavos: number): DatosPublicosCacheados => ({
  menus: [
    {
      menuId: 'm1',
      versionNumero: 1,
      publicadaEn: '2026-11-29T12:00:00.000Z',
      instantanea: {
        menuId: 'm1',
        nombre: 'Menú [Ensayo]',
        descripcion: '',
        horarios: [],
        categorias: [
          {
            id: 'c1',
            nombre: 'Bebidas',
            orden: 0,
            productos: [
              {
                id: 'p1',
                nombre: 'Café [Ensayo]',
                descripcion: '',
                precioCentavos,
                imagenNombre: null,
                textoAlternativo: 'Taza de ensayo',
                alergenos: [],
                orden: 0,
              },
            ],
          },
        ],
      },
    },
  ],
  disponibilidadPorProducto: { p1: { disponibilidad: 'disponible', existencias: null } },
});

describe('T007 — caché Redis versionada del catálogo público', () => {
  let infrastructure: Infrastructure;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
  });

  afterAll(async () => {
    await infrastructure?.stop();
  });

  test('sirve desde caché en lecturas repetidas y refleja cambios en menos de 10 segundos', async () => {
    const cache = new CatalogoCache({
      redisUrl: infrastructure.redisUrl,
      prefix: `test:catalogo:${randomUUID()}`,
      ttlSeconds: 60,
    });
    try {
      let cargas = 0;
      const primero = await cache.obtenerOCargar(async () => {
        cargas += 1;
        return datosConPrecio(250);
      });
      const segundo = await cache.obtenerOCargar(async () => {
        cargas += 1;
        return datosConPrecio(999);
      });
      expect(cargas).toBe(1);
      expect(primero.menus[0]!.instantanea.categorias[0]!.productos[0]!.precioCentavos).toBe(250);
      expect(segundo.menus[0]!.instantanea.categorias[0]!.productos[0]!.precioCentavos).toBe(250);

      const inicio = performance.now();
      await cache.invalidar();
      const actualizado = await cache.obtenerOCargar(async () => {
        cargas += 1;
        return datosConPrecio(325);
      });
      const duracionMs = performance.now() - inicio;

      expect(cargas).toBe(2);
      expect(actualizado.menus[0]!.instantanea.categorias[0]!.productos[0]!.precioCentavos).toBe(
        325,
      );
      expect(duracionMs).toBeLessThan(10_000);
    } finally {
      await cache.close();
    }
  });

  test('carrera lectura en curso vs invalidación: la lectura lenta no sobrescribe la versión nueva', async () => {
    const cache = new CatalogoCache({
      redisUrl: infrastructure.redisUrl,
      prefix: `test:catalogo:race:${randomUUID()}`,
      ttlSeconds: 60,
    });
    try {
      let liberarLecturaLenta!: () => void;
      const puerta = new Promise<void>((resolve) => {
        liberarLecturaLenta = resolve;
      });
      let lecturaLentaIniciada!: () => void;
      const inicioConfirmado = new Promise<void>((resolve) => {
        lecturaLentaIniciada = resolve;
      });

      // 1. Arranca una lectura lenta en v0 que devolverá el precio viejo (200).
      const lecturaLenta = cache.obtenerOCargar(async () => {
        lecturaLentaIniciada();
        await puerta;
        return datosConPrecio(200);
      });
      await inicioConfirmado;

      // 2. Mientras la lectura lenta está en vuelo, un administrador publica precio 400 e invalida (v0 -> v1).
      await cache.invalidar();

      // 3. Ahora termina la lectura lenta y escribe el dato viejo (200) bajo la clave v0.
      liberarLecturaLenta();
      await lecturaLenta;

      // 4. Una lectura nueva consulta v1 y obtiene 400 (nunca el 200 obsoleto).
      const fresca = await cache.obtenerOCargar(async () => datosConPrecio(400));
      expect(fresca.menus[0]!.instantanea.categorias[0]!.productos[0]!.precioCentavos).toBe(400);
    } finally {
      await cache.close();
    }
  });

  test('si Redis falla, degrada de forma segura consultando directamente el cargador (PostgreSQL)', async () => {
    const cache = new CatalogoCache({
      redisUrl: 'redis://127.0.0.1:1',
      prefix: `test:catalogo:down:${randomUUID()}`,
      ttlSeconds: 60,
    });
    try {
      const resultado = await cache.obtenerOCargar(async () => datosConPrecio(275));
      expect(resultado.menus[0]!.instantanea.categorias[0]!.productos[0]!.precioCentavos).toBe(275);
      await expect(cache.invalidar()).resolves.toBeUndefined();
    } finally {
      await cache.close();
    }
  });
});
