import { describe, expect, it, jest } from '@jest/globals';
import type { EventoEntrega, MetricaEquipo } from '../../../../packages/contracts/src/telemetry.js';
import { OtlpHttpSink, exportPending, toOtlpLogs, toOtlpMetrics } from './exporter.js';
import type { PendingEvent } from './repository.js';

// T072 — exportador OTLP: confirma solo con 2xx, separa lo individual y no envía ceros falsos.
const event: EventoEntrega = {
  source: 'github',
  externalId: 'pr-18-review-1',
  attempt: 1,
  tipo: 'revision',
  occurredAt: '2026-11-28T10:00:00Z',
  deploymentId: 'dep-1',
  payload: { actorId: 4242, numero: 18 },
};
const pending = (id: number): PendingEvent => ({
  ...event,
  externalId: `e${id}`,
  id,
  retryCount: 0,
});

type Resource = {
  resource: { attributes: { key: string; value: { stringValue?: string } }[] };
  scopeLogs: { logRecords: { body: { stringValue: string }; timeUnixNano: string }[] }[];
};

describe('toOtlpLogs', () => {
  const body = toOtlpLogs([event]) as { resourceLogs: Resource[] };
  const visibility = (item: Resource) =>
    item.resource.attributes.find((a) => a.key === 'cafeteria.visibility')!.value.stringValue;

  it('el flujo de equipo no lleva ningún identificador de persona', () => {
    const team = body.resourceLogs.find((item) => visibility(item) === 'equipo')!;
    expect(JSON.stringify(team)).not.toContain('4242');
    expect(JSON.stringify(team)).not.toContain('actorId');
    expect(team.scopeLogs[0]!.logRecords[0]!.body.stringValue).toBe('{"numero":18}');
  });

  it('el detalle individual viaja en un recurso aparte, marcado como individual', () => {
    const personal = body.resourceLogs.find((item) => visibility(item) === 'individual')!;
    expect(personal.scopeLogs[0]!.logRecords[0]!.body.stringValue).toContain('"actorId":4242');
  });

  it('sin personas no se crea recurso individual', () => {
    const only = toOtlpLogs([{ ...event, payload: { numero: 1 } }]) as { resourceLogs: unknown[] };
    expect(only.resourceLogs).toHaveLength(1);
  });

  it('el tiempo va en nanosegundos y la correlación en atributos', () => {
    const text = JSON.stringify(body);
    expect(text).toContain(`"timeUnixNano":"${Date.parse(event.occurredAt)}000000"`);
    expect(text).toContain('cafeteria.deployment_id');
    expect(text).toContain('github:pr-18-review-1:1:revision');
  });
});

describe('toOtlpMetrics', () => {
  const metric = (over: Partial<MetricaEquipo>): MetricaEquipo => ({
    nombre: 'cobertura_nueva',
    ventana: { desde: '2026-11-01T00:00:00Z', hasta: '2026-11-28T00:00:00Z' },
    valor: 92,
    muestras: 1,
    unidad: 'porcentaje',
    entorno: 'ci',
    fuente: 'sonar',
    equipo: 'cafeteria',
    visibilidad: 'equipo',
    ...over,
  });

  it('no envía las métricas sin datos ni las individuales', () => {
    const body = JSON.stringify(
      toOtlpMetrics([
        metric({}),
        metric({ nombre: 'sin_datos', valor: null, muestras: 0 }),
        metric({ nombre: 'individual', visibilidad: 'individual', subjectId: 7 }),
      ]),
    );
    expect(body).toContain('cafeteria_cobertura_nueva');
    expect(body).not.toContain('sin_datos');
    expect(body).not.toContain('cafeteria_individual');
  });
});

describe('OtlpHttpSink', () => {
  it('envía a /v1/logs y /v1/metrics del colector', async () => {
    const fetcher = jest.fn(async () => new Response('{}', { status: 200 }));
    const sink = new OtlpHttpSink({
      endpoint: 'http://colector:4318',
      fetch: fetcher as unknown as typeof fetch,
    });
    await sink.logs({});
    await sink.metrics({});
    expect(fetcher.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
      'http://colector:4318/v1/logs',
      'http://colector:4318/v1/metrics',
    ]);
  });

  it('sin 2xx no confirma', async () => {
    const sink = new OtlpHttpSink({
      endpoint: 'http://colector:4318',
      fetch: (async () => new Response('x', { status: 503 })) as typeof fetch,
    });
    await expect(sink.logs({})).rejects.toThrow(/503/);
  });
});

describe('exportPending', () => {
  const repository = (batches: PendingEvent[][]) => {
    const delivered: number[] = [];
    const failed: number[] = [];
    return {
      delivered,
      failed,
      claim: async () => batches.shift() ?? [],
      markDelivered: async (ids: readonly number[]) => void delivered.push(...ids),
      markFailed: async (events: readonly { id: number }[]) =>
        void failed.push(...events.map((e) => e.id)),
    };
  };

  it('entrega por lotes hasta vaciar la cola', async () => {
    const repo = repository([[pending(1), pending(2)], [pending(3)]]);
    expect(await exportPending(repo, { logs: async () => {} }, { batchSize: 2 })).toEqual({
      enviados: 3,
      fallidos: 0,
    });
    expect(repo.delivered).toEqual([1, 2, 3]);
  });

  it('si el destino falla marca para reintento, no confirma y deja de insistir', async () => {
    const repo = repository([[pending(1)], [pending(2)]]);
    const result = await exportPending(repo, {
      logs: async () => {
        throw new Error('Grafana caída');
      },
    });
    expect(result).toEqual({ enviados: 0, fallidos: 1 });
    expect(repo.delivered).toEqual([]);
    expect(repo.failed).toEqual([1]);
  });

  it('respeta el máximo de lotes por pasada', async () => {
    const repo = repository([[pending(1)], [pending(2)], [pending(3)]]);
    const result = await exportPending(repo, { logs: async () => {} }, { maxBatches: 2 });
    expect(result.enviados).toBe(2);
  });
});
