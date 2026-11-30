import { describe, expect, it } from '@jest/globals';
import { eventoEntrega } from '../../../../packages/contracts/src/telemetry.js';
import type { CursorFuente, EventoEntrega } from '../../../../packages/contracts/src/telemetry.js';
import {
  actionsSource,
  collectAll,
  conventionalParts,
  deploymentSource,
  githubSource,
  sinceFor,
  sonarSource,
} from './sources.js';
import type { TelemetrySource } from './sources.js';

// T071 — fuentes con respuestas SINTÉTICAS: sin datos personales ni texto libre, con solapamiento,
// intentos conservados y fallos aislados.
const repository = 'Nicolay404/cafeteriaArquitecturaSW';
const sha = 'a'.repeat(40);
const since = new Date('2026-11-01T00:00:00Z');
// Campos que GitHub sí devuelve y que NUNCA deben acabar en un evento.
const secretStuff = {
  title: 'TITULO-SECRETO',
  body: 'CUERPO-SECRETO',
  user: { id: 101, login: 'LOGIN-SECRETO', email: 'persona@ejemplo.com' },
};

function server(routes: Record<string, unknown>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    const text = String(url);
    calls.push({ url: text, headers: (init?.headers ?? {}) as Record<string, string> });
    const key = Object.keys(routes).find((part) => text.includes(part));
    if (!key) return new Response('no', { status: 404 });
    return Response.json(routes[key]);
  }) as typeof fetch;
  return { fetcher, calls };
}

const githubRoutes = {
  '/pulls/18/reviews': [
    {
      id: 7,
      state: 'APPROVED',
      submitted_at: '2026-11-18T10:00:00Z',
      body: 'COMENTARIO-SECRETO',
      user: { id: 202, login: 'REVISOR-SECRETO' },
    },
    { id: 8, state: 'PENDING', submitted_at: null, user: null },
  ],
  '/pulls?': [
    {
      number: 18,
      created_at: '2026-11-18T08:00:00Z',
      updated_at: '2026-11-18T11:00:00Z',
      merged_at: '2026-11-18T11:00:00Z',
      ...secretStuff,
    },
    {
      number: 2,
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-02T00:00:00Z',
      merged_at: null,
      ...secretStuff,
    },
  ],
  '/commits?': [
    {
      sha,
      commit: {
        message: 'test(identidad): TEXTO-SECRETO\n\nCUERPO-SECRETO',
        committer: { date: '2026-11-18T09:00:00-05:00' },
      },
      author: { id: 101, login: 'LOGIN-SECRETO' },
    },
  ],
};

const assertClean = (events: EventoEntrega[]) => {
  for (const item of events) expect(() => eventoEntrega.parse(item)).not.toThrow();
  const text = JSON.stringify(events);
  expect(text).not.toMatch(/SECRETO|@ejemplo/);
};

