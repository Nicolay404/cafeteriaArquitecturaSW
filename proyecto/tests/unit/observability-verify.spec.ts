import { describe, expect, it } from 'vitest';
import { teamLokiUrl } from '../../scripts/telemetry/grafana-setup.js';
import { verifyGrafana } from '../../scripts/telemetry/verify.js';
import type { Dashboard } from '../../scripts/telemetry/verify.js';

// T074–T077 — el verificador tiene que fallar cuando Grafana deja ver de más o no tiene datos.
// Grafana se sustituye por un doble: la comprobación real se hace contra el servicio en marcha.

interface Faults {
  teamSeesIndividual?: boolean;
  emptyPanel?: string;
  lokiPublished?: boolean;
  missingAlert?: boolean;
}

const dashboard = (name: string): Dashboard => ({
  uid: `uid-${name}`,
  panels: [
    {
      title: `${name} equipo`,
      datasource: { uid: 'loki-equipo', type: 'loki' },
      targets: [{ expr: `sum(count_over_time({panel="${name}"}[$__range]))` }],
    },
    {
      title: `${name} (producción)`,
      datasource: { uid: 'prometheus-equipo', type: 'prometheus' },
      targets: [{ expr: 'produccion' }],
    },
    { title: 'texto sin consulta' },
  ],
});

const environment = {
  GRAFANA_ADMIN_PASSWORD: 'a',
  GRAFANA_TEAM_PASSWORD: 'b',
  GRAFANA_LEAD_PASSWORD: 'c',
};
const userOf = (authorization: string) =>
  Buffer.from(authorization.replace('Basic ', ''), 'base64').toString().split(':')[0];

function grafana(faults: Faults = {}) {
  const bodies: string[] = [];
  const answer = (url: URL, init: RequestInit): Response => {
    if (url.port !== '3300') {
      if (faults.lokiPublished && url.port === '3100') return new Response('ready');
      throw new Error('ECONNREFUSED');
    }
    const headers = (init.headers ?? {}) as Record<string, string>;
    if (!headers['authorization']) return new Response('', { status: 401 });
    const team = userOf(headers['authorization']) === 'equipo-lectura';
    const restricted = headers['x-grafana-org-id'] === '7';
    const body = String(init.body ?? '');
    bodies.push(body);
    if (url.pathname.startsWith('/api/orgs/name/')) return Response.json({ id: 7 });
    if (url.pathname === '/api/v1/provisioning/alert-rules') {
      const uids = ['main-en-rojo', 'fallos-de-cambios', 'gate-por-debajo'];
      return Response.json(uids.slice(faults.missingAlert ? 1 : 0).map((uid) => ({ uid })));
    }
    if (url.pathname === '/api/datasources') return new Response('{}', { status: 403 });
    if (team && restricted && !faults.teamSeesIndividual)
      return new Response('denegado', { status: 403 });
    if (url.pathname.startsWith('/api/dashboards/')) return Response.json({});
    const query = (JSON.parse(body) as { queries: { expr: string; datasource: { uid: string } }[] })
      .queries[0]!;
    const individual = query.datasource.uid === 'loki-individual';
    if (individual && team && !faults.teamSeesIndividual)
      return new Response('no existe', { status: 404 });
    const empty =
      query.expr === 'produccion' ||
      (faults.emptyPanel !== undefined && query.expr.includes(`"${faults.emptyPanel}"`));
    return Response.json({
      results: {
        A: { frames: empty ? [] : [{ data: { values: [[individual ? 'actorId=1' : 'dato']] } }] },
      },
    });
  };
  const fetcher = (async (url: string | URL | Request, init: RequestInit = {}) =>
    answer(new URL(String(url)), init)) as typeof fetch;
  return { fetcher, bodies };
}

async function run(faults: Faults = {}) {
  const lines: string[] = [];
  const { fetcher, bodies } = grafana(faults);
  const failures = await verifyGrafana({
    environment,
    dashboard,
    fetch: fetcher,
    log: (line) => lines.push(line),
  });
  return { failures, lines, bodies, failed: lines.filter((line) => line.startsWith('FALLO')) };
}

describe('verifyGrafana', () => {
  it('no encuentra fallos cuando todo está bien y tolera producción sin datos', async () => {
    const result = await run();
    expect(result.failed).toEqual([]);
    expect(result.failures).toBe(0);
    expect(result.lines).toContain(
      'OK    panel dora: 1 de 2 consultas con datos — producción sin datos, como corresponde',
    );
    expect(result.lines.at(-1)).toBe('Todo correcto.');
    expect(result.bodies.some((body) => body.includes('$__range'))).toBe(false);
  });

  it('falla si el equipo puede ver el detalle individual', async () => {
    const result = await run({ teamSeesIndividual: true });
    expect(result.failed.join('\n')).toMatch(/fuente individual/);
    expect(result.failed.join('\n')).toMatch(/organización restringida/);
    expect(result.failed.join('\n')).toMatch(/su panel/);
    expect(result.failures).toBe(3);
  });

  it('falla si un panel del equipo no tiene datos y dice cuál', async () => {
    const result = await run({ emptyPanel: 'flow' });
    expect(result.failures).toBe(1);
    expect(result.failed[0]).toContain('sin datos: flow equipo');
  });

  it('falla si Loki queda publicado o falta una regla de alerta', async () => {
    const result = await run({ lokiPublished: true, missingAlert: true });
    expect(result.failures).toBe(2);
    expect(result.lines.at(-1)).toBe('2 comprobación(es) fallan.');
  });
});

describe('teamLokiUrl', () => {
  it('es la dirección interna que aprovisiona la fuente del equipo', () => {
    const url = new URL(teamLokiUrl());
    expect([url.hostname, url.port]).toEqual(['loki', '3100']);
  });
});
