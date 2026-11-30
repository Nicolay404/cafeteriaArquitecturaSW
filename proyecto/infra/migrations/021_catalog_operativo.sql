-- Spec #3 — migración EXPANSIVA 021 (bloque 020–029):
-- 1) `catalog.producto_operativo` separa el estado operativo publicado (disponibilidad y
--    existencias) del borrador editable (`catalog.producto`). Así eliminar o agregar productos en
--    un borrador no altera la disponibilidad publicada ni expone borradores al personal.
-- 2) `catalog.descuento_venta` garantiza idempotencia de `DescuentoExistencias.descontarPorVenta`
--    por `pedido_id` (Constitución IV).

CREATE TABLE catalog.producto_operativo (
  producto_id uuid PRIMARY KEY,
  menu_id uuid NOT NULL REFERENCES catalog.menu (id) ON DELETE RESTRICT,
  menu_nombre text NOT NULL,
  categoria_nombre text NOT NULL,
  nombre text NOT NULL,
  disponibilidad text NOT NULL DEFAULT 'disponible' CHECK (disponibilidad IN ('disponible', 'agotado')),
  existencias integer CHECK (existencias IS NULL OR existencias >= 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT producto_operativo_sin_existencias_agotado CHECK (
    existencias IS NULL OR existencias > 0 OR disponibilidad = 'agotado'
  )
);
CREATE INDEX producto_operativo_menu_idx ON catalog.producto_operativo (menu_id);

CREATE TABLE catalog.descuento_venta (
  pedido_id uuid PRIMARY KEY,
  resultado jsonb NOT NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);
