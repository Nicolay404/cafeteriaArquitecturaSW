import { describe, expect, it } from 'vitest';
import {
  commitEntrega,
  cursorFuente,
  durationMs,
  ejecucion,
  eventKey,
  eventoEntrega,
  metricaEquipo,
  propuestaCambio,
  utcDate,
} from '../../packages/contracts/src/telemetry.js';

// T068 — contratos de telemetría de la entrega, con datos sintéticos (sin PII real).
const sha = (fill: string) => fill.repeat(40);
const when = '2026-11-28T12:00:00Z';

describe('fechas y duraciones', () => {
  it('solo acepta fechas UTC', () => {
    expect(utcDate.safeParse(when).success).toBe(true);
    for (const bad of ['2026-11-28T12:00:00-05:00', '2026-11-28 12:00', '2026-11-28', 'ayer'])
      expect(utcDate.safeParse(bad).success).toBe(false);
  });

  it('las duraciones son enteras y no negativas', () => {
    expect(durationMs.safeParse(0).success).toBe(true);
    for (const bad of [-1, 1.5, Number.NaN]) expect(durationMs.safeParse(bad).success).toBe(false);
  });
});

describe('propuesta de cambio, commit y ejecución', () => {
  const proposal = {
    repo: 'Nicolay404/cafeteriaArquitecturaSW',
    number: 18,
    baseSha: sha('a'),
    headSha: sha('b'),
    authorId: 101,
    reviewerIds: [102],
    state: 'merged',
  };

  it('acepta una propuesta válida, con o sin preview HTTPS', () => {
    expect(propuestaCambio.safeParse(proposal).success).toBe(true);
    expect(
      propuestaCambio.safeParse({ ...proposal, previewUrl: 'https://preview.ejemplo.test/18' })
        .success,
    ).toBe(true);
  });

  it.each([
    ['repositorio no permitido', { repo: 'otra/cosa' }],
    ['número no positivo', { number: 0 }],
    ['SHA corto', { headSha: 'abc123' }],
    ['preview sin HTTPS', { previewUrl: 'http://inseguro.test' }],
    ['campo extra (p. ej. título)', { title: 'x' }],
  ])('rechaza %s', (_, change) => {
    expect(propuestaCambio.safeParse({ ...proposal, ...change }).success).toBe(false);
  });

  it('el commit exige SHA completo y no admite autor por nombre', () => {
    const commit = {
      sha: sha('c'),
      type: 'feat',
      scope: 'plataforma',
      parentSha: null,
      date: when,
      authorId: 101,
    };
    expect(commitEntrega.safeParse(commit).success).toBe(true);
    expect(commitEntrega.safeParse({ ...commit, authorName: 'Ana' }).success).toBe(false);
    expect(commitEntrega.safeParse({ ...commit, authorId: 'ana' }).success).toBe(false);
  });

  it('el intento de una ejecución es positivo y no termina antes de empezar', () => {
    const run = {
      providerRunId: 5,
      attempt: 1,
      sha: sha('d'),
      job: 'Lint, tipos, pruebas y build',
      startedAt: when,
      result: 'failure',
    };
    expect(ejecucion.safeParse(run).success).toBe(true);
    expect(ejecucion.safeParse({ ...run, attempt: 0 }).success).toBe(false);
    expect(ejecucion.safeParse({ ...run, finishedAt: '2026-11-28T11:00:00Z' }).success).toBe(false);
  });
});

describe('evento de entrega', () => {
  const event = {
    source: 'actions',
    externalId: 'run-5',
    attempt: 1,
    tipo: 'ejecucion',
    occurredAt: when,
    payload: { job: 'build', result: 'success', durationMs: 1200 },
  };

  it('tiene una clave única por fuente, identificador, intento y tipo', () => {
    const parsed = eventoEntrega.parse(event);
    expect(eventKey(parsed)).toBe('actions:run-5:1:ejecucion');
    expect(eventKey({ ...parsed, attempt: 2 })).not.toBe(eventKey(parsed));
  });

  it.each([
    ['un correo como clave', { email: 'x' }],
    ['el nombre', { authorName: 'x' }],
    ['el texto de un comentario', { comment: 'x' }],
    ['el login', { login: 'x' }],
    ['un token', { token: 'x' }],
    ['una dirección de correo como valor', { actor: 'ana@ejemplo.com' }],
    ['un objeto anidado', { extra: { a: 1 } }],
    ['un texto demasiado largo', { causa: 'x'.repeat(121) }],
  ])('el payload rechaza %s', (_, payload) => {
    expect(eventoEntrega.safeParse({ ...event, payload }).success).toBe(false);
  });

  it('limita el número de claves', () => {
    const payload = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, i]));
    expect(eventoEntrega.safeParse({ ...event, payload }).success).toBe(false);
  });
});

describe('cursor y métrica', () => {
  it('el cursor guarda fuente, posición y marca de agua en UTC', () => {
    const cursor = { source: 'github', lastCursor: 'p2', watermark: when, updatedAt: when };
    expect(cursorFuente.safeParse(cursor).success).toBe(true);
    expect(cursorFuente.safeParse({ ...cursor, watermark: 'hoy' }).success).toBe(false);
  });

  const metric = {
    nombre: 'frecuencia_de_despliegue',
    ventana: { desde: '2026-11-01T00:00:00Z', hasta: when },
    valor: 3,
    muestras: 3,
    unidad: 'despliegues',
    entorno: 'staging',
    fuente: 'deploy',
    equipo: 'cafeteria',
    visibilidad: 'equipo',
  };

  it('sin muestras el valor es nulo: no se inventa un cero', () => {
    expect(metricaEquipo.safeParse(metric).success).toBe(true);
    expect(metricaEquipo.safeParse({ ...metric, muestras: 0, valor: null }).success).toBe(true);
    expect(metricaEquipo.safeParse({ ...metric, muestras: 0, valor: 0 }).success).toBe(false);
    expect(metricaEquipo.safeParse({ ...metric, valor: null }).success).toBe(false);
  });

  it('subjectId solo existe en métricas individuales', () => {
    expect(metricaEquipo.safeParse({ ...metric, subjectId: 101 }).success).toBe(false);
    expect(metricaEquipo.safeParse({ ...metric, visibilidad: 'individual' }).success).toBe(false);
    expect(
      metricaEquipo.safeParse({ ...metric, visibilidad: 'individual', subjectId: 101 }).success,
    ).toBe(true);
  });

  it('la ventana debe avanzar en el tiempo', () => {
    expect(
      metricaEquipo.safeParse({ ...metric, ventana: { desde: when, hasta: when } }).success,
    ).toBe(false);
  });
});
