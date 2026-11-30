import { ALLOWED_REPOSITORIES } from '../../../../packages/contracts/src/telemetry.js';
import type {
  CursorFuente,
  EventoEntrega,
  Source,
} from '../../../../packages/contracts/src/telemetry.js';
import type { TelemetryRepository } from './repository.js';

// T071 — fuentes de la entrega (GitHub, Actions, Sonar y los manifiestos de despliegue). Solo se
// extrae lo mínimo: números, fechas, resultados y el tipo de cada commit. Nunca títulos, cuerpos,
// comentarios, nombres, logins ni correos. El identificador de la persona (`actorId`) se omite por
// defecto: recogerlo requiere la aprobación del equipo (inventario T067).

export const OVERLAP_MINUTES = 10;
export const INITIAL_DAYS = 30;
const MAX_PAGES = 10;
const PAGE_SIZE = 100;

export interface SourceOptions {
  fetch?: typeof fetch;
  /** Recoger quién hizo cada actividad. Apagado salvo aprobación explícita del equipo. */
  includeActors?: boolean;
}

export interface TelemetrySource {
  source: Source;
  /** `false` en fuentes de ensayo: no deben mover el cursor de la fuente real. */
  usaCursor?: boolean;
  /** Eventos ocurridos o actualizados desde `since` (ya con el solapamiento aplicado). */
  collect(since: Date): Promise<EventoEntrega[]>;
}

/** Desde dónde pedir: la marca de agua menos el solapamiento, o los últimos 30 días la primera vez. */
export function sinceFor(cursor: CursorFuente | null, now: Date): Date {
  if (!cursor) return new Date(now.getTime() - INITIAL_DAYS * 86_400_000);
  return new Date(Date.parse(cursor.watermark) - OVERLAP_MINUTES * 60_000);
}

const utc = (value: string) => new Date(value).toISOString();

