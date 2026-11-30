-- Spec #3 (corrección #7): conserva el estado operativo (disponibilidad, existencias y revisión)
-- de productos retirados en versiones intermedias para que restaurar una versión previa nunca
-- reactive como «disponible» un producto que estaba agotado. Migración estrictamente expansiva.

ALTER TABLE catalog.producto_operativo
  ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT true;
