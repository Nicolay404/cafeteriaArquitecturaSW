-- Esquema orders y tablas del módulo Pedidos (Spec #6, bloque reservado 050–059).
-- Principio III (LOPDP): sin PII en claro; solo cuenta_id (nullable tras anonimizar).
-- Principio IV: idempotencia persistente, concurrencia optimista y outbox transaccional.
-- Principio V: sin claves foráneas hacia otros esquemas.
-- Principio VI: montos en centavos enteros (bigint) y copia inmutable de líneas.

CREATE SCHEMA IF NOT EXISTS orders;

CREATE SEQUENCE IF NOT EXISTS orders.numero_pedido START 1;

CREATE TABLE IF NOT EXISTS orders.orders (
  id uuid PRIMARY KEY,
  numero text NOT NULL UNIQUE,
  codigo_retiro text NOT NULL,
  cuenta_id uuid NULL,
  estado text NOT NULL CHECK (
    estado IN (
      'pendiente_pago',
      'pagado',
      'en_preparacion',
      'listo',
      'entregado',
      'cancelado'
    )
  ),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  subtotal_centavos bigint NOT NULL CHECK (subtotal_centavos >= 0),
  descuento_centavos bigint NOT NULL CHECK (descuento_centavos >= 0),
  total_centavos bigint NOT NULL CHECK (
    total_centavos >= 0 AND subtotal_centavos - descuento_centavos = total_centavos
  ),
  moneda text NOT NULL DEFAULT 'USD' CHECK (moneda = 'USD'),
  cupon text NULL,
  forma_pago text NULL,
  pago_id text NULL,
  motivo_cancelacion text NULL,
  anonimizar_al_terminar boolean NOT NULL DEFAULT false,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  pagado_en timestamptz NULL,
  anonimizado_en timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_cuenta_creado
  ON orders.orders (cuenta_id, creado_en DESC)
  WHERE cuenta_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_pendiente_caducidad
  ON orders.orders (creado_en)
  WHERE estado = 'pendiente_pago';

CREATE INDEX IF NOT EXISTS idx_orders_cola_personal
  ON orders.orders (COALESCE(pagado_en, creado_en) ASC)
  WHERE estado IN ('pagado', 'en_preparacion', 'listo');

CREATE TABLE IF NOT EXISTS orders.order_lines (
  pedido_id uuid NOT NULL REFERENCES orders.orders (id) ON DELETE CASCADE,
  posicion smallint NOT NULL CHECK (posicion >= 0),
  producto_id uuid NOT NULL,
  nombre text NOT NULL,
  descripcion text NOT NULL DEFAULT '',
  cantidad integer NOT NULL CHECK (cantidad >= 1),
  precio_unitario_centavos bigint NOT NULL CHECK (precio_unitario_centavos >= 0),
  descuento_centavos bigint NOT NULL CHECK (descuento_centavos >= 0),
  total_centavos bigint NOT NULL CHECK (
    total_centavos >= 0
    AND precio_unitario_centavos * cantidad - descuento_centavos = total_centavos
  ),
  menu_version integer NOT NULL CHECK (menu_version >= 1),
  promociones jsonb NOT NULL DEFAULT '[]'::jsonb,
  PRIMARY KEY (pedido_id, posicion)
);

CREATE TABLE IF NOT EXISTS orders.status_changes (
  id bigserial PRIMARY KEY,
  pedido_id uuid NOT NULL REFERENCES orders.orders (id) ON DELETE CASCADE,
  desde text NULL CHECK (
    desde IS NULL OR desde IN (
      'pendiente_pago',
      'pagado',
      'en_preparacion',
      'listo',
      'entregado',
      'cancelado'
    )
  ),
  hacia text NOT NULL CHECK (
    hacia IN (
      'pendiente_pago',
      'pagado',
      'en_preparacion',
      'listo',
      'entregado',
      'cancelado'
    )
  ),
  autor_tipo text NOT NULL CHECK (autor_tipo IN ('cliente', 'personal', 'sistema')),
  autor_id text NULL,
  motivo text NULL,
  ocurrido_en timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orders_status_changes_pedido
  ON orders.status_changes (pedido_id, ocurrido_en ASC, id ASC);

CREATE TABLE IF NOT EXISTS orders.idempotency_keys (
  cuenta_id uuid NOT NULL,
  clave text NOT NULL,
  pedido_id uuid NOT NULL,
  huella text NOT NULL,
  estado text NOT NULL CHECK (estado IN ('en_curso', 'completada', 'fallida')),
  respuesta jsonb NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cuenta_id, clave)
);

CREATE INDEX IF NOT EXISTS idx_orders_idempotency_creado
  ON orders.idempotency_keys (creado_en);

CREATE TABLE IF NOT EXISTS orders.eventos_procesados (
  event_id uuid PRIMARY KEY,
  event_name text NOT NULL,
  procesado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders.outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_name text NOT NULL,
  aggregate_type text NOT NULL DEFAULT 'pedido',
  aggregate_id uuid NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'failed')),
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_outbox_pending
  ON orders.outbox (status, created_at);
