import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { Pool } from 'pg';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { MIGRATIONS_DIR, migrate } from '../../scripts/db/migrate.js';
import {
  ConflictoVersion,
  PromocionNoEncontrada,
  RepositorioPromociones,
} from '../../apps/api/src/modules/promociones/infraestructura/promociones.repository.js';
import type { DatosPromocion } from '../../apps/api/src/modules/promociones/dominio/promocion.js';

// T018 (usos de cupón, idempotentes y sin superar el límite) y T020 (auditoría inmutable).
const base: DatosPromocion = {
  nombre: 'Cupón Navidad',
  valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
  alcance: { productoIds: [], categoriaIds: ['calientes'], menuIds: [] },
  inicio: new Date('2026-12-20T05:00:00.000Z'),
  fin: new Date('2026-12-26T05:00:00.000Z'),
  prioridad: 0,
  acumulable: false,
  cupon: { codigo: 'NAVIDAD', limiteUsos: 2 },
};
const SIN_PROMO = '00000000-0000-4000-8000-000000000000';

describe('T018/T020 — usos de cupón y auditoría con Postgres real', () => {
  let infrastructure: Infrastructure;
  let pool: Pool;
  let repo: RepositorioPromociones;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    await migrate({ databaseUrl: infrastructure.databaseUrl, directory: MIGRATIONS_DIR });
    pool = new Pool({ connectionString: infrastructure.databaseUrl, max: 6 });
    repo = new RepositorioPromociones(pool);
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE promotions.promotions CASCADE');
  });
  afterAll(async () => {
    try {
      await pool?.end();
    } finally {
      await infrastructure?.stop();
    }
  });

  const usos = async (id: string) => (await repo.obtener(id))?.usos;

  describe('T018 — registrarUsos / liberarUsos', () => {
    test('consume un uso por pedido y es idempotente', async () => {
      const p = await repo.crear(base, 'admin');
      expect(await repo.registrarUsos('pedido-1', [p.id])).toEqual({ ok: true });
      expect(await repo.registrarUsos('pedido-1', [p.id])).toEqual({ ok: true });
      expect(await usos(p.id)).toBe(1);
    });

    test('al agotarse el límite rechaza el pedido sin consumir nada (todo o nada)', async () => {
      const limitada = await repo.crear(base, 'admin');
      const libre = await repo.crear(
        { ...base, nombre: 'Sin límite', cupon: { codigo: 'LIBRE' } },
        'admin',
      );
      await repo.registrarUsos('p-1', [limitada.id]);
      await repo.registrarUsos('p-2', [limitada.id]);
      expect(await repo.registrarUsos('p-3', [libre.id, limitada.id])).toEqual({
        ok: false,
        agotadas: [limitada.id],
      });
      expect(await usos(limitada.id)).toBe(2);
      expect(await usos(libre.id)).toBe(0);
    });

    test('dos pedidos compiten por el último uso: solo uno lo obtiene', async () => {
      const p = await repo.crear({ ...base, cupon: { codigo: 'ULTIMO', limiteUsos: 1 } }, 'admin');
      const resultados = await Promise.all(
        ['a', 'b', 'c', 'd'].map((pedido) => repo.registrarUsos(`pedido-${pedido}`, [p.id])),
      );
      expect(resultados.filter((r) => r.ok)).toHaveLength(1);
      expect(await usos(p.id)).toBe(1);
    });

    test('el mismo pedido reintentado en paralelo cuenta una sola vez', async () => {
      const p = await repo.crear({ ...base, cupon: { codigo: 'REINTENTO' } }, 'admin');
      await Promise.all([1, 2, 3].map(() => repo.registrarUsos('pedido-x', [p.id, p.id])));
      expect(await usos(p.id)).toBe(1);
    });

    test('una promoción inexistente es un error, no un uso agotado', async () => {
      await expect(repo.registrarUsos('p-1', [SIN_PROMO])).rejects.toThrow(PromocionNoEncontrada);
    });

    test('sin promociones no hace nada', async () => {
      expect(await repo.registrarUsos('p-1', [])).toEqual({ ok: true });
    });

    test('liberarUsos devuelve los usos del pedido y es idempotente', async () => {
      const p = await repo.crear(base, 'admin');
      await repo.registrarUsos('p-1', [p.id]);
      await repo.registrarUsos('p-2', [p.id]);
      await repo.liberarUsos('p-1');
      await repo.liberarUsos('p-1');
      expect(await usos(p.id)).toBe(1);
      expect(await repo.registrarUsos('p-3', [p.id])).toEqual({ ok: true });
      expect(await usos(p.id)).toBe(2);
    });
  });

  describe('T020 — auditoría de cambios (FR-014)', () => {
    test('cada cambio queda registrado con actor, acción y estado antes/después', async () => {
      const creada = await repo.crear(base, 'admin-ana');
      const editada = await repo.actualizar(
        creada.id,
        1,
        { ...base, nombre: 'Cupón Navidad 2' },
        'admin-luis',
      );
      await repo.cambiarEstado(creada.id, editada.version, 'pausar', 'admin-ana');

      const historial = await repo.historial(creada.id);
      expect(historial.map((c) => [c.accion, c.actorId])).toEqual([
        ['crear', 'admin-ana'],
        ['editar', 'admin-luis'],
        ['pausar', 'admin-ana'],
      ]);
      expect(historial[0]?.antes).toBeNull();
      expect(historial[0]?.despues).toMatchObject({ nombre: 'Cupón Navidad', version: 1 });
      expect(historial[1]?.antes).toMatchObject({ nombre: 'Cupón Navidad', version: 1 });
      expect(historial[1]?.despues).toMatchObject({ nombre: 'Cupón Navidad 2', version: 2 });
      expect(historial[2]?.despues).toMatchObject({ estado: 'pausada', version: 3 });
      expect(historial.every((c) => c.creadoEn instanceof Date)).toBe(true);
    });

    test('un cambio rechazado no deja rastro en la auditoría', async () => {
      const creada = await repo.crear(base, 'admin');
      await expect(repo.actualizar(creada.id, 9, base, 'admin')).rejects.toThrow(ConflictoVersion);
      expect((await repo.historial(creada.id)).map((c) => c.accion)).toEqual(['crear']);
    });

    test('la auditoría no se puede modificar ni borrar', async () => {
      const creada = await repo.crear(base, 'admin');
      await expect(
        pool.query(
          `UPDATE promotions.promotion_changes SET actor_id = 'otro' WHERE promocion_id = $1`,
          [creada.id],
        ),
      ).rejects.toThrow(/inmutable/);
      await expect(
        pool.query('DELETE FROM promotions.promotion_changes WHERE promocion_id = $1', [creada.id]),
      ).rejects.toThrow(/inmutable/);
    });

    test('los usos de cupón no se registran como cambios administrativos', async () => {
      const creada = await repo.crear(base, 'admin');
      await repo.registrarUsos('p-1', [creada.id]);
      expect(await repo.historial(creada.id)).toHaveLength(1);
    });
  });
});
