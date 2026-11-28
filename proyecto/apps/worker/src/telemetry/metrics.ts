import { metricaEquipo } from '../../../../packages/contracts/src/telemetry.js';
import type { EventoEntrega, MetricaEquipo } from '../../../../packages/contracts/src/telemetry.js';

// T069/T074 — métricas DEL EQUIPO derivadas de los eventos (plan, tabla de paneles). Reglas: sin
// muestras el valor es null («sin datos», nunca un cero inventado); staging no cuenta como
// producción; el aporte individual no puntúa ni ordena a las personas.

export interface Window {
  desde: string;
  hasta: string;
}
export type DeployEnvironment = 'staging' | 'production';

const TEAM = 'cafeteria';
const HOUR_MS = 3_600_000;

const inWindow = (window: Window) => (event: EventoEntrega) =>
  event.occurredAt >= window.desde && event.occurredAt < window.hasta;

const millis = (iso: string) => Date.parse(iso);
const mean = (values: readonly number[]) =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
const text = (event: EventoEntrega, key: string) => {
  const value = event.payload[key];
  return typeof value === 'string' ? value : undefined;
};
const number = (event: EventoEntrega, key: string) => {
  const value = event.payload[key];
  return typeof value === 'number' ? value : undefined;
};

function metric(
  window: Window,
  input: Pick<MetricaEquipo, 'nombre' | 'unidad' | 'entorno' | 'fuente'> & {
    valor: number | null;
    muestras: number;
  },
): MetricaEquipo {
  return metricaEquipo.parse({
    ...input,
    ventana: window,
    equipo: TEAM,
    visibilidad: 'equipo',
  });
}

/** Cuatro métricas DORA de un entorno de despliegue. */
export function doraMetrics(
  events: readonly EventoEntrega[],
  window: Window,
  entorno: DeployEnvironment,
): MetricaEquipo[] {
  const ordered = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const sameEnv = (event: EventoEntrega) => text(event, 'entorno') === entorno;
  const deploys = ordered.filter((e) => e.tipo === 'despliegue' && sameEnv(e));
  const rollbacks = ordered.filter((e) => e.tipo === 'rollback' && sameEnv(e));
  const scoped = deploys.filter(inWindow(window));
  const successful = scoped.filter((e) => text(e, 'resultado') === 'correcto');

  // Plazo: del primer commit incluido (posterior al despliegue correcto anterior) hasta desplegar.
  const commits = ordered.filter((e) => e.tipo === 'commit');
  const leadTimes: number[] = [];
  for (const deploy of successful) {
    const previous = deploys
      .filter((d) => text(d, 'resultado') === 'correcto' && d.occurredAt < deploy.occurredAt)
      .at(-1);
    const first = commits.find(
      (c) => c.occurredAt <= deploy.occurredAt && (!previous || c.occurredAt > previous.occurredAt),
    );
    if (first) leadTimes.push((millis(deploy.occurredAt) - millis(first.occurredAt)) / HOUR_MS);
  }

  const failed = scoped.filter((e) => text(e, 'resultado') !== 'correcto');
  const restores = rollbacks
    .filter(inWindow(window))
    .map((e) => number(e, 'restauracionMs'))
    .filter((value): value is number => value !== undefined)
    .map((value) => value / 60_000);

  const base = { entorno, fuente: 'deploy' as const };
  const leadTime = mean(leadTimes);
  return [
    metric(window, {
      ...base,
      nombre: 'frecuencia_de_despliegue',
      unidad: 'despliegues',
      valor: scoped.length === 0 ? null : successful.length,
      muestras: scoped.length,
    }),
    metric(window, {
      ...base,
      nombre: 'plazo_de_entrega',
      unidad: 'horas',
      valor: leadTime,
      muestras: leadTimes.length,
    }),
    metric(window, {
      ...base,
      nombre: 'tasa_de_fallo_de_cambios',
      unidad: 'proporcion',
      valor: scoped.length === 0 ? null : failed.length / scoped.length,
      muestras: scoped.length,
    }),
    metric(window, {
      ...base,
      nombre: 'tiempo_de_restauracion',
      unidad: 'minutos',
      valor: mean(restores),
      muestras: restores.length,
    }),
  ];
}

