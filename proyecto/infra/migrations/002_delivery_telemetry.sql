-- Spec #1, US5: telemetría de la ENTREGA en un esquema propio, separado del negocio (constitución V).
-- Migración EXPANSIVA. Los eventos se guardan ANTES de enviarlos: si Grafana o el colector caen,
-- nada se pierde. La clave única (fuente, id externo, intento, tipo) hace que el solapamiento de los
-- cursores y los reintentos no dupliquen.
CREATE SCHEMA IF NOT EXISTS telemetry;

CREATE TABLE telemetry.event (
  id bigserial PRIMARY KEY,
  source text NOT NULL CHECK (source IN ('github', 'actions', 'sonar', 'deploy')),
  external_id text NOT NULL,
  attempt integer NOT NULL CHECK (attempt > 0),
  type text NOT NULL,
  occurred_at timestamptz NOT NULL,
  deployment_id text,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  -- Cuándo puede intentarse de nuevo; mientras un exportador lo tiene reclamado queda en el futuro.
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_unico UNIQUE (source, external_id, attempt, type)
);

CREATE INDEX event_pendiente ON telemetry.event (next_attempt_at, occurred_at)
  WHERE delivered_at IS NULL;
CREATE INDEX event_antiguedad ON telemetry.event (occurred_at);

CREATE TABLE telemetry.cursor (
  source text PRIMARY KEY CHECK (source IN ('github', 'actions', 'sonar', 'deploy')),
  last_cursor text NOT NULL,
  watermark timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
