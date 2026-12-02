# Data Model: Pedidos

Esquema propio `orders` (migración `infra/migrations/050_orders.sql`, bloque 050–059). Dinero en
centavos enteros (`bigint`), fechas en `timestamptz` UTC. Ningún otro módulo lee estas tablas.

## Tipos de dominio

```ts
type EstadoPedido =
  | 'pendiente_pago' | 'pagado' | 'en_preparacion' | 'listo' | 'entregado' | 'cancelado';

type Actor =
  | { tipo: 'cliente'; cuentaId: string }
  | { tipo: 'personal'; cuentaId: string }   // personal o admin
  | { tipo: 'sistema'; motivo: 'pago' | 'caducidad' | 'pago_tardio' };

interface LineaPedido {           // copia inmutable (FR-001, SC-005)
  productoId: string;
  nombre: string;                 // descripción del momento de la compra
  cantidad: number;               // entero ≥ 1
  precioUnitarioCentavos: number; // precio de lista del momento
  descuentoCentavos: number;      // total de descuento de la línea
  totalCentavos: number;          // cantidad·precio − descuento
  menuVersion: number;
  promociones: { id: string; nombre: string; descuentoCentavos: number }[];
}

interface Pedido {
  id: string; numero: string; codigoRetiro: string; cuentaId: string | null;
  estado: EstadoPedido; version: number;
  subtotalCentavos: number; descuentoCentavos: number; totalCentavos: number;
  moneda: 'USD'; cupon: string | null;
  formaPago: string | null; pagoId: string | null;
  creadoEn: Date; actualizadoEn: Date; lineas: LineaPedido[];
}
```

Invariantes: `subtotal − descuento = total`; suma de líneas = subtotal y descuento; `total ≥ 0`;
líneas y totales no cambian tras crearse.

## Tablas

### `orders.orders`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | |
| `numero` | text UNIQUE NOT NULL | `P-` + secuencia `orders.numero_pedido` |
| `codigo_retiro` | text NOT NULL | 6 caracteres |
| `cuenta_id` | uuid NULL | NULL tras anonimizar |
| `estado` | text NOT NULL | CHECK en los 6 estados |
| `version` | int NOT NULL DEFAULT 1 | concurrencia optimista |
| `subtotal_centavos`, `descuento_centavos`, `total_centavos` | bigint NOT NULL | CHECK ≥ 0 y coherencia |
| `moneda` | text NOT NULL DEFAULT 'USD' | |
| `cupon` | text NULL | normalizado |
| `forma_pago`, `pago_id` | text NULL | al confirmarse el pago |
| `anonimizar_al_terminar` | boolean NOT NULL DEFAULT false | cuenta eliminada con pedido en curso |
| `creado_en`, `actualizado_en`, `anonimizado_en` | timestamptz | |

Índices: `(cuenta_id, creado_en DESC)` historial; parcial `(creado_en) WHERE estado =
'pendiente_pago'` caducidad; parcial `(creado_en) WHERE estado IN ('pagado','en_preparacion','listo')`
cola del personal.

### `orders.order_lines`

`pedido_id` FK, `posicion` smallint, columnas de `LineaPedido`, `promociones` jsonb.
PK `(pedido_id, posicion)`. Sin `UPDATE` desde la aplicación.

### `orders.status_changes` (inmutable)

`id` bigserial, `pedido_id`, `desde` (NULL en la creación), `hacia`, `autor_tipo`
(`cliente|personal|sistema`), `autor_id` NULL, `motivo` NULL, `ocurrido_en`.

### `orders.idempotency_keys`

PK `(cuenta_id, clave)`; `pedido_id` uuid, `huella` text, `estado`
(`en_curso|completada|fallida`), `respuesta` jsonb (error reproducible), `creado_en`. Se purgan
tras 24 h.

### `orders.eventos_procesados`

`event_id` uuid PK, `event_name`, `procesado_en`. Deduplica consumidores (R4).

### `orders.outbox`

`id` uuid PK, `event_name`, `aggregate_type`, `aggregate_id`, `payload` jsonb, `status`
(`pending|processed|failed`), `retry_count`, `created_at`, `processed_at`. Igual que
`payments.outbox`.

## Transiciones

Ver `research.md` R3. Toda transición: `UPDATE … WHERE id AND version AND estado` + fila en
`status_changes` + fila en `outbox`, en una transacción.
