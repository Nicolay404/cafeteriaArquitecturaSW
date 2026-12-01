# Tasks: Formas de pago (Spec #7)

**Input**: Design documents from `/specs/007-formas-pago/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`)  
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/  
**Tests**: Tests are MANDATORY (Constitution VI): every user story includes unit and integration tests. TDD is strictly required for payments logic and monetary arithmetic. Cobertura >= 95 % en `apps/api/src/modules/pagos`.

---

## Phase 1: Setup (Shared Contracts & Configuration)

**Purpose**: Shared DTOs, contracts and environment configuration

- [X] T001 Define payment DTOs, domain event interfaces, and gateway ports in `proyecto/packages/contracts/src/payments/` and re-export in `proyecto/packages/contracts/src/index.ts`
- [X] T002 [P] Update environment configuration schema in `proyecto/packages/config/src/env.ts` with payment gateway variables (`PAYMENT_GATEWAY_PROVIDER`, `PAYMENT_GATEWAY_WEBHOOK_SECRET`, `MAX_PENDING_CASH_ORDERS`)

---

## Phase 2: Foundational (Database & Payments Core Framework)

**Purpose**: Database schema, persistence, idempotency repository, outbox and mock gateway port

- [X] T003 Create database migration `proyecto/infra/migrations/060_payments_schema.sql` defining the `payments` schema and tables (`payment`, `idempotency_key`, `transfer_receipt`, `refund`, `audit_log`, `outbox`)
- [X] T004 [P] Implement `PaymentGatewayPort` interface and `MockPaymentGatewayAdapter` for sandbox testing in `proyecto/apps/api/src/modules/pagos/services/gateway/`
- [X] T005 [P] Implement `PaymentRepository` in `proyecto/apps/api/src/modules/pagos/repositories/payment.repository.ts` with atomic state transitions and idempotency key checks
- [X] T006 Implement `OutboxRepository` in `proyecto/apps/api/src/modules/pagos/repositories/outbox.repository.ts` for atomic transactional event storage

**Checkpoint**: Core foundation ready; payments persistence and gateway mock operational.

---

## Phase 3: User Story 1 - Pagar con tarjeta (Priority: P1) 🎯 MVP

**Goal**: Cliente inicia pago con tarjeta mediante tokenización externa; la pasarela notifica la aprobación/rechazo por webhook firmado; el pedido pasa a pagado de forma idempotente sin almacenar datos de tarjeta.  
**Independent Test**: Simular pago con tarjeta de prueba en `MockPaymentGatewayAdapter`, recibir webhook firmado y verificar transición a `approved` y emisión de outbox `pago.confirmado`.

### Tests for User Story 1 (MANDATORY - Constitution VI) ⚠️
- [X] T007 [P] [US1] Unit tests (TDD) for card session initiation, HMAC webhook signature verification, and deduplication in `proyecto/tests/unit/payments/card-payment.spec.ts`
- [X] T008 [P] [US1] Integration test for card webhook reception and idempotency with Testcontainers in `proyecto/tests/integration/payments-card.int.spec.ts`

### Implementation for User Story 1
- [X] T009 [US1] Implement card payment intent generation in `proyecto/apps/api/src/modules/pagos/services/payments.service.ts`
- [X] T010 [US1] Implement webhook controller with HMAC signature validation and event deduplication in `proyecto/apps/api/src/modules/pagos/controllers/webhook.controller.ts`
- [X] T011 [US1] Implement circuit breaker and timeout policy for external gateway calls in `proyecto/apps/api/src/modules/pagos/services/gateway/circuit-breaker.ts`

**Checkpoint**: User Story 1 completada y probada de forma independiente.

---

## Phase 4: User Story 2 - Pagar en efectivo (Priority: P1)

