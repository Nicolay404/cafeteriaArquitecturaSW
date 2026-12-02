# Eventos de Pedidos

Sobre igual al de Pagos (`specs/007-formas-pago/contracts/events.md`):
`{ eventId, eventName, aggregateType: 'pedido', aggregateId, timestamp, version: 1, payload }`.
Se escriben en `orders.outbox` en la misma transacción que el cambio. Entrega al menos una vez:
los consumidores deduplican por `eventId`.

## Emitidos

| Evento | Cuándo | `payload` | Consumidor |
|---|---|---|---|
| `pedido.creado` | al confirmar | `{ orderId, numero, customerId, totalCents, currency, items:[{productId, quantity}], createdAt }` | Pagos (opcional), Reportes |
| `pedido.pagado` | `pagado` | `{ orderId, paymentId, paidAt }` | Cola del personal (SSE) |
| `pedido.en_preparacion` | | `{ orderId, changedAt, actorId }` | — |
| `pedido.listo` | | `{ orderId, numero, customerId, readyAt }` | Notificaciones (correo) |
| `pedido.entregado` | | `{ orderId, customerId, totalCents, discountCents, items:[{productId, quantity, unitPriceCents, discountCents}], deliveredAt }` | Reportes |
| `pedido.cancelado` | | `{ orderId, reason, cancelledAt, wasPaid, items:[{productId, quantity}] }` | Pagos (reembolso, contrato vigente `{orderId, reason, cancelledAt}`), Catálogo (devolver existencias, COORD), Promociones (liberar usos) |
| `pedido.pago_inconsistente` | importe distinto | `{ orderId, paymentId, expectedCents, receivedCents }` | Pagos (reembolso, COORD) |

Los campos adicionales respecto al contrato de Pagos son aditivos.

## Consumidos

| Evento | De | Efecto |
|---|---|---|
| `pago.confirmado` | Pagos | `registrarPago` (R4) |
| `pago.rechazado` | Pagos | ninguno: el pedido sigue `pendiente_pago` hasta caducar o reintentar |
| `cliente.eliminado` | Clientes | anonimizar (R9) |
