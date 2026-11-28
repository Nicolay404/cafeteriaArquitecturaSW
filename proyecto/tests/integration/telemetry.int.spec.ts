import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import type { Pool } from 'pg';
import { freshMigratedDatabase } from './database.fixture.js';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { exportPending } from '../../apps/worker/src/telemetry/exporter.js';
import {
  BACKOFF_MAX_SECONDS,
  TelemetryRepository,
  backoffSeconds,
} from '../../apps/worker/src/telemetry/repository.js';
import { PgDatabase } from '../../packages/contracts/src/pg-database.js';
import type { EventoEntrega } from '../../packages/contracts/src/telemetry.js';

// T069/T070 — durabilidad con Postgres real: persistir antes de enviar, deduplicar el solapamiento,
// sobrevivir a reinicios, reintentar con Grafana caída y no perder nada. Datos sintéticos.
const event = (id: string, over: Partial<EventoEntrega> = {}): EventoEntrega => ({
  source: 'actions',
  externalId: id,
  attempt: 1,
  tipo: 'ejecucion',
  occurredAt: '2026-11-28T10:00:00Z',
  payload: { job: 'build', resultado: 'success' },
  ...over,
});
const down = {
  logs: async () => {
    throw new Error('Grafana caída');
  },
};
const up = { logs: async () => {} };

