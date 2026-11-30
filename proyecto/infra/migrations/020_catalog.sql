-- Spec #3 — esquema `catalog` (módulo Catálogo). Migración EXPANSIVA (bloque 020–029):
-- solo crea objetos nuevos, así que la versión anterior de la aplicación sigue funcionando (N−1).
-- Sin PII: los autores se referencian únicamente por `cuenta_id` (UUID opaco de Identidad),
-- sin claves foráneas entre esquemas (Constitución V).
CREATE SCHEMA IF NOT EXISTS catalog;

CREATE TABLE catalog.menu (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL CHECK (char_length(trim(nombre)) BETWEEN 1 AND 120),
  descripcion text NOT NULL DEFAULT '' CHECK (char_length(descripcion) <= 500),
  estado text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'publicado', 'retirado')),
  version_actual_id uuid,
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  creado_por uuid NOT NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX menu_estado_idx ON catalog.menu (estado, actualizado_en DESC);

CREATE TABLE catalog.menu_horario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_id uuid NOT NULL REFERENCES catalog.menu (id) ON DELETE CASCADE,
  -- 1 = lunes .. 7 = domingo (ISO-8601), interpretado en la zona horaria local de la cafetería.
  dia_semana smallint NOT NULL CHECK (dia_semana BETWEEN 1 AND 7),
  hora_inicio time NOT NULL,
  hora_fin time NOT NULL,
  CONSTRAINT menu_horario_rango_valido CHECK (hora_inicio < hora_fin)
);
CREATE INDEX menu_horario_menu_idx ON catalog.menu_horario (menu_id, dia_semana, hora_inicio);

CREATE TABLE catalog.categoria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_id uuid NOT NULL REFERENCES catalog.menu (id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (char_length(trim(nombre)) BETWEEN 1 AND 80),
  orden integer NOT NULL DEFAULT 0 CHECK (orden >= 0),
  creada_en timestamptz NOT NULL DEFAULT now(),
  actualizada_en timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX categoria_menu_nombre_unico ON catalog.categoria (menu_id, lower(trim(nombre)));
CREATE INDEX categoria_menu_orden_idx ON catalog.categoria (menu_id, orden, creada_en);

-- Imágenes subidas por administradores (Opción B aprobada: bytea en PostgreSQL, máximo 2 MiB).
-- `contenido` solo se consulta desde AlmacenImagenes.leer(); nunca en consultas del menú.
CREATE TABLE catalog.imagen (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre_archivo text NOT NULL UNIQUE CHECK (nombre_archivo ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$'),
  tipo_mime text NOT NULL CHECK (tipo_mime IN ('image/jpeg', 'image/png', 'image/webp')),
  tamano_bytes integer NOT NULL CHECK (tamano_bytes BETWEEN 1 AND 2097152),
  sha256 text NOT NULL,
  contenido bytea NOT NULL CHECK (octet_length(contenido) BETWEEN 1 AND 2097152),
  subida_por uuid NOT NULL,
  creada_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE catalog.producto (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_id uuid NOT NULL REFERENCES catalog.menu (id) ON DELETE CASCADE,
  categoria_id uuid NOT NULL REFERENCES catalog.categoria (id) ON DELETE RESTRICT,
  nombre text NOT NULL CHECK (char_length(trim(nombre)) BETWEEN 1 AND 120),
  descripcion text NOT NULL DEFAULT '' CHECK (char_length(descripcion) <= 600),
  -- Montos siempre en enteros de centavos de USD, nunca coma flotante (Constitución VI).
  precio_centavos integer NOT NULL CHECK (precio_centavos >= 0),
  imagen_id uuid REFERENCES catalog.imagen (id) ON DELETE SET NULL,
  texto_alternativo text CHECK (texto_alternativo IS NULL OR char_length(texto_alternativo) <= 300),
  -- NULL = sin declarar (bloquea publicación); '{}' = declarado sin alérgenos; '{...}' = lista cerrada.
  alergenos text[],
  disponibilidad text NOT NULL DEFAULT 'disponible' CHECK (disponibilidad IN ('disponible', 'agotado')),
  existencias integer CHECK (existencias IS NULL OR existencias >= 0),
  orden integer NOT NULL DEFAULT 0 CHECK (orden >= 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT producto_sin_existencias_agotado CHECK (
    existencias IS NULL OR existencias > 0 OR disponibilidad = 'agotado'
  )
);
CREATE INDEX producto_menu_categoria_idx ON catalog.producto (menu_id, categoria_id, orden, creado_en);

-- Versiones inmutables de cada publicación de menú (FR-005, SC-004).
CREATE TABLE catalog.menu_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  menu_id uuid NOT NULL REFERENCES catalog.menu (id) ON DELETE RESTRICT,
  numero integer NOT NULL CHECK (numero >= 1),
  instantanea jsonb NOT NULL,
  resumen_cambios jsonb NOT NULL,
  publicada_por uuid NOT NULL,
  publicada_en timestamptz NOT NULL DEFAULT now(),
  restaurada_desde_version integer CHECK (restaurada_desde_version IS NULL OR restaurada_desde_version >= 1),
  CONSTRAINT menu_version_numero_unico UNIQUE (menu_id, numero)
);
CREATE INDEX menu_version_menu_idx ON catalog.menu_version (menu_id, numero DESC);

ALTER TABLE catalog.menu
  ADD CONSTRAINT menu_version_actual_fk
  FOREIGN KEY (version_actual_id) REFERENCES catalog.menu_version (id) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION catalog.menu_version_solo_insercion() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'catalog.menu_version es de solo inserción';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER menu_version_inmutable
  BEFORE UPDATE OR DELETE ON catalog.menu_version
  FOR EACH ROW EXECUTE FUNCTION catalog.menu_version_solo_insercion();

-- Auditoría inmutable de cambios de precios, contenidos y disponibilidad (FR-012).
CREATE TABLE catalog.auditoria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entidad text NOT NULL CHECK (entidad IN ('menu', 'categoria', 'producto', 'version', 'imagen')),
  entidad_id uuid NOT NULL,
  accion text NOT NULL CHECK (
    accion IN (
      'crear', 'editar', 'eliminar', 'publicar', 'retirar', 'restaurar',
      'cambiar_precio', 'cambiar_disponibilidad', 'cambiar_existencias', 'subir_imagen'
    )
  ),
  actor_id uuid NOT NULL,
  actor_rol text NOT NULL CHECK (actor_rol IN ('admin', 'personal', 'sistema')),
  antes jsonb,
  despues jsonb,
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_reciente_idx ON catalog.auditoria (creado_en DESC);
CREATE INDEX auditoria_entidad_idx ON catalog.auditoria (entidad, entidad_id, creado_en DESC);

CREATE OR REPLACE FUNCTION catalog.auditoria_solo_insercion() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'catalog.auditoria es de solo inserción';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER auditoria_inmutable
  BEFORE UPDATE OR DELETE ON catalog.auditoria
  FOR EACH ROW EXECUTE FUNCTION catalog.auditoria_solo_insercion();

-- Eventos de dominio escritos en la misma transacción (Constitución IV — outbox).
CREATE TABLE catalog.outbox_catalogo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL,
  carga jsonb NOT NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  publicado_en timestamptz
);
CREATE INDEX outbox_catalogo_pendientes ON catalog.outbox_catalogo (creado_en)
  WHERE publicado_en IS NULL;