describe('fuente de GitHub', () => {
  it('extrae PR, revisiones y commits sin títulos, textos ni identidades por defecto', async () => {
    const { fetcher } = server(githubRoutes);
    const events = await githubSource({ repository, fetch: fetcher }).collect(since);
    assertClean(events);
    expect(events.map((e) => e.tipo).sort()).toEqual(
      ['commit', 'pr_abierto', 'pr_fusionado', 'revision'].sort(),
    );
    expect(JSON.stringify(events)).not.toContain('actorId');
    const merged = events.find((e) => e.tipo === 'pr_fusionado')!;
    expect(merged.payload).toEqual({ numero: 18, abiertoMs: 3 * 3_600_000 });
    const commit = events.find((e) => e.tipo === 'commit')!;
    expect(commit.payload).toEqual({ sha, tipo: 'test', alcance: 'identidad' });
    // La fecha con desfase se convierte a UTC.
    expect(commit.occurredAt).toBe('2026-11-18T14:00:00.000Z');
  });

  it('con la aprobación explícita añade solo el id numérico de la persona', async () => {
    const { fetcher } = server(githubRoutes);
    const events = await githubSource({ repository, fetch: fetcher, includeActors: true }).collect(
      since,
    );
    assertClean(events);
    expect(events.find((e) => e.tipo === 'revision')!.payload['actorId']).toBe(202);
    expect(events.find((e) => e.tipo === 'commit')!.payload['actorId']).toBe(101);
  });

  it('no pide revisiones de lo que no cambió desde el cursor', async () => {
    const { fetcher, calls } = server(githubRoutes);
    await githubSource({ repository, fetch: fetcher }).collect(since);
    expect(calls.some((c) => c.url.includes('/pulls/2/reviews'))).toBe(false);
    expect(calls.some((c) => c.url.includes(`since=${since.toISOString()}`))).toBe(true);
  });

  it('manda el token solo en la cabecera y un agente genérico', async () => {
    const { fetcher, calls } = server(githubRoutes);
    await githubSource({ repository, fetch: fetcher, token: 'tok-sintetico' }).collect(since);
    for (const call of calls) {
      expect(call.url).not.toContain('tok-sintetico');
      expect(call.headers['authorization']).toBe('Bearer tok-sintetico');
      expect(call.headers['user-agent']).toBe('cafeteria-telemetria');
    }
  });

  it('un error HTTP se propaga sin la URL ni el token', async () => {
    const fetcher = (async () => new Response('x', { status: 403 })) as typeof fetch;
    await expect(
      githubSource({ repository, fetch: fetcher, token: 'tok-sintetico' }).collect(since),
    ).rejects.toThrow(/^La fuente respondió 403$/);
  });

  it.each([
    ['feat(web): algo', { tipo: 'feat', alcance: 'web' }],
    ['fix!: rompe', { tipo: 'fix', alcance: 'ninguno' }],
    ['Merge branch', { tipo: 'otro', alcance: 'ninguno' }],
    ['', { tipo: 'otro', alcance: 'ninguno' }],
  ])('interpreta «%s»', (message, expected) => {
    expect(conventionalParts(message)).toEqual(expected);
  });
});

describe('fuente de Actions', () => {
  const run = (attempt: number, conclusion: string) => ({
    id: 5,
    name: 'Calidad del PR',
    run_attempt: attempt,
    head_branch: 'main',
    head_sha: sha,
    status: 'completed',
    conclusion,
    created_at: '2026-11-18T10:00:00Z',
    run_started_at: '2026-11-18T10:00:00Z',
    updated_at: `2026-11-18T10:0${attempt}:00Z`,
  });

  it('conserva el intento fallido original además del que pasó', async () => {
    const { fetcher } = server({
      '/runs/5/attempts/1': run(1, 'failure'),
      '/runs?': {
        workflow_runs: [run(2, 'success'), { ...run(1, 'success'), id: 6, status: 'in_progress' }],
      },
    });
    const events = await actionsSource({ repository, fetch: fetcher }).collect(since);
    assertClean(events);
    expect(events.map((e) => [e.attempt, e.payload['resultado']])).toEqual([
      [1, 'failure'],
      [2, 'success'],
    ]);
    expect(events[1]!.payload).toMatchObject({ rama: 'main', durationMs: 120_000 });
  });

  it.each([
    ['timed_out', 'failure'],
    ['cancelled', 'cancelled'],
    ['skipped', 'skipped'],
  ])('la conclusión %s se registra como %s', async (conclusion, expected) => {
    const { fetcher } = server({ '/runs?': { workflow_runs: [run(1, conclusion)] } });
    const [event] = await actionsSource({ repository, fetch: fetcher }).collect(since);
    expect(event!.payload['resultado']).toBe(expected);
  });
});

