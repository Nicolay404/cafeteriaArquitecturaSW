CREATE SCHEMA IF NOT EXISTS identity;

-- Spec #2, US3 — dos eventos de seguridad nuevos (FR-016). Expansiva: la lista admitida solo crece,
-- así que la versión anterior sigue insertando los suyos.
ALTER TABLE identity.evento_seguridad DROP CONSTRAINT evento_seguridad_tipo_check;
ALTER TABLE identity.evento_seguridad ADD CONSTRAINT evento_seguridad_tipo_check CHECK (
  tipo IN (
    'registro', 'acceso_ok', 'acceso_fallido', 'bloqueo', 'recuperacion',
    'restablecimiento', 'cambio_rol', 'mfa_activado', 'mfa_restablecido',
    'acceso_denegado', 'cuenta_desactivada', 'cuenta_reactivada', 'cuenta_eliminada',
    'cambio_correo', 'cambio_contrasena'
  )
);
