# Research: Pedidos

Decisiones de diseño del spec 006. Cada una indica qué se decidió, por qué y qué se descartó.

## R1 — Confirmación idempotente como saga con `Idempotency-Key`

**Decisión**: el navegador genera una `Idempotency-Key` (UUID v4) al abrir la pantalla de
confirmación y la reenvía en cada reintento. El servidor guarda en `orders.idempotency_keys`
`(cuenta_id, clave) → pedido_id, huella, estado` **antes** del primer efecto externo. Los pasos son:

1. Reservar la clave (`INSERT … ON CONFLICT DO NOTHING`). Si ya existe con la misma huella, se
   retoma desde donde quedó o se devuelve el pedido ya creado; con otra huella → `409`.
2. Leer el carrito (`CarritoApi.paraConfirmar`) y cotizar (Promociones) con precios de Catálogo.
3. Registrar usos de cupón (`usos.registrar(pedidoId, …)`, idempotente por pedido).
4. Descontar existencias (`DescuentoExistencias.descontarPorVenta(items, pedidoId)`, idempotente).
5. En **una transacción**: insertar el pedido, sus líneas, el primer cambio de estado y el evento
   `pedido.creado` en el outbox; marcar la clave como `completada`.
6. Vaciar el carrito (`CarritoApi.vaciarTrasPedido(cuentaId, pedidoId)`), idempotente; si falla,
   no se deshace el pedido: se reintenta en la siguiente lectura.

Si un paso 3–4 falla por regla de negocio (cupón agotado, producto agotado), se compensan los pasos
ya hechos (`usos.liberar`, devolución de existencias) y la clave queda `fallida` con el motivo, de
modo que un reintento devuelve la misma respuesta. Si el proceso se cae a mitad, el reintento con
la misma clave rehace los pasos, que son idempotentes por `pedidoId`.

**Huella**: hash SHA-256 de la revisión del carrito + cupón; detecta que la misma clave se use para
otro contenido.

**Descartado**: transacción distribuida (no hay XA entre módulos y rompe los límites de dominio);
idempotencia solo por bloqueo en Redis (se pierde ante reinicio).

## R2 — Número de pedido y código de retiro

**Decisión**: `id` UUID v4 (clave técnica y `orderId` de Pagos). `numero` legible: secuencia
Postgres `orders.numero_pedido` formateada como `P-000123` (único, sin huecos relevantes para el
negocio). `codigo_retiro`: 6 caracteres de un alfabeto sin ambigüedades (`ACDEFHJKMNPRTUVWXY3479`),
generado con `crypto.randomInt`. Se guarda **en claro** porque el cliente debe poder volver a
verlo; solo lo leen el titular y el personal, y deja de servir al entregar. Verificación con límite de 5 intentos fallidos por pedido cada
15 min (Redis), comparación en tiempo constante.

## R3 — Máquina de estados

**Decisión** (FR-004, se sigue spec.md):

| Desde | Hacia | Quién |
|---|---|---|
| `pendiente_pago` | `pagado` | sistema (evento `pago.confirmado`) |
| `pendiente_pago` | `cancelado` | cliente, personal con motivo, sistema (caducidad) |
| `pagado` | `en_preparacion` | personal |
| `pagado` | `cancelado` | cliente, personal con motivo → reembolso |
| `en_preparacion` | `listo` | personal |
| `en_preparacion` | `cancelado` | solo personal, motivo obligatorio → reembolso |
| `listo` | `entregado` | personal, tras verificar el código de retiro |

`entregado` y `cancelado` son finales. La propuesta del equipo de llamar a los estados
*recibido / en preparación / listo / entregado* se resuelve en la **presentación**: el texto
visible de `pagado` es "Recibido" si el equipo lo aprueba; el contrato no cambia.

**Concurrencia** (FR-009, US3.4): `UPDATE orders.orders SET estado=$nuevo, version=version+1
WHERE id=$1 AND version=$esperada AND estado=$anterior`. Si no afecta filas → `409` con el
estado actual. Cada transición inserta en `status_changes` y en el outbox en la misma transacción.

## R4 — Pago confirmado y pago tardío

