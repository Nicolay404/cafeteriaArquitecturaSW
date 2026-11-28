import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnvironment } from '../../packages/config/src/env.js';
import type { Environment } from '../../packages/config/src/env.js';
import { isMain } from '../local-environment.js';
import { INDIVIDUAL_ORG, LEAD_USER, TEAM_USER, teamLokiUrl } from './grafana-setup.js';

// T074–T077 — comprobaciones contra el Grafana LOCAL en marcha, con usuarios reales de ensayo: los
// paneles devuelven datos, el detalle individual no se ve sin permiso y las alertas están cargadas.
// Imprime una línea por comprobación y sale con 1 si alguna falla.

const BASE = 'http://127.0.0.1:3300';
const EVENTS = '{service_name="cafeteria-delivery"}';
const DASHBOARDS = ['dora', 'flow', 'quality', 'pipeline', 'contribution'];
const ALERT_UIDS = ['fallos-de-cambios', 'gate-por-debajo', 'main-en-rojo'];
const UNPUBLISHED = [
  ['Loki', 'http://127.0.0.1:3100/ready'],
  ['Prometheus', 'http://127.0.0.1:9090/-/ready'],
] as const;

interface Source {
  uid: string;
  type: string;
}
export interface Panel {
  title: string;
  datasource?: Source;
  targets?: { expr: string }[];
}
export interface Dashboard {
  uid: string;
  panels: Panel[];
}

