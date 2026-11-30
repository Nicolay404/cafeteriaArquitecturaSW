import { z } from 'zod';

// Spec #1, US5 (data-model.md): telemetría de la ENTREGA, no del negocio. GitHub, Actions y Sonar son
// las fuentes de verdad; aquí solo se guarda lo mínimo para correlacionar y recuperar. Los
// identificadores de autor y revisor son datos personales del equipo (inventario del plan): nada de
// correos, nombres, títulos ni texto de comentarios.

export const ALLOWED_REPOSITORIES = ['Nicolay404/cafeteriaArquitecturaSW'] as const;

/** Fecha en UTC (terminada en Z); no se aceptan desfases locales. */
export const utcDate = z.iso.datetime({ error: 'La fecha debe ser UTC (terminada en Z)' });
export const durationMs = z.number().int().nonnegative();
export const fullSha = z.string().regex(/^[0-9a-f]{40}$/, { error: 'Se espera un SHA completo' });
const providerId = z.number().int().positive();

export const propuestaCambio = z
  .object({
    repo: z.enum(ALLOWED_REPOSITORIES, { error: 'Repositorio no permitido' }),
    number: z.number().int().positive(),
    baseSha: fullSha,
    headSha: fullSha,
    authorId: providerId,
    reviewerIds: z.array(providerId),
    state: z.enum(['open', 'closed', 'merged']),
    previewUrl: z.url({ protocol: /^https$/ }).optional(),
  })
  .strict();

export const commitEntrega = z
  .object({
    sha: fullSha,
    type: z.string().regex(/^[a-z]+$/),
    scope: z.string().regex(/^[a-z-]+$/),
    parentSha: fullSha.nullable(),
    date: utcDate,
    authorId: providerId,
  })
  .strict();

export const RUN_RESULTS = ['success', 'failure', 'cancelled', 'skipped', 'in_progress'] as const;

export const ejecucion = z
  .object({
    providerRunId: providerId,
    attempt: z.number().int().positive(),
    sha: fullSha,
    job: z.string().min(1).max(120),
    startedAt: utcDate,
    finishedAt: utcDate.optional(),
    result: z.enum(RUN_RESULTS),
    cause: z.string().max(200).optional(),
  })
  .strict()
  .refine((run) => !run.finishedAt || run.finishedAt >= run.startedAt, {
    error: 'El fin no puede ser anterior al inicio',
    path: ['finishedAt'],
  });

export const SOURCES = ['github', 'actions', 'sonar', 'deploy'] as const;
export type Source = (typeof SOURCES)[number];

export const EVENT_TYPES = [
  'pr_abierto',
  'pr_fusionado',
  'revision',
  'commit',
  'ejecucion',
  'calidad',
  'despliegue',
  'rollback',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

// Claves que delatarían datos personales o texto libre: no entran en un payload.
const FORBIDDEN_PAYLOAD_KEY =
  /e?mail|correo|name|nombre|login|body|comment|message|title|token|secret/i;

export const payloadMinimo = z
  .record(z.string().max(40), z.union([z.string().max(120), z.number(), z.boolean(), z.null()]))
  .refine((payload) => Object.keys(payload).every((key) => !FORBIDDEN_PAYLOAD_KEY.test(key)), {
    error: 'El payload no admite datos personales, texto libre ni secretos',
  })
  .refine((payload) => Object.keys(payload).length <= 20, { error: 'Payload demasiado grande' })
  .refine(
    (payload) => Object.values(payload).every((v) => typeof v !== 'string' || !v.includes('@')),
    { error: 'El payload no admite direcciones de correo' },
  );

export const eventoEntrega = z
  .object({
    source: z.enum(SOURCES),
    externalId: z.string().min(1).max(160),
    attempt: z.number().int().positive(),
    tipo: z.enum(EVENT_TYPES),
    occurredAt: utcDate,
    deploymentId: z.string().max(80).optional(),
    payload: payloadMinimo,
  })
  .strict();
export type EventoEntrega = z.infer<typeof eventoEntrega>;

/** Clave única de un evento: repetirlo (solapamiento de cursores) no lo duplica. */
export const eventKey = (
  event: Pick<EventoEntrega, 'source' | 'externalId' | 'attempt' | 'tipo'>,
) => `${event.source}:${event.externalId}:${event.attempt}:${event.tipo}`;

export const cursorFuente = z
  .object({
    source: z.enum(SOURCES),
    lastCursor: z.string().max(200),
    watermark: utcDate,
    updatedAt: utcDate,
  })
  .strict();
export type CursorFuente = z.infer<typeof cursorFuente>;

export const ENTORNOS_METRICA = ['ci', 'staging', 'production'] as const;

export const metricaEquipo = z
  .object({
    nombre: z.string().min(1).max(80),
    ventana: z.object({ desde: utcDate, hasta: utcDate }).refine((w) => w.hasta > w.desde, {
      error: 'La ventana debe terminar después de empezar',
    }),
    /** `null` significa «sin datos»: no se inventa un cero cuando faltan muestras. */
    valor: z.number().nullable(),
    muestras: z.number().int().nonnegative(),
    unidad: z.string().min(1).max(20),
    entorno: z.enum(ENTORNOS_METRICA),
    fuente: z.enum(SOURCES),
    equipo: z.string().min(1).max(40),
    visibilidad: z.enum(['equipo', 'individual']),
    /** Identificador de la persona: solo en métricas individuales, de acceso restringido. */
    subjectId: providerId.optional(),
  })
  .strict()
  .refine((m) => (m.muestras === 0) === (m.valor === null), {
    error: 'Sin muestras el valor es nulo, y con muestras no puede serlo',
    path: ['valor'],
  })
  .refine((m) => (m.visibilidad === 'individual') === (m.subjectId !== undefined), {
    error: 'subjectId solo (y siempre) en métricas individuales',
    path: ['subjectId'],
  });
export type MetricaEquipo = z.infer<typeof metricaEquipo>;