async function getJson<T>(fetcher: typeof fetch, url: string, token?: string): Promise<T> {
  const response = await fetcher(url, {
    headers: {
      accept: 'application/vnd.github+json, application/json',
      'user-agent': 'cafeteria-telemetria',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  // El mensaje no incluye la URL completa ni cabeceras: podrían llevar identificadores.
  if (!response.ok) throw new Error(`La fuente respondió ${response.status}`);
  return (await response.json()) as T;
}

export interface GithubConfig extends SourceOptions {
  repository: (typeof ALLOWED_REPOSITORIES)[number];
  token?: string | undefined;
  apiUrl?: string;
}

interface GithubUser {
  id: number;
}
interface PullRequest {
  number: number;
  created_at: string;
  updated_at: string;
  merged_at: string | null;
  user: GithubUser | null;
}
interface Review {
  id: number;
  state: string;
  submitted_at: string | null;
  user: GithubUser | null;
}
interface Commit {
  sha: string;
  commit: { message: string; committer: { date: string } };
  author: GithubUser | null;
}

const actor = (user: GithubUser | null, include: boolean | undefined) =>
  include && user ? { actorId: user.id } : {};

/** Solo el tipo y el alcance de un Conventional Commit; el texto del mensaje no se guarda. */
export function conventionalParts(message: string): { tipo: string; alcance: string } {
  const match = /^([a-z]+)(?:\(([a-z-]+)\))?!?:/.exec(message.split('\n', 1)[0] ?? '');
  return { tipo: match?.[1] ?? 'otro', alcance: match?.[2] ?? 'ninguno' };
}

export function githubSource(config: GithubConfig): TelemetrySource {
  const fetcher = config.fetch ?? fetch;
  const base = `${config.apiUrl ?? 'https://api.github.com'}/repos/${config.repository}`;
  const get = <T>(path: string) => getJson<T>(fetcher, `${base}${path}`, config.token);

  async function pulls(since: Date): Promise<EventoEntrega[]> {
    const events: EventoEntrega[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const items = await get<PullRequest[]>(
        `/pulls?state=all&sort=updated&direction=desc&per_page=${PAGE_SIZE}&page=${page}`,
      );
      const recent = items.filter((pr) => Date.parse(pr.updated_at) >= since.getTime());
      for (const pr of recent) {
        events.push({
          source: 'github',
          externalId: `pr-${pr.number}`,
          attempt: 1,
          tipo: 'pr_abierto',
          occurredAt: utc(pr.created_at),
          payload: { numero: pr.number, ...actor(pr.user, config.includeActors) },
        });
        if (pr.merged_at)
          events.push({
            source: 'github',
            externalId: `pr-${pr.number}`,
            attempt: 1,
            tipo: 'pr_fusionado',
            occurredAt: utc(pr.merged_at),
            payload: {
              numero: pr.number,
              abiertoMs: Date.parse(pr.merged_at) - Date.parse(pr.created_at),
            },
          });
        const reviews = await get<Review[]>(`/pulls/${pr.number}/reviews?per_page=${PAGE_SIZE}`);
        for (const review of reviews) {
          if (!review.submitted_at) continue;
          events.push({
            source: 'github',
            externalId: `review-${review.id}`,
            attempt: 1,
            tipo: 'revision',
            occurredAt: utc(review.submitted_at),
            payload: {
              numero: pr.number,
              estado: review.state.toLowerCase(),
              ...actor(review.user, config.includeActors),
            },
          });
        }
      }
      // Ordenado por actualización: en cuanto aparece uno anterior, no hace falta seguir.
      if (items.length < PAGE_SIZE || recent.length < items.length) break;
    }
    return events;
  }

  async function commits(since: Date): Promise<EventoEntrega[]> {
    const events: EventoEntrega[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const items = await get<Commit[]>(
        `/commits?sha=main&since=${since.toISOString()}&per_page=${PAGE_SIZE}&page=${page}`,
      );
      for (const item of items)
        events.push({
          source: 'github',
          externalId: item.sha,
          attempt: 1,
          tipo: 'commit',
          occurredAt: utc(item.commit.committer.date),
          payload: {
            sha: item.sha,
            ...conventionalParts(item.commit.message),
            ...actor(item.author, config.includeActors),
          },
        });
      if (items.length < PAGE_SIZE) break;
    }
    return events;
  }

  return {
    source: 'github',
    collect: async (since) => [...(await pulls(since)), ...(await commits(since))],
  };
}

interface WorkflowRun {
  id: number;
  name: string;
  run_attempt: number;
  head_branch: string | null;
  head_sha: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  run_started_at: string;
  updated_at: string;
}

const runResult = (conclusion: string | null) =>
  conclusion === 'success' || conclusion === 'cancelled' || conclusion === 'skipped'
    ? conclusion
    : 'failure';

const runEvent = (run: WorkflowRun): EventoEntrega => ({
  source: 'actions',
  externalId: `run-${run.id}`,
  attempt: run.run_attempt,
  tipo: 'ejecucion',
  occurredAt: utc(run.updated_at),
  payload: {
    job: run.name.slice(0, 120),
    rama: (run.head_branch ?? '').slice(0, 120),
    sha: run.head_sha,
    resultado: runResult(run.conclusion),
    durationMs: Math.max(0, Date.parse(run.updated_at) - Date.parse(run.run_started_at)),
  },
});

export function actionsSource(config: GithubConfig): TelemetrySource {
  const fetcher = config.fetch ?? fetch;
  const base = `${config.apiUrl ?? 'https://api.github.com'}/repos/${config.repository}/actions`;
  const get = <T>(path: string) => getJson<T>(fetcher, `${base}${path}`, config.token);
  return {
    source: 'actions',
    async collect(since) {
      const events: EventoEntrega[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const { workflow_runs: runs } = await get<{ workflow_runs: WorkflowRun[] }>(
          `/runs?created=${encodeURIComponent(`>=${since.toISOString()}`)}&per_page=${PAGE_SIZE}&page=${page}`,
        );
        for (const run of runs) {
          if (run.status !== 'completed') continue;
          // Los intentos anteriores se conservan: un reintento que pasa no borra el fallo original.
          for (let attempt = 1; attempt < run.run_attempt; attempt++)
            events.push(runEvent(await get<WorkflowRun>(`/runs/${run.id}/attempts/${attempt}`)));
          events.push(runEvent(run));
        }
        if (runs.length < PAGE_SIZE) break;
      }
      return events;
    },
  };
}

export interface SonarConfig {
  projectKey: string;
  apiUrl?: string;
  token?: string | undefined;
  fetch?: typeof fetch;
}

const SONAR_METRICS: Record<string, string> = {
  coverage: 'cobertura',
  bugs: 'bugs',
  vulnerabilities: 'vulnerabilidades',
  duplicated_lines_density: 'duplicacion',
};

export function sonarSource(config: SonarConfig): TelemetrySource {
  const fetcher = config.fetch ?? fetch;
  const base = config.apiUrl ?? 'https://sonarcloud.io';
  const key = encodeURIComponent(config.projectKey);
  const get = <T>(path: string) => getJson<T>(fetcher, `${base}${path}`, config.token);
  return {
    source: 'sonar',
    async collect(since) {
      const { analyses } = await get<{ analyses: { key: string; date: string }[] }>(
        `/api/project_analyses/search?project=${key}&ps=1`,
      );
      const latest = analyses[0];
      if (!latest || Date.parse(latest.date) < since.getTime()) return [];
      const gate = await get<{ projectStatus: { status: string } }>(
        `/api/qualitygates/project_status?analysisId=${encodeURIComponent(latest.key)}`,
      );
      const measures = await get<{
        component: { measures: { metric: string; value?: string }[] };
      }>(
        `/api/measures/component?component=${key}&metricKeys=${Object.keys(SONAR_METRICS).join(',')}`,
      );
      const payload: EventoEntrega['payload'] = { gate: gate.projectStatus.status };
      for (const { metric, value } of measures.component.measures) {
        const name = SONAR_METRICS[metric];
        // Una medida ausente no se convierte en cero.
        if (name && value !== undefined && Number.isFinite(Number(value)))
          payload[name] = Number(value);
      }
      return [
        {
          source: 'sonar',
          externalId: latest.key,
          attempt: 1,
          tipo: 'calidad',
          occurredAt: utc(latest.date),
          payload,
        },
      ];
    },
  };
}

/** Despliegue tal como lo registra el orquestador de liberación (proyecto/.release). */
export interface RecordedDeployment {
  id: string;
  candidateId: string;
  entorno: string;
  estado: string;
  start: string;
  end?: string;
  updatedAt?: string;
}

const ROLLED_BACK = ['revertido', 'fallo_de_restauracion'];
const FINISHED = ['correcto', 'fallido', ...ROLLED_BACK];

export function deploymentSource(
  read: () => RecordedDeployment[] | Promise<RecordedDeployment[]>,
): TelemetrySource {
  return {
    source: 'deploy',
    async collect(since) {
      const events: EventoEntrega[] = [];
      for (const item of await read()) {
        const end = item.end ?? item.updatedAt;
        if (!end || !FINISHED.includes(item.estado) || Date.parse(end) < since.getTime()) continue;
        const base = {
          source: 'deploy' as const,
          externalId: item.id,
          attempt: 1,
          occurredAt: utc(end),
          deploymentId: item.id,
        };
        events.push({
          ...base,
          tipo: 'despliegue',
          payload: {
            entorno: item.entorno,
            candidato: item.candidateId,
            resultado: item.estado === 'correcto' ? 'correcto' : 'fallido',
          },
        });
        if (ROLLED_BACK.includes(item.estado))
          events.push({
            ...base,
            tipo: 'rollback',
            payload: {
              entorno: item.entorno,
              candidato: item.candidateId,
              restaurado: item.estado === 'revertido',
              restauracionMs: Math.max(0, Date.parse(end) - Date.parse(item.start)),
            },
          });
      }
      return events;
    },
  };
}

export interface CollectResult {
  source: Source;
  nuevos: number;
  error?: string;
}

/**
 * Recoge todas las fuentes. Cada una avanza su propio cursor solo si su lote se guardó; si una falla,
 * las demás siguen y en la próxima pasada se vuelve a pedir desde donde iba.
 */
export async function collectAll(
  repository: Pick<TelemetryRepository, 'cursor' | 'saveBatch'>,
  sources: readonly TelemetrySource[],
  now: Date = new Date(),
): Promise<CollectResult[]> {
  const results: CollectResult[] = [];
  for (const source of sources) {
    try {
      const since = sinceFor(await repository.cursor(source.source), now);
      const events = await source.collect(since);
      const { inserted } = await repository.saveBatch(
        events,
        source.usaCursor === false
          ? undefined
          : {
              source: source.source,
              lastCursor: events.at(-1)?.externalId ?? 'vacio',
              watermark: now.toISOString(),
            },
      );
      results.push({ source: source.source, nuevos: inserted });
    } catch (error) {
      results.push({
        source: source.source,
        nuevos: 0,
        error: error instanceof Error ? error.message : 'Error desconocido',
      });
    }
  }
  return results;
}
