import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadEnvironment } from '../../packages/config/src/env.js';
import type { Environment } from '../../packages/config/src/env.js';
import { isMain } from '../local-environment.js';

// T073 — la parte de Grafana que no se puede aprovisionar con archivos: la organización restringida
// «Aporte individual», su fuente de datos (inquilino individual de Loki), su panel y dos usuarios de
// ensayo. La frontera de acceso es la ORGANIZACIÓN: quien no pertenece a ella no puede consultar esos
// datos ni por la interfaz ni por la API. Idempotente y solo contra un Grafana local.

export const INDIVIDUAL_ORG = 'Aporte individual';
export const TEAM_USER = 'equipo-lectura';
export const LEAD_USER = 'responsable-aporte';
// Fijo a propósito: aquí viaja la contraseña de administrador y no se elige por línea de comandos.
export const LOCAL_GRAFANA = 'http://127.0.0.1:3300';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const DATASOURCES = join(import.meta.dirname, '../../infra/observability/datasources.yaml');

/**
 * Dirección de Loki dentro de la red de Docker, tomada del mismo archivo que aprovisiona la fuente
 * del equipo. Ese tramo no sale del anfitrión y no está cifrado: Loki no se publica.
 */
export function teamLokiUrl(): string {
  const url = /uid: loki-equipo[\s\S]*?url: (\S+)/.exec(readFileSync(DATASOURCES, 'utf8'))?.[1];
  if (!url) throw new Error('datasources.yaml no declara la URL de loki-equipo');
  return url;
}

export interface SetupDeps {
  environment: Environment;
  baseUrl: string;
  dashboard: Record<string, unknown>;
  fetch?: typeof fetch;
}

export async function setupGrafana(deps: SetupDeps): Promise<{ orgId: number }> {
  const base = new URL(deps.baseUrl);
  if (!LOCAL_HOSTS.has(base.hostname)) throw new Error('El Grafana debe ser local');
  const need = (name: string) => {
    const value = deps.environment[name];
    if (!value || value.length < 12) throw new Error(`Falta ${name} (12 caracteres o más)`);
    return value;
  };
  const admin = need('GRAFANA_ADMIN_PASSWORD');
  const users = [
    { login: TEAM_USER, password: need('GRAFANA_TEAM_PASSWORD') },
    { login: LEAD_USER, password: need('GRAFANA_LEAD_PASSWORD') },
  ];
  const fetcher = deps.fetch ?? fetch;

  async function call(
    method: string,
    path: string,
    options: { body?: unknown; orgId?: number; accept?: number[] } = {},
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await fetcher(new URL(path, base).href, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`admin:${admin}`).toString('base64')}`,
        'content-type': 'application/json',
        ...(options.orgId ? { 'x-grafana-org-id': String(options.orgId) } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      redirect: 'error',
    });
    if (!response.ok && !(options.accept ?? []).includes(response.status))
      throw new Error(`Grafana respondió ${response.status} a ${method} ${path}`);
    const text = await response.text();
    return {
      status: response.status,
      body: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
    };
  }

  const found = await call('GET', `/api/orgs/name/${encodeURIComponent(INDIVIDUAL_ORG)}`, {
    accept: [404],
  });
  const orgId =
    found.status === 404
      ? Number((await call('POST', '/api/orgs', { body: { name: INDIVIDUAL_ORG } })).body['orgId'])
      : Number(found.body['id']);

  for (const user of users) {
    // 412: el usuario ya existe.
    await call('POST', '/api/admin/users', {
      body: { login: user.login, name: user.login, password: user.password },
      accept: [412],
    });
  }
  // Solo la persona responsable pertenece a la organización restringida. 409: ya era miembro.
  await call('POST', `/api/orgs/${orgId}/users`, {
    body: { loginOrEmail: LEAD_USER, role: 'Viewer' },
    accept: [409],
  });

  await call('POST', '/api/datasources', {
    orgId,
    accept: [409],
    body: {
      name: 'Eventos individuales',
      uid: 'loki-individual',
      type: 'loki',
      access: 'proxy',
      url: teamLokiUrl(),
      isDefault: true,
      jsonData: { httpHeaderName1: 'X-Scope-OrgID' },
      secureJsonData: { httpHeaderValue1: 'individual' },
    },
  });
  await call('POST', '/api/dashboards/db', {
    orgId,
    body: { dashboard: { ...deps.dashboard, id: null }, overwrite: true },
  });
  return { orgId };
}

if (isMain(import.meta.url)) {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((argument) => argument !== '--'),
    options: {
      'env-file': { type: 'string', default: 'infra/observability/observability.env' },
    },
  });
  const dashboard = JSON.parse(
    readFileSync(join(process.cwd(), 'infra/observability/dashboards/contribution.json'), 'utf8'),
  ) as Record<string, unknown>;
  void setupGrafana({
    environment: loadEnvironment({ envFile: values['env-file']! }),
    baseUrl: LOCAL_GRAFANA,
    dashboard,
  }).then(
    ({ orgId }) => console.log(`Organización restringida lista (id ${orgId}).`),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : 'No se pudo preparar Grafana');
      process.exitCode = 1;
    },
  );
}
