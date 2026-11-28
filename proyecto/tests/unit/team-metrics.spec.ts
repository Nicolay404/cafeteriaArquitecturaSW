import { describe, expect, it } from 'vitest';
import {
  contributionByPerson,
  doraMetrics,
  pipelineMetrics,
  qualityMetrics,
} from '../../apps/worker/src/telemetry/metrics.js';
import type { EventoEntrega } from '../../packages/contracts/src/telemetry.js';

// T069 — DORA, flujo, salud, calidad y aporte con eventos SINTÉTICOS: sin muestras no hay ceros,
// staging no es producción y el aporte individual no puntúa ni ordena personas.
const window = { desde: '2026-11-01T00:00:00Z', hasta: '2026-12-01T00:00:00Z' };
const at = (day: number, hour = 12) =>
  `2026-11-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;
let n = 0;
const event = (
  tipo: EventoEntrega['tipo'],
  occurredAt: string,
  payload: EventoEntrega['payload'] = {},
  extra: Partial<EventoEntrega> = {},
): EventoEntrega => ({
  source: 'deploy',
  externalId: `e${++n}`,
  attempt: 1,
  tipo,
  occurredAt,
  payload,
  ...extra,
});
const value = (metrics: ReturnType<typeof doraMetrics>, name: string) => {
  const found = metrics.find((m) => m.nombre === name)!;
  return [found.valor, found.muestras];
};

describe('DORA', () => {
  const events = [
    event('commit', at(1)),
    event('commit', at(2)),
    event('despliegue', at(3), { entorno: 'production', resultado: 'correcto' }),
    event('commit', at(5)),
    event('despliegue', at(6), { entorno: 'production', resultado: 'fallido' }),
    event('rollback', at(6, 13), { entorno: 'production', restauracionMs: 4 * 60_000 }),
    event('despliegue', at(8), { entorno: 'production', resultado: 'correcto' }),
    event('despliegue', at(9), { entorno: 'staging', resultado: 'correcto' }),
  ];

  it('calcula frecuencia, plazo, tasa de fallo y restauración de producción', () => {
    const dora = doraMetrics(events, window, 'production');
    expect(value(dora, 'frecuencia_de_despliegue')).toEqual([2, 3]);
    // 1.er despliegue: del commit del día 1 (48 h). 2.º: del commit del día 5 (72 h).
    expect(value(dora, 'plazo_de_entrega')).toEqual([60, 2]);
    expect(value(dora, 'tasa_de_fallo_de_cambios')).toEqual([1 / 3, 3]);
    expect(value(dora, 'tiempo_de_restauracion')).toEqual([4, 1]);
  });

  it('staging no cuenta como producción ni al revés', () => {
    const staging = doraMetrics(events, window, 'staging');
    expect(value(staging, 'frecuencia_de_despliegue')).toEqual([1, 1]);
    expect(value(staging, 'tiempo_de_restauracion')).toEqual([null, 0]);
    expect(staging.every((m) => m.entorno === 'staging')).toBe(true);
  });

  it('sin despliegues dice «sin datos» (nulo), nunca cero', () => {
    for (const metric of doraMetrics([], window, 'production')) {
      expect(metric.valor).toBeNull();
      expect(metric.muestras).toBe(0);
    }
  });

  it('con despliegues pero ninguno correcto, la frecuencia sí es cero: hay muestras', () => {
    const only = [event('despliegue', at(3), { entorno: 'production', resultado: 'fallido' })];
    const dora = doraMetrics(only, window, 'production');
    expect(value(dora, 'frecuencia_de_despliegue')).toEqual([0, 1]);
    expect(value(dora, 'plazo_de_entrega')).toEqual([null, 0]);
  });

  it('ignora lo que cae fuera de la ventana', () => {
    const old = [
      event('despliegue', '2026-10-31T23:59:59Z', { entorno: 'production', resultado: 'correcto' }),
      event('despliegue', window.hasta, { entorno: 'production', resultado: 'correcto' }),
    ];
    expect(value(doraMetrics(old, window, 'production'), 'frecuencia_de_despliegue')).toEqual([
      null,
      0,
    ]);
  });
});

describe('salud del pipeline y flujo', () => {
  const run = (
    id: string,
    attempt: number,
    resultado: string,
    rama = 'main',
    durationMs = 60_000,
  ) =>
    event(
      'ejecucion',
      at(10, attempt),
      { rama, resultado, durationMs, job: 'build' },
      { externalId: id, attempt, source: 'actions' },
    );

  it('calcula éxito en main y duración, y conserva el fallo intermitente original', () => {
    const metrics = pipelineMetrics(
      [
        run('r1', 1, 'failure'),
        run('r1', 2, 'success'),
        run('r2', 1, 'success', 'feature/x', 180_000),
        event('pr_fusionado', at(11), { abiertoMs: 7_200_000 }),
      ],
      window,
    );
    expect(value(metrics, 'exito_en_main')).toEqual([0.5, 2]);
    expect(value(metrics, 'duracion_de_job')).toEqual([(1 + 1 + 3) / 3, 3]);
    expect(value(metrics, 'fallos_intermitentes')).toEqual([1, 2]);
    expect(value(metrics, 'apertura_a_fusion')).toEqual([2, 1]);
  });

  it('un fallo que nunca pasó no es intermitente', () => {
    const metrics = pipelineMetrics([run('r3', 1, 'failure'), run('r3', 2, 'failure')], window);
    expect(value(metrics, 'fallos_intermitentes')).toEqual([0, 1]);
  });

  it('mide hasta la primera revisión de cada propuesta e ignora las que no tienen', () => {
    const metrics = pipelineMetrics(
      [
        event('pr_abierto', at(14, 8), { numero: 1 }),
        event('revision', at(14, 12), { numero: 1 }),
        event('revision', at(14, 10), { numero: 1 }),
        event('pr_abierto', at(15, 8), { numero: 2 }),
      ],
      window,
    );
    expect(value(metrics, 'primera_revision')).toEqual([2, 1]);
  });

  it('sin ejecuciones todo es «sin datos»', () => {
    expect(pipelineMetrics([], window).every((m) => m.valor === null)).toBe(true);
  });
});

describe('calidad', () => {
  it('toma el último análisis y la proporción de gates aprobados', () => {
    const quality = (day: number, gate: string, cobertura: number) =>
      event(
        'calidad',
        at(day),
        { gate, cobertura, bugs: 0, vulnerabilidades: 1, duplicacion: 0.5 },
        { source: 'sonar' },
      );
    const metrics = qualityMetrics([quality(12, 'ERROR', 40), quality(13, 'OK', 92)], window);
    expect(value(metrics, 'cobertura_nueva')).toEqual([92, 1]);
    expect(value(metrics, 'vulnerabilidades_nuevas')).toEqual([1, 1]);
    expect(value(metrics, 'gates_aprobados')).toEqual([0.5, 2]);
  });

  it('sin análisis no hay valores', () => {
    expect(qualityMetrics([], window).every((m) => m.valor === null)).toBe(true);
  });
});

describe('aporte individual (acceso restringido)', () => {
  const events = [
    event('pr_abierto', at(2), { actorId: 202 }),
    event('revision', at(3), { actorId: 101 }),
    event('commit', at(4), { actorId: 202, tipo: 'test' }),
    event('commit', at(5), { actorId: 202, tipo: 'docs' }),
    event('commit', at(6), { actorId: 202, tipo: 'feat' }),
    event('ejecucion', at(7), { job: 'x' }),
  ];

  it('cuenta cada actividad por separado, sin puntuación', () => {
    const rows = contributionByPerson(events, window);
    expect(rows).toEqual([
      { subjectId: 101, prs: 0, revisiones: 1, commits: 0, pruebas: 0, documentacion: 0 },
      { subjectId: 202, prs: 1, revisiones: 0, commits: 3, pruebas: 1, documentacion: 1 },
    ]);
    for (const row of rows) {
      expect(Object.keys(row)).not.toContain('total');
      expect(Object.keys(row)).not.toContain('puntuacion');
    }
  });

  it('ordena por identificador, no por cantidad (no es un ranking)', () => {
    expect(contributionByPerson(events, window).map((row) => row.subjectId)).toEqual([101, 202]);
  });
});
