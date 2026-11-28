import { exportPending, toOtlpMetrics } from './exporter.js';
import type { ExportResult, Sink } from './exporter.js';
import { doraMetrics, pipelineMetrics, qualityMetrics } from './metrics.js';
import type { TelemetryRepository } from './repository.js';
import { collectAll } from './sources.js';
import type { CollectResult, TelemetrySource } from './sources.js';

// Una pasada de telemetría: recoger → persistir → exportar → publicar las métricas del equipo.
// Ningún fallo del destino (Grafana, colector) detiene la pasada ni pierde datos: lo no entregado
// queda en la base y se reintenta en la siguiente.

export const METRIC_WINDOW_DAYS = 30;

export interface RunDeps {
  repository: TelemetryRepository;
  sources: readonly TelemetrySource[];
  sink: Sink;
  now?: Date;
}

export interface RunSummary {
  fuentes: CollectResult[];
  eventos: ExportResult;
  metricas: 'publicadas' | 'sin_datos' | 'pendientes';
}

export async function runTelemetry(deps: RunDeps): Promise<RunSummary> {
  const now = deps.now ?? new Date();
  const fuentes = await collectAll(deps.repository, deps.sources, now);
  const eventos = await exportPending(deps.repository, deps.sink);

  const window = {
    desde: new Date(now.getTime() - METRIC_WINDOW_DAYS * 86_400_000).toISOString(),
    // La ventana incluye lo ocurrido hasta este instante.
    hasta: new Date(now.getTime() + 1000).toISOString(),
  };
  const events = await deps.repository.since(window.desde);
  const metrics = [
    ...doraMetrics(events, window, 'staging'),
    ...doraMetrics(events, window, 'production'),
    ...pipelineMetrics(events, window),
    ...qualityMetrics(events, window),
  ];
  let metricas: RunSummary['metricas'] = 'sin_datos';
  if (metrics.some((metric) => metric.valor !== null)) {
    try {
      await deps.sink.metrics(toOtlpMetrics(metrics, now));
      metricas = 'publicadas';
    } catch {
      // Son medidores derivados: en la próxima pasada se vuelven a calcular desde los eventos.
      metricas = 'pendientes';
    }
  }
  return { fuentes, eventos, metricas };
}