**Decisión**: un consumidor del worker escucha `pago.confirmado` y llama a
`PedidosApi.registrarPago({eventId, orderId, paymentId, amountCents, confirmedAt})`. La tabla
`orders.eventos_procesados(event_id)` dentro de la misma transacción evita aplicar dos veces el
mismo evento.

- Si el pedido está `pendiente_pago` y el importe coincide con `total_centavos` → `pagado`.
- Si el importe no coincide → no se cambia el estado; se registra la incidencia y se emite
  `pedido.pago_inconsistente` (Pagos reembolsa). Mitiga que hoy Pagos acepte `amountCents` del
  cliente.
- **Pago tardío** (edge case): si el pedido ya está `cancelado` por caducidad, se intenta
  reactivar volviendo a descontar existencias con el mismo `pedidoId`; si hay existencias →
  `pagado` (transición especial `cancelado → pagado` solo con motivo `caducidad`); si no →
  se emite `pedido.cancelado` con motivo `pago_tardio_sin_existencias` para que Pagos reembolse.

## R5 — Caducidad de pedidos pendientes

**Decisión**: tarea del worker cada minuto que toma, con `FOR UPDATE SKIP LOCKED`, lotes de pedidos
`pendiente_pago` con `creado_en < now() - plazo` (variable `PEDIDOS_PLAZO_PAGO_MIN`, por defecto 30)
y los cancela con motivo `caducidad`, autor `sistema`. Varias instancias del worker no se pisan.
La devolución de existencias se hace al procesar el evento `pedido.cancelado` (Catálogo) — **COORD**:
Catálogo no expone hoy esa operación.

## R6 — Outbox y formato de eventos

**Decisión**: tabla `orders.outbox` con la misma forma que `payments.outbox` y sobre con
`{eventId, eventName, aggregateType:'pedido', aggregateId, timestamp, version:1, payload}` como el
contrato de Pagos (`specs/007-formas-pago/contracts/events.md`). El publicador genérico
outbox → RabbitMQ no existe aún en el worker: **COORD** con plataforma; mientras, las pruebas
leen el outbox directamente.

## R7 — Tiempo real

**Decisión**: SSE (`GET /api/pedidos/:id/eventos` y `GET /api/personal/pedidos/eventos`). Al
confirmar un cambio, la API publica en Redis `pedidos:cambios` tras el commit; cada instancia
reenvía a sus suscriptores. Cada mensaje lleva `version`; el cliente, al reconectar
(`EventSource` reintenta solo), relee el pedido completo por HTTP (US2.4). Latido cada 25 s.

**Descartado**: WebSocket (bidireccional innecesario); sondeo (no cumple < 5 s con carga sin
coste alto).

## R8 — Saturación (edge case de pico)

**Decisión**: la confirmación tiene un límite de concurrencia por instancia (semaforo,
`PEDIDOS_CONFIRMACIONES_SIMULTANEAS`, por defecto 50). Si se excede la cola de espera
(> 2 s), responde `503` con `Retry-After` y un cuerpo `{tiempoEsperaSegundos}` que la pantalla
muestra como "Hay muchos pedidos; reintentamos en N s" y reintenta con la **misma** clave.

## R9 — Identidad del cliente y Clientes

**Decisión**: el pedido guarda `cuenta_id` (de la sesión), sin PII. `PedidosPorCliente` recibe
`personaId`; la implementación recibe en su construcción una función `cuentaDe(personaId)` que
`app.ts` toma de Clientes. Los estados se traducen al vocabulario de Clientes
(`pendiente_pago → pendiente`, `pagado → pendiente`).

Al recibir `cliente.eliminado`, los pedidos terminados se anonimizan (`cuenta_id = NULL`,
`anonimizado_en`); los en curso se marcan y se anonimizan al llegar a un estado final.

## R10 — Notificaciones

**Decisión**: la notificación en la aplicación es el propio SSE con anuncio `aria-live`. El correo
de "pedido listo" lo envía un consumidor de `pedido.listo` deduplicado por `eventId`
(sin duplicados, SC-003). Si Notificaciones aún no tiene consumidor, Pedidos deja el evento en
el outbox: **COORD**.
