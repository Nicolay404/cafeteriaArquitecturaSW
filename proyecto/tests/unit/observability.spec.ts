import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INDIVIDUAL_ORG, LEAD_USER, setupGrafana } from '../../scripts/telemetry/grafana-setup.js';

// T073/T074/T076 — los archivos de observabilidad cumplen las reglas del plan sin necesitar Grafana,
// y el preparador de la organización restringida hace exactamente lo previsto.
const dir = join(import.meta.dirname, '..', '..', 'infra', 'observability');
const read = (file: string) => readFileSync(join(dir, file), 'utf8');

interface Panel {
  type: string;
  title: string;
  datasource?: { uid: string };
  targets?: { expr: string }[];
  fieldConfig?: { defaults: { noValue?: string } };
}
const dashboard = (name: string) =>
  JSON.parse(read(`dashboards/${name}.json`)) as { uid: string; title: string; panels: Panel[] };
const TEAM = ['dora', 'flow', 'quality', 'pipeline'];

describe('paneles', () => {
  it('son cinco, con identificadores distintos', () => {
    const uids = [...TEAM, 'contribution'].map((name) => dashboard(name).uid);
    expect(new Set(uids).size).toBe(5);
  });

  it.each(TEAM)('%s solo usa fuentes de equipo y nunca la individual', (name) => {
    for (const panel of dashboard(name).panels)
      if (panel.datasource)
        expect(['prometheus-equipo', 'loki-equipo']).toContain(panel.datasource.uid);
    expect(read(`dashboards/${name}.json`)).not.toMatch(/actorId|loki-individual/);
  });

  it.each(TEAM)('%s declara «Sin datos» en vez de inventar un cero', (name) => {
    for (const panel of dashboard(name).panels.filter((p) => p.type === 'stat')) {
      expect(panel.fieldConfig?.defaults.noValue).toBe('Sin datos');
      expect(panel.targets![0]!.expr).not.toMatch(/or vector\(0\)/);
    }
  });

  it('DORA separa producción de staging y lo dice', () => {
    const dora = dashboard('dora');
    const exprs = dora.panels.flatMap((p) => p.targets?.map((t) => t.expr) ?? []);
    expect(exprs.filter((e) => e.includes('entorno="production"'))).toHaveLength(4);
    expect(exprs.filter((e) => e.includes('entorno="staging"'))).toHaveLength(4);
    expect(read('dashboards/dora.json')).toContain('staging no cuenta como producción');
  });

  it('el de aporte no puntúa ni ordena por cantidad, y da el mismo tamaño a cada actividad', () => {
    const text = read('dashboards/contribution.json');
    expect(text).not.toMatch(/topk|bottomk|sort_desc|"desc": true|puntuacion|score/i);
    expect(text).toContain('No es un ranking');
    const tables = dashboard('contribution').panels.filter((p) => p.type === 'table') as (Panel & {
      gridPos: { w: number; h: number };
    })[];
    expect(tables.map((t) => t.title)).toEqual([
      'Propuestas abiertas',
      'Revisiones',
      'Commits',
      'Commits de pruebas',
      'Commits de documentación',
    ]);
    expect(new Set(tables.map((t) => `${t.gridPos.w}x${t.gridPos.h}`)).size).toBe(1);
    for (const table of tables) expect(table.datasource?.uid).toBe('loki-individual');
  });
});

