-- Spec #4 Carrito (bloque 030–039, ver infra/migrations/README.md). Solo esquema propio, solo
-- aditiva (expand). Sin PII: cuenta_id es el identificador público de la cuenta en Identidad y el
-- documento solo guarda ids de producto, cantidades y lo último que vio el cliente.
-- Postgres es la fuente de verdad; Redis es la copia de lectura rápida (research R2).
CREATE SCHEMA IF NOT EXISTS cart;

CREATE TABLE cart.carts (
  cuenta_id text PRIMARY KEY CHECK (char_length(cuenta_id) BETWEEN 1 AND 100),
  -- líneas, cupón y última eliminación (data-model.md)
  documento jsonb NOT NULL,
  -- bloqueo optimista (research R3)
  version integer NOT NULL CHECK (version >= 1),
  ultima_actividad timestamptz NOT NULL
);

-- Purga diaria de carritos sin actividad (research R6).
CREATE INDEX carts_por_actividad ON cart.carts (ultima_actividad);