describe('T069/T070 — telemetría durable', () => {
  let infrastructure: Infrastructure;
  let pool: Pool;
  let repository: TelemetryRepository;
  const fresh = () => new TelemetryRepository(new PgDatabase(pool));
  /** Hace disponibles ya los eventos en espera, como si hubiera pasado el tiempo de reintento. */
  const elapse = () =>
    pool.query('UPDATE telemetry.event SET next_attempt_at = now() WHERE delivered_at IS NULL');

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    ({ pool } = await freshMigratedDatabase(infrastructure, 't069'));
    repository = fresh();
  });
  afterAll(async () => {
    await pool?.end();
    await infrastructure?.stop();
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE telemetry.event, telemetry.cursor');
  });

  test('guarda el lote y avanza el cursor en la misma transacción', async () => {
    const result = await repository.saveBatch([event('a'), event('b')], {
      source: 'actions',
      lastCursor: 'b',
      watermark: '2026-11-28T10:00:00Z',
    });
    expect(result.inserted).toBe(2);
    expect(await repository.cursor('actions')).toMatchObject({ lastCursor: 'b' });
  });

  test('un evento inválido impide TODO el lote y el cursor no avanza', async () => {
    const bad = event('mal', { payload: { email: 'x' } });
    await expect(
      repository.saveBatch([event('bien'), bad], {
        source: 'actions',
        lastCursor: 'mal',
        watermark: '2026-11-28T10:00:00Z',
      }),
    ).rejects.toThrow();
    expect(await repository.stats()).toEqual({ pendientes: 0, entregados: 0 });
    expect(await repository.cursor('actions')).toBeNull();
  });

  test('el solapamiento del cursor no duplica; un intento distinto sí es otro evento', async () => {
    await repository.saveBatch([event('a')]);
    const again = await repository.saveBatch([event('a'), event('a', { attempt: 2 })]);
    expect(again.inserted).toBe(1);
    expect((await repository.stats()).pendientes).toBe(2);
  });

  test('el cursor nunca retrocede', async () => {
    const at = (watermark: string, lastCursor: string) =>
      repository.saveBatch([], { source: 'github', lastCursor, watermark });
    await at('2026-11-28T12:00:00Z', 'nuevo');
    await at('2026-11-28T11:00:00Z', 'atrasado');
    expect(await repository.cursor('github')).toMatchObject({ lastCursor: 'nuevo' });
  });

  test('con Grafana caída nada se pierde y al volver se entrega una sola vez', async () => {
    await repository.saveBatch([event('a'), event('b')]);
    expect(await exportPending(repository, down)).toEqual({ enviados: 0, fallidos: 2 });
    expect((await repository.stats()).pendientes).toBe(2);
    // Todavía en espera de reintento: no se vuelve a intentar enseguida.
    expect(await exportPending(repository, up)).toEqual({ enviados: 0, fallidos: 0 });

    await elapse();
    // «Reinicio» del exportador: un repositorio nuevo sobre la misma base.
    expect(await exportPending(fresh(), up)).toEqual({ enviados: 2, fallidos: 0 });
    await elapse();
    expect(await exportPending(fresh(), up)).toEqual({ enviados: 0, fallidos: 0 });
    expect(await repository.stats()).toEqual({ pendientes: 0, entregados: 2 });
  });

  test('cada fallo suma un reintento con espera creciente', async () => {
    await repository.saveBatch([event('a')]);
    for (const expected of [1, 2, 3]) {
      await elapse();
      await exportPending(repository, down);
      const { rows } = await pool.query<{ retry_count: number; espera: number }>(
        'SELECT retry_count, extract(epoch FROM next_attempt_at - now())::int AS espera FROM telemetry.event',
      );
      expect(rows[0]!.retry_count).toBe(expected);
      expect(rows[0]!.espera).toBeGreaterThan(backoffSeconds(expected) - 10);
      expect(rows[0]!.espera).toBeLessThanOrEqual(backoffSeconds(expected));
    }
  });

  test('la espera crece 30 s, 60 s, 120 s… y no pasa de una hora', () => {
    expect([1, 2, 3, 4].map(backoffSeconds)).toEqual([30, 60, 120, 240]);
    expect(backoffSeconds(50)).toBe(BACKOFF_MAX_SECONDS);
  });

  test('si el proceso muere tras reclamar, el evento vuelve solo al vencer la reserva', async () => {
    await repository.saveBatch([event('a')]);
    expect(await repository.claim(10, 60)).toHaveLength(1);
    expect(await fresh().claim(10)).toHaveLength(0);
    await elapse();
    expect(await fresh().claim(10)).toHaveLength(1);
  });

  test('dos exportadores a la vez no reciben el mismo evento', async () => {
    await repository.saveBatch(Array.from({ length: 40 }, (_, i) => event(`e${i}`)));
    const claims = await Promise.all(Array.from({ length: 4 }, () => fresh().claim(10)));
    const ids = claims.flat().map((item) => item.id);
    expect(ids).toHaveLength(40);
    expect(new Set(ids).size).toBe(40);
  });

  test('la retención solo borra detalle ENTREGADO y antiguo; lo pendiente nunca', async () => {
    const old = '2026-01-01T00:00:00Z';
    await repository.saveBatch([
      event('viejo-entregado', { occurredAt: old }),
      event('viejo-pendiente', { occurredAt: old }),
      event('reciente-entregado', { occurredAt: new Date().toISOString() }),
    ]);
    await pool.query(
      `UPDATE telemetry.event SET delivered_at = now() WHERE external_id <> 'viejo-pendiente'`,
    );
    expect(await repository.purge()).toBe(1);
    const { rows } = await pool.query<{ external_id: string }>(
      'SELECT external_id FROM telemetry.event ORDER BY external_id',
    );
    expect(rows.map((row) => row.external_id)).toEqual(['reciente-entregado', 'viejo-pendiente']);
    await expect(repository.purge(0)).rejects.toThrow(/retención/);
  });

  test('eliminar a una persona quita su identificador y conserva los hechos', async () => {
    await repository.saveBatch([
      event('a', { payload: { actorId: 7, numero: 1 } }),
      event('b', { payload: { actorId: 7 } }),
      event('c', { payload: { actorId: 8 } }),
    ]);
    expect(await repository.eraseActor(7)).toBe(2);
    const events = await repository.since('2026-11-01T00:00:00Z');
    expect(events.map((item) => item.payload)).toEqual([{ numero: 1 }, {}, { actorId: 8 }]);
    expect(await repository.eraseActor(7)).toBe(0);
  });

  test('since devuelve los eventos en orden y sin datos de la cola', async () => {
    await repository.saveBatch([
      event('b', { occurredAt: '2026-11-28T11:00:00Z', deploymentId: 'dep-1' }),
      event('a', { occurredAt: '2026-11-28T09:00:00Z' }),
    ]);
    const events = await repository.since('2026-11-28T00:00:00Z');
    expect(events.map((item) => item.externalId)).toEqual(['a', 'b']);
    expect(events[1]).toMatchObject({ deploymentId: 'dep-1' });
    expect(Object.keys(events[0]!)).not.toContain('retryCount');
  });

  test('el esquema de telemetría está separado y no tiene claves hacia el negocio', async () => {
    const { rows } = await pool.query(
      `SELECT 1 FROM information_schema.referential_constraints c
        JOIN information_schema.table_constraints t ON t.constraint_name = c.constraint_name
        WHERE t.table_schema = 'telemetry'`,
    );
    expect(rows).toHaveLength(0);
  });
});
