---
description: "Tareas del spec 006 — Pedidos"
---

# Tasks: Pedidos

**Input**: `specs/006-pedidos/` (plan.md, spec.md, research.md, data-model.md, contracts/)
**Rama**: `feature/spec-6`

**Tests**: obligatorios (constitución VI). Dominio y servicios con **TDD**. Cobertura del módulo
≥ 95 %.

**Etiquetas**: `[P]` paralelizable · `[USn]` historia · **LOCAL** se hace y prueba ya ·
**BLOQUEADO(x)** espera la interfaz integrada del spec x · **COORD** requiere acordar con el equipo
un archivo compartido o una interfaz de otro módulo.

Rutas relativas a `proyecto/`; `pedidos/` = `apps/api/src/modules/pedidos/`.

## Phase 1: Setup

- [X] T001 Crear `pedidos/` con `dominio/`, `aplicacion/`, `infraestructura/` e `index.ts` vacío que respete los límites de `eslint-plugin-boundaries` (LOCAL).

---

## Phase 2: Foundational

- [X] T002 Tipos de dominio en `pedidos/dominio/tipos.ts` según `data-model.md` (LOCAL).
- [X] T003 TDD de la máquina de estados en `pedidos/dominio/estados.ts` / `estados.spec.ts`: todas las transiciones de R3 permitidas y prohibidas, quién puede hacer cada una, motivo obligatorio del personal al cancelar desde `en_preparacion`, finales sin salida (LOCAL; FR-004, FR-005, US3.3, US4.2).
- [X] T004 [P] TDD de `pedidos/dominio/copia.ts`: arma las líneas inmutables y los totales desde la cotización y el catálogo; invariantes de totales (LOCAL; FR-001, SC-005).
- [X] T005 [P] TDD de `pedidos/dominio/codigo-retiro.ts`: alfabeto sin ambigüedades, longitud 6, comparación en tiempo constante (LOCAL; FR-013).
- [X] T006 COORD: migración `infra/migrations/050_orders.sql` (bloque 050–059 ya reservado) con las tablas de `data-model.md`, y añadir `050` a la lista de `tests/integration/cli.int.spec.ts` (LOCAL tras avisar).
- [X] T007 Repositorio `pedidos/infraestructura/pedidos.repository.ts`: crear pedido + líneas + cambio + outbox en una transacción; transición con versión optimista; lecturas de detalle, historial y cola; test de integración `tests/integration/pedidos-repositorio.int.spec.ts` (LOCAL, Docker; dep. T006 — código y test listos; ejecución Docker pendiente en este equipo).

**Checkpoint**: dominio probado y persistencia real con outbox.

---

## Phase 3: User Story 1 — Confirmar un pedido (P1) 🎯 MVP

