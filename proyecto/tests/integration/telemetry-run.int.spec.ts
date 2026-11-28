import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { freshMigratedDatabase } from './database.fixture.js';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { runTelemetryCli } from '../../scripts/telemetry/run.js';
import { syntheticEvents } from '../../scripts/telemetry/synthetic.js';
import { eventoEntrega, eventKey } from '../../packages/contracts/src/telemetry.js';

// T072 — la pasada completa (recoger, persistir, exportar y publicar) con Postgres real y un colector
// simulado que se puede apagar.
describe('T072 — pasada de telemetría', () => {
  let infrastructure: Infrastructure;
  let pool: Pool;
  let databaseUrl = '';
  let root = '';

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    ({ pool, databaseUrl } = await freshMigratedDatabase(infrastructure, 't072'));
    root = mkdtempSync(join(tmpdir(), 'cafeteria-telemetria-'));
    mkdirSync(join(root, '.release'));
    writeFileSync(
      join(root, '.release', 'deployments.json'),
      JSON.stringify([
        {
          id: 'dep-1',
          candidateId: 'cand-1',
          entorno: 'staging',
          estado: 'correcto',
          start: new Date(Date.now() - 60_000).toISOString(),
          end: new Date().toISOString(),
        },
      ]),
    );
  });
  afterAll(async () => {
    rmSync(root, { recursive: true, force: true });
    await pool?.end();
    await infrastructure?.stop();
  });

  const run = async (args: string[], env: Record<string, string>, up = true) => {
    const lines: string[] = [];
    const sent: { path: string; body: string }[] = [];
    const code = await runTelemetryCli(args, {
      load: () => env,
      log: (line) => lines.push(line),
      root,
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        if (!up) throw new Error('ECONNREFUSED');
        sent.push({ path: new URL(String(input)).pathname, body: String(init?.body) });
        return new Response('{}');
      }) as typeof fetch,
    });
    return { code, lines, sent };
  };
  const env = () => ({
    APP_ENV: 'local',
    DATABASE_URL: databaseUrl,
    METRICS_EXPORT_ENABLED: 'true',
  });

  test('desactivada no hace nada', async () => {
    const result = await run([], { ...env(), METRICS_EXPORT_ENABLED: 'false' });
    expect(result.code).toBe(0);
    expect(result.lines[0]).toMatch(/desactivada/);
    expect(result.sent).toEqual([]);
  });

  test('con el colector caído guarda los eventos y los deja pendientes, sin fallar', async () => {
    const result = await run([], env(), false);
    expect(result.code).toBe(0);
    expect(result.lines).toContain('eventos: 0 entregados, 1 pendientes de reintento');
    expect(result.lines).toContain('métricas: pendientes');
    const { rows } = await pool.query('SELECT delivered_at FROM telemetry.event');
    expect(rows).toEqual([{ delivered_at: null }]);
  });

  test('al volver el colector entrega lo pendiente una vez y publica métricas', async () => {
    await pool.query('UPDATE telemetry.event SET next_attempt_at = now()');
    const result = await run([], env());
    expect(result.lines).toContain('eventos: 1 entregados, 0 pendientes de reintento');
    expect(result.lines).toContain('fuente deploy: 0 eventos nuevos');
    expect(result.lines).toContain('métricas: publicadas');
    expect(result.sent.map((item) => item.path)).toEqual(['/v1/logs', '/v1/metrics']);
    expect(result.sent[1]!.body).toContain('cafeteria_frecuencia_de_despliegue');
    const again = await run([], env());
    expect(again.lines).toContain('eventos: 0 entregados, 0 pendientes de reintento');
  });

  test('los datos sintéticos cumplen el contrato, son únicos y van marcados', () => {
    const events = syntheticEvents(new Date());
    for (const event of events) expect(() => eventoEntrega.parse(event)).not.toThrow();
    expect(new Set(events.map(eventKey)).size).toBe(events.length);
    expect(events.every((event) => event.payload['sintetico'] === true)).toBe(true);
    expect(events.every((event) => event.externalId.startsWith('sintetico-'))).toBe(true);
  });

  test('--synthetic carga el ensayo en local y se niega fuera de local', async () => {
    const ok = await run(['--synthetic'], env());
    expect(ok.code).toBe(0);
    expect(ok.lines.join('\n')).toMatch(/fuente github: \d+ eventos nuevos/);
    // El ensayo no mueve el cursor de las fuentes reales: los despliegues se seguirán recogiendo.
    const cursors = await pool.query<{ source: string }>('SELECT source FROM telemetry.cursor');
    expect(cursors.rows.map((row) => row.source)).toEqual(['deploy']);
    const refused = await run(['--synthetic'], { ...env(), APP_ENV: 'production' });
    expect(refused.code).toBe(1);
    expect(refused.lines[0]).toMatch(/solo se admiten en un entorno local/);
  });

  test('no envía a un colector que no sea local', async () => {
    const result = await run(['--endpoint', 'http://colector.ejemplo.test:4318'], env());
    expect(result.code).toBe(1);
    expect(result.lines[0]).toMatch(/debe ser local/);
    expect(result.sent).toEqual([]);
  });
});
