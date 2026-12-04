# Integración Spec #8 (Reportes) ← Spec #6 (Pedidos) — T032

## Principio de aislamiento de módulos

El módulo `reportes` **nunca** consulta tablas del esquema `orders` ni importa archivos internos de `apps/api/src/modules/pedidos/`. Toda la alimentación de `reports.order_projection` y `reports.order_item_projection` se realiza exclusivamente mediante eventos de dominio públicos publicados por Spec #6 en `orders.outbox` (documentados en `specs/006-pedidos/contracts/eventos.md`).

## Servicio consumidor

`OrderProjectionService.handleOrderEvent(envelope)` en `proyecto/apps/api/src/modules/reportes/services/order-projection.service.ts` recibe el sobre estándar `{ eventId, eventName, aggregateType, aggregateId, timestamp, version, payload }`:

| Evento de Pedidos | Efecto en esquema `reports` |
| --- | --- |
| `pedido.creado` | Upsert en `reports.order_projection` con estado `confirmed` y totales iniciales en centavos. |
| `pedido.pagado` | Actualiza `order_status = 'paid'` (y `payment_method` si viene en el evento). |
| `pedido.en_preparacion` / `pedido.listo` | Actualiza `order_status = 'in_progress'` (reflejado en `/api/admin/overview`). |
| `pedido.entregado` | Upsert en `reports.order_projection` con `order_status = 'delivered'`, `delivered_at`, totales/descuentos/promoción y reemplazo idempotente de ítems en `reports.order_item_projection`. |
| `pedido.cancelado` | Actualiza `order_status = 'cancelled'` para excluir el pedido de ventas y conteo activo. |

## Idempotencia y dependencias pendientes con Spec #6

- **Deduplicación**: `OrderProjectionService` deduplica por `eventId` y utiliza `ON CONFLICT (id) DO UPDATE` + `replaceOrderItemProjections(orderId, items)` para tolerar entregas *at-least-once* desde RabbitMQ/outbox sin duplicar métricas ni ítems.
- **Campos aditivos opcionales en el payload de `pedido.entregado`**: cuando el publicador de Spec #6 y el consumidor de RabbitMQ en `apps/worker` queden conectados de extremo a extremo, incluir `paymentMethod`, `promotionId`, `holidayName` y `items[].productName` en el sobre de `pedido.entregado` enriquece automáticamente los reportes por forma de pago, promociones por festividad y nombre legible del producto (mientras tanto se aplican valores seguros por defecto: `card` y `productId`).
