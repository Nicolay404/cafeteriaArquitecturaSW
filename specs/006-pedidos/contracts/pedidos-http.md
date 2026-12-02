# Contrato HTTP: Pedidos

Todas las rutas van detrás del flag `pedidos-habilitado` (404 si está apagado). Las que cambian
estado exigen `x-csrf-token`. Errores con el formato de Identidad: `{ error, mensaje, campos? }`.

## Cliente (`@Access({ roles: ['cliente'] })`)

### `POST /api/pedidos`

Cabecera obligatoria `Idempotency-Key: <uuid v4>`. Cuerpo vacío: el pedido se arma con el carrito
del cliente en el servidor (el navegador nunca envía precios).

| Respuesta | Cuándo |
|---|---|
| `201 PedidoDetalle` | creado |
| `200 PedidoDetalle` | reintento de una confirmación ya completada |
| `400 datos_invalidos` | falta o es inválida la clave |
| `409 clave_reutilizada` | misma clave con otro carrito |
| `409 en_curso` | otra petición con la misma clave aún trabaja (`Retry-After: 1`) |
| `422 carrito_vacio` | sin líneas |
| `422 sin_existencias` | `{ productos: [{ productoId, nombre, disponibles }] }`; el carrito se conserva |
| `422 cupon_no_valido` | `{ estadoCupon }` |
| `503 saturado` | `{ tiempoEsperaSegundos }` + `Retry-After` |

### `GET /api/pedidos/:id` → `PedidoDetalle`

404 si no existe o es de otra cuenta (no se distingue).

### `GET /api/pedidos?cursor=&limite=` → `{ pedidos: PedidoResumen[], siguiente: string | null }`

### `POST /api/pedidos/:id/cancelar`

Cuerpo `{ versionEsperada: number }`. `200 PedidoDetalle`; `409 no_cancelable`
`{ estado, contacto }` si ya está en preparación (US4.2); `409 conflicto` con el pedido actual.

### `GET /api/pedidos/:id/eventos` (SSE)

`event: estado` con `{ id, estado, version, ocurridoEn }`; `: latido` cada 25 s.

## Personal (`@Access({ roles: ['personal', 'admin'] })`)

### `GET /api/personal/pedidos?estado=` → `{ pedidos: PedidoCola[] }`

Por defecto `pagado`, `en_preparacion`, `listo`, en orden de pago (FR-008).

### `POST /api/personal/pedidos/:id/estado`

Cuerpo `{ hacia: 'en_preparacion' | 'listo' | 'cancelado', versionEsperada, motivo? }`.
`motivo` obligatorio (3–200) al cancelar. `200 PedidoCola`; `409 transicion_no_permitida`;
`409 conflicto` con el pedido actual (US3.4).

### `POST /api/personal/pedidos/:id/entregar`

Cuerpo `{ codigoRetiro, versionEsperada }`. `200`; `422 codigo_incorrecto`
`{ intentosRestantes }`; `429` tras 5 fallos en 15 min.

### `GET /api/personal/pedidos/eventos` (SSE)

`event: pedido` con `PedidoCola` en cada alta o cambio de la cola.

## Tipos

```ts
interface PedidoDetalle {
  id: string; numero: string; codigoRetiro: string; estado: EstadoPedido; estadoTexto: string;
  version: number; lineas: LineaPedido[];
  subtotalCentavos: number; descuentoCentavos: number; totalCentavos: number;
  cupon: string | null; creadoEn: string; cancelable: boolean;
  historial: { hacia: EstadoPedido; ocurridoEn: string; motivo: string | null }[];
}
interface PedidoResumen { id: string; numero: string; estado: EstadoPedido; totalCentavos: number; creadoEn: string }
interface PedidoCola {
  id: string; numero: string; estado: EstadoPedido; version: number; pagadoEn: string;
  lineas: { nombre: string; cantidad: number }[];
}
```

El código de retiro **no** aparece en `PedidoCola`: el personal lo pide al cliente.
