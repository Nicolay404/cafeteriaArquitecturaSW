# Implementation Plan: Pedidos

**Branch**: `feature/spec-6` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/006-pedidos/spec.md`

## Summary

RF-04: al confirmar el carrito se crea un pedido con precios recalculados en el servidor y una
copia inmutable de lo comprado. El pedido sigue la máquina de estados *pendiente de pago →
pagado → en preparación → listo → entregado*, con *cancelado*. El cliente sigue su pedido en
tiempo casi real; el personal ve la cola de pedidos pagados y los avanza; el retiro se verifica
con un código. Nada se pierde ni se duplica ante reintentos, fallos o picos (constitución IV).

Enfoque:
- **Dominio puro** con la máquina de estados, las reglas de cancelación y el armado de la copia
  inmutable (TDD).
- **Confirmación como saga idempotente** guiada por la `Idempotency-Key`: el pedido obtiene su id
  antes del primer efecto, y cada paso hacia otro módulo (cupones, existencias, carrito) es
  idempotente por ese id y tiene su compensación. Reintentar la misma confirmación retoma o
  devuelve el mismo pedido (FR-002).
- **Esquema propio `orders`** (bloque 050–059) con el pedido, sus líneas, el historial de estados,
  la idempotencia, los eventos procesados y el **outbox** en la misma transacción que cada cambio.
- **Eventos** con el mismo formato que define Pagos: Pedidos consume `pago.confirmado` y emite
  `pedido.cancelado` (Pagos reembolsa), `pedido.listo` (Notificaciones) y `pedido.entregado`
  (Reportes), entre otros.
- **Tiempo real** con SSE desde la API y Redis pub/sub entre instancias; al reconectar, el
  cliente relee el estado (US2.4).

## Dependencias con otros specs

| Necesita | De | Para qué | Estado (2026-12-02) |
|---|---|---|---|
| Sesión, roles y CSRF (`@Access`, `request.sesion`) | Spec 2 Identidad | Cliente, personal y administración | En `main` |
| `PedidosPorCliente` (lo implementa Pedidos) y evento `cliente.eliminado` | Spec 2 Clientes | Historial (FR-011) y anonimizar (edge case) | Puerto en `main`; Clientes usa `SinPedidos` hasta que exista |
| `ConsultaCatalogo` (precio vigente y versión del menú) y `DescuentoExistencias` | Spec 3 Catálogo | Recalcular y copiar (FR-001), reservar existencias (FR-003) | En `main`, idempotente por `pedidoId` |
| **Devolver existencias al cancelar** | Spec 3 Catálogo | FR-010, US4.3 | **Falta en su interfaz pública: COORD** |
| `CarritoApi.paraConfirmar` / `vaciarTrasPedido` | Spec 4 Carrito | Confirmar desde el carrito | **En `feature/spec-4`, sin integrar; T017 de ese spec aún por hacer** |
| `crearPromociones().cotizador` y `usos` | Spec 5 Promociones | Precio final y consumo de cupones (FR-011 del spec 5) | **PR #35 sin integrar** (bloqueado por OSV) |
| Evento `pago.confirmado`; consume `pedido.cancelado` | Spec 7 Pagos | Pasar a *pagado*; reembolso al cancelar (FR-011) | Contrato en `main` |
| Total del pedido para validar el pago | Spec 7 Pagos | Pagos hoy recibe `amountCents` del cliente | **Propuesta: `PedidosParaPagos`; COORD** |
| Evento `pedido.entregado` | Spec 8 Reportes | Proyección de ventas | Contrato en `main` |
| Publicador del outbox → RabbitMQ y consumidores en el worker | Plataforma | Que los eventos salgan y lleguen | **No existe todavía en `main`: COORD** |
| Envío de correo | Notificaciones | Aviso de pedido listo (US2.2) | `SmtpMail` en `main` |

Lo que **no** depende de nadie: el dominio (máquina de estados, cancelación, copia inmutable,
código de retiro), el esquema `orders`, el repositorio con idempotencia y outbox, los endpoints y
las pantallas sobre los puertos propios. Los adaptadores reales a Carrito y Promociones se
conectan cuando esos PR estén en `main`.

## Technical Context

**Language/Version**: TypeScript 5.9.3 en Node 24.22.1 (ESM)
**Primary Dependencies**: NestJS 12.5.1, `pg` 8.23.1, `redis` 6.3.1, `amqplib` 2.4.0 (ya en el monorepo), `zod` 4.6.7. Sin dependencias nuevas.
**Storage**: PostgreSQL, esquema `orders` (migración `050_orders.sql`); Redis para pub/sub del tiempo real.
**Testing**: Jest (dominio y servicios, TDD), Testcontainers con Postgres, Redis y RabbitMQ reales, Vitest para pantallas, Playwright + axe para el flujo menú → carrito → pago → pedido, k6 para la carga (Spec 1).
**Target Platform**: API NestJS y worker (local con Docker, `alcance-local.md`).
**Project Type**: monolito modular web.
**Performance Goals**: confirmar un pedido < 1 s en el 95 % (SC-001, RNF < 800 ms); 1 000 pedidos/min sin pérdidas ni duplicados (SC-002); cambios visibles < 5 s (SC-004).
**Constraints**: idempotencia de la confirmación y de los consumidores; copia inmutable de precios; cancelación automática a los 30 min configurable; un solo retiro en cafetería; WCAG 2.2 AAA.
**Scale/Scope**: una cafetería, una cola de cocina.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- [x] **I. Accesibilidad AAA:** confirmación, seguimiento, historial y cola del personal con estado en texto (no solo color), anuncios polite al cambiar de estado (US2.3), objetivos ≥ 44 px; sin límite de tiempo en el checkout (la cancelación a los 30 min afecta al pago pendiente, no a rellenar un formulario).
- [x] **II. Seguridad:** el cliente solo ve sus pedidos; el personal y la administración, la cola; las transiciones se validan en el servidor; el precio nunca lo envía el navegador; el código de retiro se verifica con límite de intentos.
- [x] **III. LOPDP:** el pedido guarda el identificador de la cuenta, no PII; al eliminarse la cuenta, el pedido se anonimiza al terminar (edge case).
- [x] **IV. Escalabilidad y consistencia:** API sin estado; cada cambio de estado escribe su evento en el outbox en la misma transacción; confirmación idempotente por `Idempotency-Key`; consumidores idempotentes por `eventId`; copia inmutable de precios y descuentos.
- [x] **V. Límites de dominio:** solo esquema `orders`; los demás módulos por sus puertos o eventos; sin dependencias nuevas.
- [x] **VI. Calidad:** TDD en dominio y servicios; integración con Postgres, Redis y RabbitMQ reales; escenarios de fallo (reintento, reinicio, entrega repetida); E2E del flujo; cobertura ≥ 95 % del módulo.
- [x] **VII. Reversibilidad:** migración aditiva; rutas detrás del flag `pedidos-habilitado`; commits por bloque.
- [x] **Plataforma:** TypeScript, sin Python, local con Docker.

Re-evaluación post-diseño: sin violaciones.

## Project Structure

### Documentation (this feature)

```text
specs/006-pedidos/
├── plan.md · research.md · data-model.md · quickstart.md · tasks.md
├── contracts/
│   ├── pedidos-http.md     # endpoints del cliente y del personal, SSE
│   ├── pedidos-api.md      # interfaces para Clientes, Pagos y el worker
│   ├── eventos.md          # eventos emitidos y consumidos
│   └── puertos.md          # lo que Pedidos necesita de Carrito, Catálogo, Promociones
└── checklists/requirements.md
```

### Source Code

```text
proyecto/
├── apps/api/src/modules/pedidos/
│   ├── index.ts                      # API pública del módulo
│   ├── dominio/                      # estados, cancelación, copia inmutable, código de retiro
│   ├── aplicacion/                   # confirmar (saga), cambiar estado, consultar, puertos
│   ├── infraestructura/              # repositorio Postgres, outbox, Redis pub/sub, adaptadores
│   └── *.controller.ts               # cliente, personal, SSE
├── apps/worker/src/pedidos/          # caducidad de pendientes, consumidor de pago.confirmado
├── apps/web/src/app/(tienda)/pedido/ # confirmar y seguir el pedido
├── apps/web/src/app/(personal)/cola/ # cola del personal
├── infra/migrations/050_orders.sql
└── tests/integration/pedidos-*.int.spec.ts, tests/e2e/compra.spec.ts
```

**Structure Decision**: mismo patrón que Promociones y Carrito (dominio puro, aplicación con
puertos, infraestructura). El historial `/pedidos` ya existe en la zona de cuenta (Spec 2) y se
alimenta de `PedidosPorCliente`.

**Archivos compartidos**: `app.ts`, la lista de flags, el worker, la cabecera y la prueba de
`db:migrate` se tocan solo tras coordinarlo, como en los specs 4 y 5.

## Complexity Tracking

Sin violaciones.