export interface VerifyDeps {
  environment: Environment;
  dashboard: (name: string) => Dashboard;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

interface Credentials {
  authorization: string;
  orgId?: number | undefined;
}

type Check = (name: string, ok: boolean, detail?: string) => void;

function basic(user: string, password: string): string {
  return `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
}

function parseOrText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function grafanaClient(fetcher: typeof fetch) {
  async function request(path: string, as: Credentials, body?: unknown) {
    const headers: Record<string, string> = {
      authorization: as.authorization,
      'content-type': 'application/json',
    };
    if (as.orgId) headers['x-grafana-org-id'] = String(as.orgId);
    const response = await fetcher(`${BASE}${path}`, {
      method: body ? 'POST' : 'GET',
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    return { status: response.status, json: parseOrText(text), text };
  }

  function query(source: Source, expr: string, as: Credentials) {
    const instant = source.type === 'loki' && expr.startsWith('sum');
    return request('/api/ds/query', as, {
      from: 'now-30d',
      to: 'now',
      queries: [
        {
          refId: 'A',
          datasource: source,
          expr,
          queryType: instant ? 'instant' : 'range',
          instant: source.type === 'prometheus',
          maxLines: 500,
        },
      ],
    });
  }

  return { request, query };
}

type Client = ReturnType<typeof grafanaClient>;

function hasData(json: unknown): boolean {
  const frames =
    (json as { results?: { A?: { frames?: { data?: { values?: unknown[][] } }[] } } }).results?.A
      ?.frames ?? [];
  return frames.some((frame) => (frame.data?.values?.[0]?.length ?? 0) > 0);
}

function emptyDetail(unexpected: string[], empty: string[]): string {
  if (unexpected.length > 0) return `sin datos: ${unexpected.join('; ')}`;
  return empty.length > 0 ? 'producción sin datos, como corresponde' : '';
}

/** T074 — un panel, consultado por quien tiene que poder verlo. */
async function checkDashboard(
  client: Client,
  check: Check,
  file: string,
  dashboard: Dashboard,
  as: Credentials,
) {
  const found = await client.request(`/api/dashboards/uid/${dashboard.uid}`, as);
  check(`panel ${file}: cargado y visible`, found.status === 200, `HTTP ${found.status}`);
  const empty: string[] = [];
  let queried = 0;
  for (const panel of dashboard.panels) {
    const expr = panel.targets?.[0]?.expr;
    if (!panel.datasource || !expr) continue;
    queried += 1;
    const result = await client.query(panel.datasource, expr.replaceAll('$__range', '30d'), as);
    if (result.status !== 200 || !hasData(result.json)) empty.push(panel.title);
  }
  // Producción no tiene datos a propósito: es un ensayo sin producción.
  const unexpected = empty.filter((title) => !title.includes('(producción)'));
  check(
    `panel ${file}: ${queried - empty.length} de ${queried} consultas con datos`,
    unexpected.length === 0,
    emptyDetail(unexpected, empty),
  );
}

/** T077 — privacidad: el equipo no ve quién hizo cada cosa. */
async function checkPrivacy(
  client: Client,
  check: Check,
  who: { team: Credentials; lead: Credentials; orgId: number },
) {
  const individual: Source = { uid: 'loki-individual', type: 'loki' };
  const teamEvents = await client.query({ uid: 'loki-equipo', type: 'loki' }, EVENTS, who.team);
  check(
    'los eventos del equipo no llevan identificadores de persona',
    teamEvents.status === 200 && !teamEvents.text.includes('actorId'),
  );
  const leadEvents = await client.query(individual, EVENTS, who.lead);
  check(
    'la persona responsable sí ve el detalle individual',
    leadEvents.status === 200 && leadEvents.text.includes('actorId'),
  );
  const sameOrg = await client.query(individual, EVENTS, who.team);
  check(
    'el usuario del equipo no puede consultar la fuente individual desde su organización',
    sameOrg.status !== 200 && !sameOrg.text.includes('actorId'),
    `HTTP ${sameOrg.status}`,
  );
  const intruder = { ...who.team, orgId: who.orgId };
  const forced = await client.query(individual, EVENTS, intruder);
  check(
    'ni forzando la organización restringida',
    [401, 403].includes(forced.status) && !forced.text.includes('actorId'),
    `HTTP ${forced.status}`,
  );
  const board = await client.request('/api/dashboards/uid/cafeteria-aporte', intruder);
  check('ni abrir su panel', [401, 403, 404].includes(board.status), `HTTP ${board.status}`);
  const create = await client.request('/api/datasources', who.team, {
    name: 'colada',
    type: 'loki',
    access: 'proxy',
    url: teamLokiUrl(),
  });
  check(
    'el usuario del equipo no puede crear fuentes',
    create.status === 403,
    `HTTP ${create.status}`,
  );
}

/** Nada responde sin sesión ni fuera de Grafana. */
async function checkExposure(fetcher: typeof fetch, check: Check) {
  const anonymous = await fetcher(`${BASE}/api/dashboards/uid/cafeteria-dora`);
  check('sin sesión no se ve nada', anonymous.status === 401, `HTTP ${anonymous.status}`);
  for (const [name, url] of UNPUBLISHED) {
    const reachable = await fetcher(url, { signal: AbortSignal.timeout(1500) }).then(
      () => true,
      () => false,
    );
    check(`${name} no está publicado en el equipo anfitrión`, !reachable);
  }
}

/** T076 — reglas de alerta aprovisionadas. */
async function checkAlerts(client: Client, check: Check, admin: Credentials) {
  const rules = await client.request('/api/v1/provisioning/alert-rules', admin);
  const uids = (rules.json as { uid: string }[])
    .map((rule) => rule.uid)
    .sort((a, b) => a.localeCompare(b));
  check(
    'las tres reglas de alerta están cargadas',
    uids.join() === ALERT_UIDS.join(),
    uids.join(', '),
  );
}

/** Ejecuta todas las comprobaciones y devuelve cuántas fallan. */
export async function verifyGrafana(deps: VerifyDeps): Promise<number> {
  const fetcher = deps.fetch ?? fetch;
  const log = deps.log ?? console.log;
  const client = grafanaClient(fetcher);
  const secret = (name: string) => deps.environment[name] ?? '';
  const admin = { authorization: basic('admin', secret('GRAFANA_ADMIN_PASSWORD')) };
  const team = { authorization: basic(TEAM_USER, secret('GRAFANA_TEAM_PASSWORD')) };
  const lead = { authorization: basic(LEAD_USER, secret('GRAFANA_LEAD_PASSWORD')) };

  let failures = 0;
  const check: Check = (name, ok, detail = '') => {
    if (!ok) failures += 1;
    const suffix = detail ? ` — ${detail}` : '';
    log(`${ok ? 'OK   ' : 'FALLO'} ${name}${suffix}`);
  };

  const org = await client.request(`/api/orgs/name/${encodeURIComponent(INDIVIDUAL_ORG)}`, admin);
  const orgId = Number((org.json as { id: number }).id);
  const restricted = { ...lead, orgId };

  for (const file of DASHBOARDS) {
    const as = file === 'contribution' ? restricted : team;
    await checkDashboard(client, check, file, deps.dashboard(file), as);
  }
  await checkPrivacy(client, check, { team, lead: restricted, orgId });
  await checkExposure(fetcher, check);
  await checkAlerts(client, check, admin);

  log(failures === 0 ? 'Todo correcto.' : `${failures} comprobación(es) fallan.`);
  return failures;
}

function localDashboard(name: string): Dashboard {
  const path = join(process.cwd(), `infra/observability/dashboards/${name}.json`);
  return JSON.parse(readFileSync(path, 'utf8')) as Dashboard;
}

if (isMain(import.meta.url))
  void verifyGrafana({
    environment: loadEnvironment({ envFile: 'infra/observability/observability.env' }),
    dashboard: localDashboard,
  }).then(
    (failures) => {
      process.exitCode = failures === 0 ? 0 : 1;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : 'No se pudo verificar');
      process.exitCode = 1;
    },
  );
