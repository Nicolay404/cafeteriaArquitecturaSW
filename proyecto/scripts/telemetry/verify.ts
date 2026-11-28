import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnvironment } from '../../packages/config/src/env.js';
import { isMain } from '../local-environment.js';
import { INDIVIDUAL_ORG, LEAD_USER, TEAM_USER } from './grafana-setup.js';

// T074–T077 — comprobaciones contra el Grafana LOCAL en marcha, con usuarios reales de ensayo: los
// paneles devuelven datos, el detalle individual no se ve sin permiso y las alertas están cargadas.
// Imprime una línea por comprobación y sale con 1 si alguna falla.

interface Panel {
  type: string;
  title: string;
  datasource?: { uid: string; type: string };
  targets?: { expr: string }[];
}

async function main() {
  const environment = loadEnvironment({ envFile: 'infra/observability/observability.env' });
  const base = 'http://127.0.0.1:3300';
  const auth = (user: string, password: string) =>
    `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
  const admin = auth('admin', environment['GRAFANA_ADMIN_PASSWORD']!);
  const team = auth(TEAM_USER, environment['GRAFANA_TEAM_PASSWORD']!);
  const lead = auth(LEAD_USER, environment['GRAFANA_LEAD_PASSWORD']!);

  let failures = 0;
  const check = (name: string, ok: boolean, detail = '') => {
    if (!ok) failures += 1;
    console.log(`${ok ? 'OK   ' : 'FALLO'} ${name}${detail ? ` — ${detail}` : ''}`);
  };

  async function request(path: string, authorization: string, orgId?: number, body?: unknown) {
    const response = await fetch(`${base}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization,
        'content-type': 'application/json',
        ...(orgId ? { 'x-grafana-org-id': String(orgId) } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: response.status, json, text };
  }

  const query = (
    panel: { uid: string; type: string },
    expr: string,
    authorization: string,
    orgId?: number,
  ) =>
    request('/api/ds/query', authorization, orgId, {
      from: 'now-30d',
      to: 'now',
      queries: [
        {
          refId: 'A',
          datasource: panel,
          expr,
          queryType: panel.type === 'loki' && expr.startsWith('sum') ? 'instant' : 'range',
          instant: panel.type === 'prometheus',
          maxLines: 500,
        },
      ],
    });

  const orgId = Number(
    (
      (await request(`/api/orgs/name/${encodeURIComponent(INDIVIDUAL_ORG)}`, admin)).json as {
        id: number;
      }
    ).id,
  );

  // T074 — cada panel de equipo, consultado por el usuario de lectura del equipo.
  for (const file of ['dora', 'flow', 'quality', 'pipeline', 'contribution']) {
    const dashboard = JSON.parse(
      readFileSync(join(process.cwd(), `infra/observability/dashboards/${file}.json`), 'utf8'),
    ) as { uid: string; panels: Panel[] };
    const individual = file === 'contribution';
    const who = individual ? lead : team;
    const org = individual ? orgId : undefined;
    const found = await request(`/api/dashboards/uid/${dashboard.uid}`, who, org);
    check(`panel ${file}: cargado y visible`, found.status === 200, `HTTP ${found.status}`);
    let empty: string[] = [];
    let queried = 0;
    for (const panel of dashboard.panels) {
      const expr = panel.targets?.[0]?.expr;
      if (!panel.datasource || !expr) continue;
      queried += 1;
      const result = await query(panel.datasource, expr.replaceAll('$__range', '30d'), who, org);
      const frames =
        (
          result.json as {
            results?: { A?: { frames?: { data?: { values?: unknown[][] } }[] } };
          }
        ).results?.A?.frames ?? [];
      const hasData = frames.some((frame) => (frame.data?.values?.[0]?.length ?? 0) > 0);
      if (result.status !== 200 || !hasData) empty = [...empty, panel.title];
    }
    // Producción no tiene datos a propósito: es un ensayo sin producción.
    const unexpected = empty.filter((title) => !title.includes('(producción)'));
    check(
      `panel ${file}: ${queried - empty.length} de ${queried} consultas con datos`,
      unexpected.length === 0,
      unexpected.length > 0
        ? `sin datos: ${unexpected.join('; ')}`
        : empty.length > 0
          ? 'producción sin datos, como corresponde'
          : '',
    );
  }

  // T077 — privacidad: el equipo no ve quién hizo cada cosa.
  const teamEvents = await query(
    { uid: 'loki-equipo', type: 'loki' },
    '{service_name="cafeteria-delivery"}',
    team,
  );
  check(
    'los eventos del equipo no llevan identificadores de persona',
    teamEvents.status === 200 && !teamEvents.text.includes('actorId'),
  );
  const leadEvents = await query(
    { uid: 'loki-individual', type: 'loki' },
    '{service_name="cafeteria-delivery"}',
    lead,
    orgId,
  );
  check(
    'la persona responsable sí ve el detalle individual',
    leadEvents.status === 200 && leadEvents.text.includes('actorId'),
  );
  const sameOrg = await query(
    { uid: 'loki-individual', type: 'loki' },
    '{service_name="cafeteria-delivery"}',
    team,
  );
  check(
    'el usuario del equipo no puede consultar la fuente individual desde su organización',
    sameOrg.status !== 200 && !sameOrg.text.includes('actorId'),
    `HTTP ${sameOrg.status}`,
  );
  const forced = await query(
    { uid: 'loki-individual', type: 'loki' },
    '{service_name="cafeteria-delivery"}',
    team,
    orgId,
  );
  check(
    'ni forzando la organización restringida',
    [401, 403].includes(forced.status) && !forced.text.includes('actorId'),
    `HTTP ${forced.status}`,
  );
  const forcedBoard = await request('/api/dashboards/uid/cafeteria-aporte', team, orgId);
  check(
    'ni abrir su panel',
    [401, 403, 404].includes(forcedBoard.status),
    `HTTP ${forcedBoard.status}`,
  );
  const anonymous = await fetch(`${base}/api/dashboards/uid/cafeteria-dora`);
  check('sin sesión no se ve nada', anonymous.status === 401, `HTTP ${anonymous.status}`);
  const create = await request('/api/datasources', team, undefined, {
    name: 'colada',
    type: 'loki',
    access: 'proxy',
    url: 'http://loki:3100',
  });
  check(
    'el usuario del equipo no puede crear fuentes',
    create.status === 403,
    `HTTP ${create.status}`,
  );
  for (const [name, url] of [
    ['Loki', 'http://127.0.0.1:3100/ready'],
    ['Prometheus', 'http://127.0.0.1:9090/-/ready'],
  ] as const) {
    const reachable = await fetch(url, { signal: AbortSignal.timeout(1500) }).then(
      () => true,
      () => false,
    );
    check(`${name} no está publicado en el equipo anfitrión`, !reachable);
  }

  // T076 — reglas de alerta aprovisionadas.
  const rules = await request('/api/v1/provisioning/alert-rules', admin);
  const uids = (rules.json as { uid: string }[]).map((rule) => rule.uid).sort();
  check(
    'las tres reglas de alerta están cargadas',
    JSON.stringify(uids) ===
      JSON.stringify(['fallos-de-cambios', 'gate-por-debajo', 'main-en-rojo']),
    uids.join(', '),
  );

  console.log(failures === 0 ? 'Todo correcto.' : `${failures} comprobación(es) fallan.`);
  process.exitCode = failures === 0 ? 0 : 1;
}

if (isMain(import.meta.url))
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'No se pudo verificar');
    process.exitCode = 1;
  });