/** Salud del pipeline y flujo de revisión, a partir de ejecuciones y propuestas. */
export function pipelineMetrics(events: readonly EventoEntrega[], window: Window): MetricaEquipo[] {
  const scoped = events.filter(inWindow(window));
  const runs = scoped.filter((e) => e.tipo === 'ejecucion');
  const mainRuns = runs.filter((e) => text(e, 'rama') === 'main');
  const durations = runs
    .map((e) => number(e, 'durationMs'))
    .filter((value): value is number => value !== undefined)
    .map((value) => value / 60_000);

  // Intermitente: una ejecución que falló en un intento y pasó en otro posterior. El fallo no se borra.
  const byRun = new Map<string, EventoEntrega[]>();
  for (const run of runs) byRun.set(run.externalId, [...(byRun.get(run.externalId) ?? []), run]);
  const intermittent = [...byRun.values()].filter((attempts) => {
    const failure = attempts.find((a) => text(a, 'resultado') === 'failure');
    return (
      failure !== undefined &&
      attempts.some((a) => a.attempt > failure.attempt && text(a, 'resultado') === 'success')
    );
  }).length;

  const merged = scoped.filter((e) => e.tipo === 'pr_fusionado');
  const openToMerge = merged
    .map((e) => number(e, 'abiertoMs'))
    .filter((value): value is number => value !== undefined)
    .map((value) => value / HOUR_MS);

  // Primera revisión: del momento en que se abre la propuesta a la primera revisión recibida.
  const firstReview: number[] = [];
  for (const opened of scoped.filter((e) => e.tipo === 'pr_abierto')) {
    const reviews = events
      .filter((e) => e.tipo === 'revision' && e.payload['numero'] === opened.payload['numero'])
      .map((e) => millis(e.occurredAt) - millis(opened.occurredAt))
      .filter((elapsed) => elapsed >= 0);
    if (reviews.length > 0) firstReview.push(Math.min(...reviews) / HOUR_MS);
  }

  const base = { entorno: 'ci' as const, fuente: 'actions' as const };
  return [
    metric(window, {
      ...base,
      nombre: 'exito_en_main',
      unidad: 'proporcion',
      valor:
        mainRuns.length === 0
          ? null
          : mainRuns.filter((e) => text(e, 'resultado') === 'success').length / mainRuns.length,
      muestras: mainRuns.length,
    }),
    metric(window, {
      ...base,
      nombre: 'duracion_de_job',
      unidad: 'minutos',
      valor: mean(durations),
      muestras: durations.length,
    }),
    metric(window, {
      ...base,
      nombre: 'fallos_intermitentes',
      unidad: 'ejecuciones',
      valor: byRun.size === 0 ? null : intermittent,
      muestras: byRun.size,
    }),
    metric(window, {
      ...base,
      fuente: 'github',
      nombre: 'apertura_a_fusion',
      unidad: 'horas',
      valor: mean(openToMerge),
      muestras: openToMerge.length,
    }),
    metric(window, {
      ...base,
      fuente: 'github',
      nombre: 'primera_revision',
      unidad: 'horas',
      valor: mean(firstReview),
      muestras: firstReview.length,
    }),
  ];
}

/** Último resultado de calidad de la ventana (cobertura, hallazgos y gate). */
export function qualityMetrics(events: readonly EventoEntrega[], window: Window): MetricaEquipo[] {
  const quality = events
    .filter(inWindow(window))
    .filter((e) => e.tipo === 'calidad')
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const latest = quality.at(-1);
  const gates = quality.filter((e) => text(e, 'gate') !== undefined);
  const base = { entorno: 'ci' as const, fuente: 'sonar' as const };
  const fromLatest = (nombre: string, key: string, unidad: string) => {
    const value = latest ? number(latest, key) : undefined;
    return metric(window, {
      ...base,
      nombre,
      unidad,
      valor: value ?? null,
      muestras: value === undefined ? 0 : 1,
    });
  };
  return [
    fromLatest('cobertura_nueva', 'cobertura', 'porcentaje'),
    fromLatest('bugs_nuevos', 'bugs', 'hallazgos'),
    fromLatest('vulnerabilidades_nuevas', 'vulnerabilidades', 'hallazgos'),
    fromLatest('duplicacion_nueva', 'duplicacion', 'porcentaje'),
    metric(window, {
      ...base,
      nombre: 'gates_aprobados',
      unidad: 'proporcion',
      valor:
        gates.length === 0
          ? null
          : gates.filter((e) => text(e, 'gate') === 'OK').length / gates.length,
      muestras: gates.length,
    }),
  ];
}

export interface Contribution {
  subjectId: number;
  prs: number;
  revisiones: number;
  commits: number;
  pruebas: number;
  documentacion: number;
}

/**
 * Aporte por persona para el panel de ACCESO RESTRINGIDO. Cada actividad cuenta por separado, sin
 * suma ni puntuación, y la lista se ordena por identificador: no es un ranking.
 */
export function contributionByPerson(
  events: readonly EventoEntrega[],
  window: Window,
): Contribution[] {
  const people = new Map<number, Contribution>();
  for (const event of events.filter(inWindow(window))) {
    const subjectId = number(event, 'actorId');
    if (subjectId === undefined) continue;
    const row = people.get(subjectId) ?? {
      subjectId,
      prs: 0,
      revisiones: 0,
      commits: 0,
      pruebas: 0,
      documentacion: 0,
    };
    if (event.tipo === 'pr_abierto') row.prs += 1;
    if (event.tipo === 'revision') row.revisiones += 1;
    if (event.tipo === 'commit') {
      row.commits += 1;
      if (text(event, 'tipo') === 'test') row.pruebas += 1;
      if (text(event, 'tipo') === 'docs') row.documentacion += 1;
    }
    people.set(subjectId, row);
  }
  return [...people.values()].sort((a, b) => a.subjectId - b.subjectId);
}