describe('fuentes, colector, alertas y compose', () => {
  it('la organización principal no tiene la fuente individual', () => {
    const datasources = read('datasources.yaml');
    expect(datasources).not.toMatch(/uid: loki-individual|httpHeaderValue1: individual/);
    expect(datasources).toContain('httpHeaderValue1: equipo');
  });

  it('el colector separa por visibilidad y no añade sufijos a las métricas', () => {
    const collector = read('collector.yaml');
    expect(collector).toContain('!= "equipo"');
    expect(collector).toContain('!= "individual"');
    expect(collector).toContain('add_metric_suffixes: false');
  });

  it('las alertas no se disparan sin datos y las proporciones exigen 5 muestras', () => {
    const alerts = read('alerts.yaml');
    expect(alerts.match(/^ +noDataState: OK$/gm)).toHaveLength(3);
    expect(alerts.match(/_muestras[^\n]*>= 5/g)).toHaveLength(2);
  });

  it('Loki y Prometheus no publican puertos, todo va en loopback y las imágenes por digest', () => {
    const compose = read('compose.yaml');
    const published = [...compose.matchAll(/- '([^']*:\d+)'/g)].map((m) => m[1]!);
    expect(published.length).toBe(3);
    for (const port of published) expect(port.startsWith('127.0.0.1:')).toBe(true);
    for (const image of compose.match(/image: \S+/g)!)
      expect(image).toMatch(/@sha256:[0-9a-f]{64}$/);
    expect(compose).toContain("GF_AUTH_ANONYMOUS_ENABLED: 'false'");
  });
});

describe('setupGrafana', () => {
  const environment = {
    GRAFANA_ADMIN_PASSWORD: 'a'.repeat(16),
    GRAFANA_TEAM_PASSWORD: 'e'.repeat(16),
    GRAFANA_LEAD_PASSWORD: 'l'.repeat(16),
  };
  function grafana(existing: boolean) {
    const calls: { method: string; path: string; org: string | undefined; body: string }[] = [];
    const fetcher = (async (url: string | URL | Request, init: RequestInit = {}) => {
      const path = new URL(String(url)).pathname;
      calls.push({
        method: init.method ?? 'GET',
        path,
        org: (init.headers as Record<string, string>)['x-grafana-org-id'],
        body: String(init.body ?? ''),
      });
      if (path.startsWith('/api/orgs/name/'))
        return existing ? Response.json({ id: 7 }) : new Response('{}', { status: 404 });
      if (path === '/api/orgs') return Response.json({ orgId: 7 });
      return new Response('{}', { status: existing ? (path.includes('users') ? 412 : 200) : 200 });
    }) as typeof fetch;
    return { fetcher, calls };
  }
  const run = (fetcher: typeof fetch, baseUrl = 'http://127.0.0.1:3300') =>
    setupGrafana({ environment, baseUrl, dashboard: { uid: 'x' }, fetch: fetcher });

  it('crea la organización y solo añade a la persona responsable', async () => {
    const { fetcher, calls } = grafana(false);
    expect(await run(fetcher)).toEqual({ orgId: 7 });
    const members = calls.filter((c) => c.path === '/api/orgs/7/users');
    expect(members).toHaveLength(1);
    expect(members[0]!.body).toContain(LEAD_USER);
    expect(calls.some((c) => c.path === '/api/orgs' && c.body.includes(INDIVIDUAL_ORG))).toBe(true);
    for (const path of ['/api/datasources', '/api/dashboards/db'])
      expect(calls.find((c) => c.path === path)!.org).toBe('7');
  });

  it('es idempotente: con todo creado no falla', async () => {
    const { fetcher, calls } = grafana(false);
    await run(fetcher);
    const second = grafana(false);
    await expect(run(second.fetcher)).resolves.toEqual({ orgId: 7 });
    expect(calls.length).toBe(second.calls.length);
  });

  it('se niega contra un Grafana remoto y sin contraseñas', async () => {
    const { fetcher, calls } = grafana(false);
    await expect(run(fetcher, 'https://grafana.ejemplo.test')).rejects.toThrow(/local/);
    await expect(
      setupGrafana({
        environment: {},
        baseUrl: 'http://127.0.0.1:3300',
        dashboard: {},
        fetch: fetcher,
      }),
    ).rejects.toThrow(/GRAFANA_ADMIN_PASSWORD/);
    expect(calls).toEqual([]);
  });

  it('un error de Grafana se informa sin la contraseña', async () => {
    const failing = (async () => new Response('x', { status: 500 })) as typeof fetch;
    await expect(run(failing)).rejects.toThrow(/Grafana respondió 500/);
  });
});