**Goal**: Cliente elige efectivo; el pedido entra como pendiente de cobro en mostrador; el personal registra el importe recibido, el sistema calcula el cambio, pasa el pedido a pagado y aplica el límite configurable de pedidos en efectivo pendientes por cliente.  
**Independent Test**: Crear un pedido en efectivo, registrar cobro en mostrador con importe recibido y verificar cálculo exacto de cambio y evento outbox.

### Tests for User Story 2 (MANDATORY - Constitution VI) ⚠️
- [X] T012 [P] [US2] Unit tests (TDD) for cash payment collection, exact change calculation, and pending limit checks in `proyecto/tests/unit/payments/cash-payment.spec.ts`
- [X] T013 [P] [US2] Integration test for cash payment workflow and limit enforcement in `proyecto/tests/integration/payments-cash.int.spec.ts`

### Implementation for User Story 2
- [X] T014 [US2] Implement cash payment limit validation and collection service in `proyecto/apps/api/src/modules/pagos/services/cash-payment.service.ts`
- [X] T015 [US2] Implement cash collection endpoint for staff in `proyecto/apps/api/src/modules/pagos/controllers/payments.controller.ts`

**Checkpoint**: User Story 2 completada y probada de forma independiente.

---

## Phase 5: User Story 3 - Pagar por transferencia (Priority: P2)

**Goal**: Cliente elige transferencia bancaria, visualiza datos bancarios y referencia única, adjunta comprobante; el personal verifica el comprobante y confirma o rechaza el pago con motivo; los comprobantes se gestionan bajo política de retención LOPDP.  
**Independent Test**: Subir comprobante de transferencia a un pago pendiente, verificar aprobación/rechazo por el personal y comprobar plazo de retención LOPDP.

### Tests for User Story 3 (MANDATORY - Constitution VI) ⚠️
- [X] T016 [P] [US3] Unit tests (TDD) for transfer receipt validation, staff approval/rejection logic, and LOPDP retention date in `proyecto/tests/unit/payments/transfer-payment.spec.ts`
- [X] T017 [P] [US3] Integration test for transfer receipt upload and verification workflow in `proyecto/tests/integration/payments-transfer.int.spec.ts`

### Implementation for User Story 3
- [X] T018 [US3] Implement transfer receipt upload and verification service in `proyecto/apps/api/src/modules/pagos/services/transfer.service.ts`
- [X] T019 [US3] Implement transfer endpoints (`POST /:paymentId/receipt` y `POST /:paymentId/verify-transfer`) in `proyecto/apps/api/src/modules/pagos/controllers/payments.controller.ts`

**Checkpoint**: User Story 3 completada y probada de forma independiente.

---

## Phase 6: User Story 4 - Reembolsos (Priority: P2)

**Goal**: Gestionar reembolsos idempotentes de pedidos pagados cancelados (automático vía pasarela en tarjeta; tarea manual para personal en transferencias).  
**Independent Test**: Solicitar reembolso de un pago de tarjeta aprobado y verificar comunicación con pasarela y transición a `refunded`.

### Tests for User Story 4 (MANDATORY - Constitution VI) ⚠️
- [X] T020 [P] [US4] Unit tests (TDD) for refund processing, amount validation, and idempotency in `proyecto/tests/unit/payments/refund.spec.ts`
- [X] T021 [P] [US4] Integration test for refund workflow and idempotency in `proyecto/tests/integration/payments-refund.int.spec.ts`

### Implementation for User Story 4
- [X] T022 [US4] Implement refund service and gateway refund dispatch in `proyecto/apps/api/src/modules/pagos/services/refund.service.ts`
- [X] T023 [US4] Implement refund endpoint `POST /api/payments/:paymentId/refund` in `proyecto/apps/api/src/modules/pagos/controllers/payments.controller.ts`

**Checkpoint**: User Story 4 completada y probada de forma independiente.

---

## Phase 7: Polish, Quality Gate & SonarQube Compliance

**Purpose**: Verificación de fronteras de módulos, lint, cobertura >= 95% y SonarQube Quality Gate