- [X] T008 [US1] Puertos en `pedidos/aplicacion/puertos.ts` según `contracts/puertos.md` y dobles en memoria para pruebas (LOCAL).
- [X] T009 [US1] TDD de `pedidos/aplicacion/confirmar.service.ts` (saga R1): crea un pedido; la misma clave devuelve el mismo pedido; otra huella → `clave_reutilizada`; sin existencias → no crea, compensa cupón y conserva carrito; cupón agotado → compensa; caída a mitad y reintento → un solo pedido; fallo al vaciar el carrito no deshace el pedido (LOCAL; US1.1–1.4, FR-001–003).
- [X] T010 [US1] Tabla de idempotencia en el repositorio (reservar, completar, fallar, purgar > 24 h) con prueba de integración de 20 confirmaciones concurrentes con la misma clave → 1 pedido (LOCAL; FR-002, SC-002 — escrito en `pedidos-repositorio.int.spec.ts`; ejecución Docker pendiente en este equipo).
- [X] T011 [US1] Controlador `POST /api/pedidos` y `GET /api/pedidos/:id` según `contracts/pedidos-http.md`, con `@Access({roles:['cliente']})`, CSRF, validación zod de `Idempotency-Key`, mapeo de errores y límite de concurrencia con `503` (R8); tests unitarios del controlador (LOCAL).
- [ ] T012 [US1] BLOQUEADO(4): adaptador `CarritoParaPedidos` sobre `CarritoApi` (T017 del spec 4; puerto y `CarritoNoConectadoAdapter` listos en `pedidos`).
- [ ] T013 [US1] BLOQUEADO(5): adaptadores `CotizadorParaPedidos` y `UsosCuponParaPedidos` sobre `crearPromociones()` (PR #35; `CotizadorPedidosAdapter` y `UsosCuponMemoriaAdapter` listos en `pedidos`).
- [X] T014 [US1] Adaptador `CatalogoParaPedidos` sobre `CatalogoService` y `DescuentoExistencias` con prueba de integración (LOCAL; dep. interfaces en `main`, `categoriaIds` resuelto vía `ConsultaCatalogo.obtenerVersion`).
- [X] T015 [US1] Pantalla `apps/web/src/app/(tienda)/pedido/confirmar`: resumen del carrito, aviso de retiro en cafetería, botón **Confirmar pedido** que genera y conserva la `Idempotency-Key`, reintento con la misma clave, errores por producto; resultado con número y código de retiro (LOCAL; US1.5, FR-014; textos pendientes de aprobación).

**Checkpoint**: se crea un pedido único desde el carrito.

---

## Phase 4: User Story 3 — Cola del personal (P1)

- [X] T016 [US3] TDD de `pedidos/aplicacion/estado.service.ts`: avanzar, cancelar con motivo, conflicto de versión devuelve el estado actual, entregar con código y límite de intentos en Redis (LOCAL; US3.2–3.4, FR-009, FR-013).
- [X] T017 [US3] Controlador del personal (`GET /api/personal/pedidos`, `POST …/estado`, `POST …/entregar`) con `@Access({roles:['personal','admin']})`; tests de autorización (cliente → 403) (LOCAL).
- [X] T018 [US3] Prueba de integración: dos transiciones simultáneas sobre el mismo pedido → una aplica, otra `409`; historial con autor y fecha (LOCAL; US3.4 — escrito en `pedidos-repositorio.int.spec.ts`; ejecución Docker pendiente en este equipo).
- [X] T019 [US3] Pantalla `apps/web/src/app/(personal)/cola`: pedidos en orden de pago, una acción por avance (SC-006), estado en texto, diálogo de código de retiro y de motivo (LOCAL; FR-008, FR-014).

---

## Phase 5: User Story 2 — Seguir el pedido (P1)

- [X] T020 [US2] Publicador Redis pub/sub tras el commit y endpoints SSE del cliente y del personal con latido; prueba de integración con dos instancias (LOCAL; R7, SC-004).
- [X] T021 [US2] Pantalla `apps/web/src/app/(tienda)/pedido/[id]`: estado en texto con línea de pasos, región `aria-live="polite"`, reconexión que relee el pedido (LOCAL; US2.1, US2.3, US2.4).
- [X] T022 [US2] `PedidosPorCliente` para Clientes con traducción de estados (R9) y prueba; el historial `/pedidos` de la zona de cuenta muestra los pedidos reales (LOCAL; registrado en `app.ts`).
- [ ] T023 [US2] COORD: correo de "pedido listo" desde `pedido.listo` deduplicado por `eventId` (Notificaciones; evento `pedido.listo` emitido en `orders.outbox`) (US2.2, SC-003).

---

## Phase 6: User Story 4 — Cancelar (P2)

- [X] T024 [US4] `POST /api/pedidos/:id/cancelar` con regla de cancelable (US4.1–4.2) y evento `pedido.cancelado` con `wasPaid` (LOCAL).
- [X] T025 [US4] Caducidad: `cancelarCaducados` con `FOR UPDATE SKIP LOCKED` y prueba de integración con dos ejecuciones concurrentes (LOCAL; R5, FR-010; `PedidosWorker` listo en `apps/worker/src/pedidos/`, cableado en `main.ts` queda COORD).
- [ ] T026 [US4] COORD con Catálogo: devolver existencias al cancelar (`pedido.cancelado` emitido en outbox + puerto opcional `devolverPorCancelacion`) (US4.3).
- [X] T027 [US4] Consumidor de `pago.confirmado` (`registrarPago`): idempotente por `eventId`, importe inconsistente, pago tardío tras caducidad (R4); pruebas con el mismo evento entregado dos veces (LOCAL la lógica y `PedidosWorker`; suscripción RabbitMQ en `main.ts` COORD).

---

## Phase 7: Polish & integración

- [X] T028 COORD: registrar `buildPedidosModule` en `apps/api/src/composition/app.ts`, flag `pedidos-habilitado` en `TECHNICAL_FLAGS` y su prueba (`flags.int.spec.ts`).
- [ ] T029 COORD: publicador outbox → RabbitMQ en el worker (plataforma) y prueba de reinicio sin pérdidas (SC-003).
- [ ] T030 COORD con Pagos: `PedidosParaPagos.importeAPagar` exportado desde `pedidos/index.ts` para validar el importe del intent en Pagos.
- [X] T031 Anonimizar al recibir `cliente.eliminado` (R9) con prueba (LOCAL la lógica y `PedidosWorker`).
- [ ] T032 E2E `tests/e2e/compra.spec.ts`: menú → carrito → confirmar → pago → cola → listo → entregado, con axe sin violaciones AAA (BLOQUEADO(4, 5, 7)).
- [ ] T033 Carga k6 1 000 pedidos/min con claves repetidas: 0 perdidos, 0 duplicados, p95 < 1 s; evidencia en `evidence/rendimiento.md` (requiere Docker local / entorno de carga).
- [ ] T034 Cobertura del módulo ≥ 95 % (cumplida en unitarios: 95.4 %) y revisión manual AAA con lector de pantalla (pendiente revisión manual del equipo).

## Orden sugerido

T001–T005 → T006–T007 → T008–T011, T014 → T016–T018 → T020 → pantallas (T015, T019, T021) →
T024–T027 → integraciones bloqueadas cuando lleguen a `main`.