describe('fuente de Sonar', () => {
  const routes = (date: string) => ({
    '/api/project_analyses/search': { analyses: [{ key: 'AN1', date }] },
    '/api/qualitygates/project_status': { projectStatus: { status: 'OK' } },
    '/api/measures/component': {
      component: {
        measures: [
          { metric: 'coverage', value: '92.4' },
          { metric: 'bugs', value: '0' },
          { metric: 'vulnerabilities' },
          { metric: 'otra', value: '1' },
        ],
      },
    },
  });

  it('registra el último análisis y no convierte en cero lo ausente', async () => {
    const { fetcher } = server(routes('2026-11-18T10:00:00+0000'));
    const events = await sonarSource({ projectKey: 'p', fetch: fetcher }).collect(since);
    assertClean(events);
    expect(events[0]!.payload).toEqual({ gate: 'OK', cobertura: 92.4, bugs: 0 });
  });

  it('no repite un análisis anterior al cursor', async () => {
    const { fetcher } = server(routes('2026-10-01T10:00:00+0000'));
    expect(await sonarSource({ projectKey: 'p', fetch: fetcher }).collect(since)).toEqual([]);
  });

  it('sin análisis no hay eventos', async () => {
    const { fetcher } = server({ '/api/project_analyses/search': { analyses: [] } });
    expect(await sonarSource({ projectKey: 'p', fetch: fetcher }).collect(since)).toEqual([]);
  });
});

describe('fuente de despliegues', () => {
  const item = (id: string, estado: string, entorno = 'staging') => ({
    id,
    candidateId: 'cand-abc',
    entorno,
    estado,
    start: '2026-11-18T10:00:00Z',
    end: '2026-11-18T10:04:00Z',
  });

  it('un despliegue correcto da un evento; uno revertido, además un rollback con su duración', async () => {
    const events = await deploymentSource(() => [
      item('d1', 'correcto'),
      item('d2', 'revertido', 'production'),
      item('d3', 'migrando'),
    ]).collect(since);
    assertClean(events);
    expect(events.map((e) => `${e.externalId}:${e.tipo}`)).toEqual([
      'd1:despliegue',
      'd2:despliegue',
      'd2:rollback',
    ]);
    expect(events[2]!.payload).toMatchObject({ restauracionMs: 240_000, restaurado: true });
    expect(events[1]!.payload['resultado']).toBe('fallido');
  });

  it('un fallo de restauración queda marcado como no restaurado', async () => {
    const events = await deploymentSource(() => [item('d4', 'fallo_de_restauracion')]).collect(
      since,
    );
    expect(events[1]!.payload['restaurado']).toBe(false);
  });
});

describe('recogida', () => {
  const now = new Date('2026-11-28T12:00:00Z');

  it('la primera vez pide 30 días; después, la marca de agua menos 10 minutos', () => {
    expect(sinceFor(null, now).toISOString()).toBe('2026-10-29T12:00:00.000Z');
    const cursor: CursorFuente = {
      source: 'github',
      lastCursor: 'x',
      watermark: '2026-11-28T11:00:00Z',
      updatedAt: '2026-11-28T11:00:00Z',
    };
    expect(sinceFor(cursor, now).toISOString()).toBe('2026-11-28T10:50:00.000Z');
  });

  it('una fuente caída no impide las demás ni avanza su cursor', async () => {
    const saved: string[] = [];
    const store = {
      cursor: async () => null,
      saveBatch: async (events: readonly EventoEntrega[], cursor?: { source: string }) => {
        saved.push(cursor!.source);
        return { inserted: events.length };
      },
    };
    const broken: TelemetrySource = {
      source: 'sonar',
      collect: async () => {
        throw new Error('La fuente respondió 500');
      },
    };
    const results = await collectAll(store, [broken, deploymentSource(() => [])], now);
    expect(results).toEqual([
      { source: 'sonar', nuevos: 0, error: 'La fuente respondió 500' },
      { source: 'deploy', nuevos: 0 },
    ]);
    expect(saved).toEqual(['deploy']);
  });
});