- [X] T024 [P] Verify ESLint module boundaries (`boundaries/dependencies`) and public exports of `PagosModule` in `proyecto/tests/unit/payments/module-boundaries.spec.ts`
- [X] T025 Execute complete test suite (`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test:unit`, `pnpm test:integration`) ensuring >= 95% coverage on `apps/api/src/modules/pagos`

---

## Phase 8: Seguridad, Sesión Real y Registro en API (Prioridad Crítica 🔴)

**Purpose**: Proteger todas las rutas de pagos con la sesión real del módulo `identidad` y registrar `PagosModule` en la raíz de composición `app.ts` para que las rutas dejen de responder `404`.

### Tests de Seguridad e Integración (MANDATORY - Constitution VI) ⚠️
- [ ] T026 [P] Agregar pruebas unitarias y de integración HTTP contra `createApp` verificando: (a) ausencia de `404` en `/api/payments/*`, (b) rechazo `401` sin cookie de sesión, (c) aislamiento por propietario (un cliente no puede consultar ni subir comprobante de pagos de otro cliente, `403`/`404`) y (d) restricción estricta de cobro en efectivo, verificación de transferencias y reembolsos a roles `personal` y `admin` en `proyecto/tests/integration/payments.int.spec.ts` y `proyecto/apps/api/src/modules/pagos/pagos.spec.ts` *(unitarias y HTTP NestJS con `IdentidadModule` verificadas en local; falta ejecutar `payments.int.spec.ts` con Docker/Testcontainers o CI)*

### Implementación de Seguridad y Registro
- [X] T027 Proteger `PaymentsController` en `proyecto/apps/api/src/modules/pagos/controllers/payments.controller.ts` usando `@Access` y `GuardedRequest` de `identidad`: exigir sesión válida en todas las rutas de usuario; restringir `POST /api/payments/intent`, `GET /api/payments/:paymentId` y `POST /api/payments/:paymentId/receipt` al cliente propietario del pago/pedido (derivando `customerId` de `request.sesion`, nunca del body/headers) y restringir `POST /:paymentId/collect-cash`, `POST /:paymentId/verify-transfer` y `POST /:paymentId/refund` exclusivamente a roles `personal` y `admin` (derivando `staffId`/`actorId` de la sesión)
- [X] T028 Registrar `PagosModule` en `proyecto/apps/api/src/composition/app.ts` (conectado a `PgDatabase`, `AppConfig`, `FlagsService` y el guard global de sesiones de `identidad`) para exponer las rutas reales de `/api/payments/*` y `/api/payments/webhook` sin responder `404`

**Checkpoint**: Todas las rutas de pagos están montadas en `app.ts` y protegidas con sesión real y control de pertenencia/rol.

---

## Phase 9: Pantallas de Pagos y Vista Operativa de Caja (`apps/web`)

**Purpose**: Implementar el flujo visual completo de pagos para clientes y personal respetando WCAG AAA (contraste ≥ 7:1, teclado, foco visible, objetivos ≥ 44×44 px, movimiento reducible), `design-taste-frontend`, `frontend-design` y aprobación de dirección visual/copy del equipo.

