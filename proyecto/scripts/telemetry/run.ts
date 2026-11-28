import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Pool } from 'pg';
import { choice, loadEnvironment, url } from '../../packages/config/src/env.js';
import type { Environment } from '../../packages/config/src/env.js';
import { PgDatabase } from '../../packages/contracts/src/pg-database.js';
import { SOURCES } from '../../packages/contracts/src/telemetry.js';
import { OtlpHttpSink } from '../../apps/worker/src/telemetry/exporter.js';
import { TelemetryRepository } from '../../apps/worker/src/telemetry/repository.js';
import { runTelemetry } from '../../apps/worker/src/telemetry/run.js';
import { deploymentSource } from '../../apps/worker/src/telemetry/sources.js';
import type { TelemetrySource } from '../../apps/worker/src/telemetry/sources.js';
import { readJsonList } from '../deploy/local-adapters.js';
import type { RecordedDeployment } from '../../apps/worker/src/telemetry/sources.js';
import { isMain, safeError } from '../local-environment.js';
import { syntheticSource } from './synthetic.js';

// `pnpm telemetry:run`: una pasada de telemetría contra el stack LOCAL de observabilidad. Con
// METRICS_EXPORT_ENABLED distinto de «true» no hace nada. Fuentes: los despliegues locales
// registrados (sin datos personales) o, con --synthetic, datos inventados para ensayar paneles. La
// recogida real de GitHub y Sonar queda apagada hasta la aprobación del equipo (T067).

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Rechazo propio del comando: su mensaje es seguro de mostrar. */
class Refusal extends Error {}

export interface TelemetryCliDeps {
  load: (envFile: string) => Environment;
  log: (line: string) => void;
  root: string;
  fetch?: typeof fetch;
}

export async function runTelemetryCli(args: string[], deps: TelemetryCliDeps): Promise<number> {
  let pool: Pool | undefined;
  try {
    const { values } = parseArgs({
      args: args.filter((argument) => argument !== '--'),
      options: {
        'env-file': { type: 'string', default: '.env' },
        synthetic: { type: 'boolean', default: false },
        endpoint: { type: 'string', default: 'http://127.0.0.1:4318' },
      },
    });
    const environment = deps.load(values['env-file']!);
    if (choice(environment, 'METRICS_EXPORT_ENABLED', ['true', 'false'] as const) !== 'true') {
      deps.log(
        'Exportación de métricas desactivada (METRICS_EXPORT_ENABLED=false): no se hizo nada.',
      );
      return 0;
    }
    if (values.synthetic && environment['APP_ENV'] !== 'local')
      throw new Refusal('Los datos sintéticos solo se admiten en un entorno local');
    const endpoint = new URL(values.endpoint!);
    if (!LOCAL_HOSTS.includes(endpoint.hostname))
      throw new Refusal('El colector debe ser local: no hay destino externo aprobado');
    const databaseUrl = url(environment, 'DATABASE_URL', ['postgresql:', 'postgres:']);
    pool = new Pool({ connectionString: databaseUrl, max: 4 });
    pool.on('error', () => {});

    const deployments = () =>
      readJsonList<RecordedDeployment>(join(deps.root, '.release', 'deployments.json'));
    const sources: TelemetrySource[] = values.synthetic
      ? SOURCES.map((source) => syntheticSource(source))
      : [deploymentSource(deployments)];

    const summary = await runTelemetry({
      repository: new TelemetryRepository(new PgDatabase(pool)),
      sources,
      sink: new OtlpHttpSink({
        endpoint: endpoint.origin,
        ...(deps.fetch ? { fetch: deps.fetch } : {}),
      }),
    });
    for (const item of summary.fuentes)
      deps.log(`fuente ${item.source}: ${item.error ?? `${item.nuevos} eventos nuevos`}`);
    deps.log(
      `eventos: ${summary.eventos.enviados} entregados, ${summary.eventos.fallidos} pendientes de reintento`,
    );
    deps.log(`métricas: ${summary.metricas}`);
    return 0;
  } catch (error) {
    deps.log(error instanceof Refusal ? error.message : safeError(error));
    return 1;
  } finally {
    await pool?.end();
  }
}

if (isMain(import.meta.url)) {
  void runTelemetryCli(process.argv.slice(2), {
    load: (envFile) => loadEnvironment({ envFile }),
    log: (line) => console.log(line),
    root: process.cwd(),
  }).then((code) => {
    process.exitCode = code;
  });
}
