import type { EventoEntrega, MetricaEquipo } from '../../../../packages/contracts/src/telemetry.js';
import { eventKey } from '../../../../packages/contracts/src/telemetry.js';
import { toDelivery } from './repository.js';
import type { PendingEvent, TelemetryRepository } from './repository.js';

// T072 — exportador durable por OTLP/HTTP (OpenTelemetry). Los eventos se confirman solo cuando el
// colector responde bien; si Grafana o el colector fallan, quedan pendientes y se reintentan con
// espera creciente, sin bloquear nada. El detalle individual (quién) viaja SEPARADO del detalle de
// equipo: los registros de equipo salen sin identificadores de persona.

export type Visibility = 'equipo' | 'individual';
/** Claves del payload que identifican a una persona. */
const PERSONAL_KEYS = ['actorId'] as const;

export interface Sink {
  logs(body: unknown): Promise<void>;
  metrics(body: unknown): Promise<void>;
}

/** Quita del evento todo lo que identifica a una persona. */
export function withoutPersonalData<T extends EventoEntrega>(event: T): T {
  const payload = { ...event.payload };
  for (const key of PERSONAL_KEYS) delete payload[key];
  return { ...event, payload };
}

const hasPerson = (event: EventoEntrega) => PERSONAL_KEYS.some((key) => key in event.payload);

const attribute = (key: string, value: string | number) => ({
  key,
  value: typeof value === 'number' ? { intValue: String(value) } : { stringValue: value },
});
const nanos = (iso: string) => `${Date.parse(iso)}000000`;

const resource = (visibility: Visibility) => ({
  attributes: [
    attribute('service.name', 'cafeteria-delivery'),
    attribute('cafeteria.visibility', visibility),
  ],
});

function record(event: EventoEntrega, visibility: Visibility, now: Date) {
  return {
    timeUnixNano: nanos(event.occurredAt),
    observedTimeUnixNano: nanos(now.toISOString()),
    severityText: 'INFO',
    body: { stringValue: JSON.stringify(event.payload) },
    attributes: [
      attribute('cafeteria.source', event.source),
      attribute('cafeteria.type', event.tipo),
      attribute('cafeteria.event_key', eventKey(event)),
      attribute('cafeteria.visibility', visibility),
      ...(event.deploymentId ? [attribute('cafeteria.deployment_id', event.deploymentId)] : []),
    ],
  };
}

/** Cuerpo OTLP: un recurso de equipo (sin personas) y, si las hay, otro individual. */
export function toOtlpLogs(events: readonly EventoEntrega[], now = new Date()) {
  const personal = events.filter(hasPerson);
  const group = (visibility: Visibility, items: readonly EventoEntrega[]) => ({
    resource: resource(visibility),
    scopeLogs: [
      {
        scope: { name: 'cafeteria.delivery' },
        logRecords: items.map((event) => record(event, visibility, now)),
      },
    ],
  });
  return {
    resourceLogs: [
      group('equipo', events.map(withoutPersonalData)),
      ...(personal.length > 0 ? [group('individual', personal)] : []),
    ],
  };
}

/** Métricas de equipo como medidores OTLP. Las que no tienen datos NO se envían (no hay ceros falsos). */
export function toOtlpMetrics(metrics: readonly MetricaEquipo[], now = new Date()) {
  const withData = metrics.filter(
    (m): m is MetricaEquipo & { valor: number } => m.valor !== null && m.visibilidad === 'equipo',
  );
  return {
    resourceMetrics: [
      {
        resource: resource('equipo'),
        scopeMetrics: [
          {
            scope: { name: 'cafeteria.delivery' },
            // Cada medidor va acompañado de su número de muestras: las alertas exigen un mínimo.
            metrics: withData.flatMap((m) => {
              const gauge = (name: string, value: number) => ({
                name,
                gauge: {
                  dataPoints: [
                    {
                      asDouble: value,
                      timeUnixNano: nanos(now.toISOString()),
                      attributes: [
                        attribute('entorno', m.entorno),
                        attribute('equipo', m.equipo),
                        attribute('unidad', m.unidad),
                      ],
                    },
                  ],
                },
              });
              return [
                gauge(`cafeteria_${m.nombre}`, m.valor),
                gauge(`cafeteria_${m.nombre}_muestras`, m.muestras),
              ];
            }),
          },
        ],
      },
    ],
  };
}

export interface HttpSinkConfig {
  /** Origen del colector OTLP/HTTP, p. ej. http://otel-collector:4318. */
  endpoint: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export class OtlpHttpSink implements Sink {
  constructor(private readonly config: HttpSinkConfig) {}

  logs(body: unknown) {
    return this.post('/v1/logs', body);
  }

  metrics(body: unknown) {
    return this.post('/v1/metrics', body);
  }

  private async post(path: string, body: unknown): Promise<void> {
    const response = await (this.config.fetch ?? fetch)(new URL(path, this.config.endpoint).href, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 5000),
    });
    // Sin 2xx no hay confirmación: el evento seguirá pendiente.
    if (!response.ok) throw new Error(`El colector respondió ${response.status}`);
  }
}

export interface ExportResult {
  enviados: number;
  fallidos: number;
}

/** Envía los pendientes por lotes. Nunca lanza por culpa del destino: informa y deja para reintentar. */
export async function exportPending(
  repository: Pick<TelemetryRepository, 'claim' | 'markDelivered' | 'markFailed'>,
  sink: Pick<Sink, 'logs'>,
  options: { batchSize?: number; maxBatches?: number } = {},
): Promise<ExportResult> {
  const batchSize = options.batchSize ?? 100;
  const maxBatches = options.maxBatches ?? 50;
  const result: ExportResult = { enviados: 0, fallidos: 0 };
  for (let batch = 0; batch < maxBatches; batch++) {
    const events: PendingEvent[] = await repository.claim(batchSize);
    if (events.length === 0) break;
    try {
      await sink.logs(toOtlpLogs(events.map(toDelivery)));
    } catch {
      await repository.markFailed(events);
      result.fallidos += events.length;
      // El destino no responde: insistir con más lotes solo gastaría reintentos.
      break;
    }
    await repository.markDelivered(events.map((event) => event.id));
    result.enviados += events.length;
  }
  return result;
}