- [ ] T029 [P] Implementar rutas proxy BFF en `proyecto/apps/web/src/app/api/payments/[...ruta]/route.ts` reenviando cookie de sesión y cabecera CSRF hacia la API de pagos, junto con cliente tipado y pruebas de proxy
- [ ] T030 [US1] [US2] [US3] Implementar la pantalla de selección de método de pago posterior al carrito en `proyecto/apps/web/src/app/(tienda)/pago/` permitiendo elegir entre **efectivo**, **transferencia bancaria** o **tarjeta**
- [ ] T031 [US3] Implementar el flujo de **transferencia bancaria** en `proyecto/apps/web/src/app/(tienda)/pago/`: mostrar los datos bancarios y referencia única de pago, y el formulario accesible para subir el comprobante (validación de formato/tamaño y aviso de retención LOPDP)
- [ ] T032 [US1] Implementar el flujo de **pago con tarjeta** en `proyecto/apps/web/src/app/(tienda)/pago/` conectado a la pasarela simulada, sin almacenar ni persistir datos sensibles de la tarjeta (PAN/CVV)
- [ ] T033 [US1] [US2] [US3] Implementar la pantalla de resultado de pago (**aprobado** o **rechazado**) con resumen claro del estado y opción para **reintentar** el pago ante rechazo o fallo
- [ ] T034 [US2] [US3] Implementar la **vista del cajero / personal** en `proyecto/apps/web/src/app/(personal)/pagos/` (y su enlace en `proyecto/apps/web/src/components/navegacion.tsx` para roles `personal` y `admin`) para registrar cobros en efectivo con cálculo de cambio y aprobar o rechazar comprobantes de transferencia con motivo
- [ ] T035 [Coord-Spec-6] Mostrar el estado del pago dentro del pedido del cliente (en `proyecto/apps/web/src/app/(cuenta)/pedidos/` y contratos compartidos), en coordinación con **Spec #6 (Pedidos)** para conectar carrito → pedido → estado de pago

**Checkpoint**: Pantallas de pago del cliente y vista operativa del personal implementadas, accesibles y conectadas al API real.

---

## Phase 10: Verificación Integral de Seguridad, UI y Quality Gate

- [ ] T036 [P] Agregar pruebas unitarias de componentes, pruebas E2E de flujos de pago y verificación de accesibilidad WCAG AAA para las pantallas de `proyecto/apps/web/src/app/(tienda)/pago/` y `proyecto/apps/web/src/app/(personal)/pagos/`
- [ ] T037 Ejecutar la suite completa (`pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test:unit`, `pnpm test:integration`) garantizando 0 errores, cobertura ≥ 95 % en `apps/api/src/modules/pagos` y controles de PR en verde

---

## Dependencies & Execution Order

```mermaid
flowchart TD
  T001[T001: Contracts DTOs & Events] --> T002[T002: Env Config]
  T001 --> T003[T003: Migration 060]
  T003 --> T004[T004: Gateway Port & Mock]
  T003 --> T005[T005: Payment Repository]
  T003 --> T006[T006: Outbox Repository]
  
  T005 --> T007[T007-T008: US1 Tests]
  T004 --> T007
  T007 --> T009[T009-T011: US1 Card Implementation]
  
  T005 --> T012[T012-T013: US2 Tests]
  T012 --> T014[T014-T015: US2 Cash Implementation]
  
  T005 --> T016[T016-T017: US3 Tests]
  T016 --> T018[T018-T019: US3 Transfer Implementation]
  
  T009 --> T020[T020-T021: US4 Tests]
  T020 --> T022[T022-T023: US4 Refund Implementation]
  
  T011 & T015 & T019 & T023 --> T024[T024: Module Boundaries]
  T024 --> T025[T025: Quality Gate & Coverage >=95%]

  T025 --> T026[T026: Security & HTTP Tests]
  T026 --> T027[T027: Session & Ownership Guards]
  T027 --> T028[T028: Register PagosModule in app.ts]
  T028 --> T029[T029: Web BFF Proxy]
  T029 --> T030[T030: Checkout Payment Method UI]
  T030 --> T031[T031: Transfer Receipt UI]
  T030 --> T032[T032: Mock Card Gateway UI]
  T031 & T032 --> T033[T033: Approved/Rejected & Retry UI]
  T029 --> T034[T034: Staff Cash & Transfer Verification UI]
  T033 --> T035[T035: Order Payment Status - Coord Spec 6]
  T033 & T034 & T035 --> T036[T036: UI/E2E & WCAG AAA Tests]
  T036 --> T037[T037: Full Quality Gate]
```
