---
description: "Tareas del spec 004 — Carrito de compras"
---

# Tasks: Carrito de compras

**Input**: `specs/004-carrito-compras/` (plan.md, spec.md, research.md, data-model.md, contracts/)
**Rama**: `feature/spec-4`

**Tests**: obligatorios (constitución VI). El dominio se escribe con TDD.

**Etiquetas**: `[P]` paralelizable · `[USn]` historia · **LOCAL** se hace y prueba ya ·
**BLOQUEADO(x)** espera la interfaz integrada del spec x · **COORD** requiere acordar con el equipo.

Rutas relativas a `proyecto/`; `carrito/` = `apps/api/src/modules/carrito/`.

## Phase 1: Setup

- [x] T001 Crear `carrito/dominio/tipos.ts` con `Carrito`, `Linea`, `Vista`, `AvisoCarrito` y los límites configurables (`maxPorProducto` 20, `maxPorCarrito` 50, `diasInactividad` 30) según `data-model.md` (LOCAL).
- [x] T002 Definir los puertos en `carrito/aplicacion/puertos.ts` (`CatalogoParaCarrito`, `PreciosParaCarrito`, `AlmacenCarritos`, `Reloj`) según `contracts/puertos.md`, sin importar código de otros módulos (LOCAL).

---

## Phase 2: Foundational

- [x] T003 TDD de la caducidad en `carrito/dominio/carrito.ts` / `carrito.spec.ts`: carrito nuevo vacío; ≥ 30 días sin cambios → vacío; leer no renueva la actividad (LOCAL; R6, US2.3).

---

## Phase 3: User Story 1 — Armar el carrito (P1) 🎯 MVP

**Goal**: añadir, sumar, cambiar, quitar, deshacer y vaciar con límites.
**Independent Test**: añadir tres productos, cambiar una cantidad, quitar uno y deshacerlo; los totales se recalculan.

- [x] T004 [US1] TDD de las operaciones en `carrito/dominio/carrito.spec.ts`: añadir (un producto repetido suma en vez de duplicarse), fijar cantidad (0 = quitar, negativa o decimal rechazada con mensaje), quitar, vaciar; tope 20 por producto y existencias con `ajuste {cantidad, motivo}`; tope 50 por carrito rechazado con explicación (LOCAL; FR-002, FR-008, casos límite).
- [x] T005 [US1] TDD de deshacer en `carrito.spec.ts`: restaura la última eliminación en su posición, suma si el producto se volvió a añadir respetando los topes, deshace el vaciado; sin nada pendiente → error claro (LOCAL; R5, US1.5).
- [x] T006 [US1] Implementar `carrito/aplicacion/carrito.service.ts`: casos de uso sobre `AlmacenCarritos` y la vista con precios, usando `PreciosParaCarrito` y `CatalogoParaCarrito` (validar que el producto está disponible al añadir); tests con dobles de los puertos (LOCAL; FR-004, FR-005, US1.4).
- [x] T007 [US1] Migración `infra/migrations/030_cart.sql` (bloque 030–039 reservado en `infra/migrations/README.md`), solo aditiva; añadir `030` a la lista exacta de `tests/integration/cli.int.spec.ts` (LOCAL).
- [x] T008 [US1] `carrito/infraestructura/almacen-redis-postgres.ts`: *write-through* Postgres → Redis, lectura de Redis con caída a Postgres, versión optimista; integración con Redis y Postgres reales en `tests/integration/carrito-almacen.int.spec.ts` (LOCAL, Docker; dep. T007; R2, R3).
- [x] T009 [US1] Endpoints de `contracts/carrito-http.md` con `@Access({ roles: ['cliente'] })` de Identidad (ya en `main`); el carrito se identifica por `request.sesion.cuentaId`, nunca por el cuerpo; detrás del flag `carrito-habilitado`; tests de autorización (sin sesión → 401, personal → 403, nunca el carrito de otro) (LOCAL). Hecho: controlador, validación, errores HTTP y flag con pruebas unitarias; las pruebas de autorización con el guard real de Identidad van con T011, al registrar el módulo en la app.
- [x] T010 [US1] Adaptadores en `carrito/infraestructura/`: `CatalogoParaCarrito` sobre `ConsultaCatalogo` de Catálogo (`obtenerProductoPublicado`; las categorías salen de la instantánea de `obtenerVersion`; «fuera de horario» → COORD con Catálogo si no está en su interfaz pública) y `PreciosParaCarrito` sobre `CotizadorPromociones` de Promociones; pruebas de contrato (LOCAL).
- [x] T011 [US1] Registrar `CarritoModule` en el arranque de la API (`app.ts`), con sus dependencias, detrás del flag `carrito-habilitado` (COORD: archivo compartido). Hecho, acordado con Diego: flag en `TECHNICAL_FLAGS` (apagado por defecto), cliente Redis propio cerrado al apagar, Catálogo real y, hasta que Promociones (Spec 5) se registre, un cotizador sin promociones (precios base). Pruebas con la app real en `tests/integration/carrito-app.int.spec.ts`: flag apagado → 404, sin sesión → 401, personal → 403, cliente → su carrito. Pedidos sigue con su `CarritoNoConectadoAdapter`: conectarlo necesita un adaptador de su lado (COORD con Spec 6).

---

## Phase 4: User Story 2 — Recuperar el carrito en otro momento o dispositivo (P1)

- [x] T012 [US2] Integración: dos «dispositivos» (dos instancias del servicio) modifican el mismo carrito a la vez sin perder cambios; el segundo ve el estado más reciente (LOCAL, Docker; dep. T008; US2.1–2.2, SC-002).
- [ ] T013 [US2] Purga diaria de carritos caducados en el worker y TTL de 30 días en Redis; test de integración (LOCAL, Docker; dep. T008; R6). Hecho: TTL y `purgarCaducados(antesDe)` con su prueba. Falta: programarla a diario en el worker (COORD: el worker es compartido).
- [ ] T014 [US2] Consumir el evento de eliminación de cuenta de Clientes (`cliente.eliminado` en su contrato; verificar el nombre real en `main`) y borrar el carrito de forma idempotente (LOPDP). Hecha la lógica: el nombre real es `cliente.eliminado` con carga `{ personaId }`; `OlvidarClienteEliminado` traduce a `cuentaId` con `cuentaDe` de Identidad, borra en Postgres y Redis (idempotente) y, si Redis falla, lanza el error para que el evento se reintente; probado con Postgres y Redis reales. Falta (COORD): suscribirlo en el worker cuando exista el consumidor del outbox `customers.outbox_clientes` (aún no existe en `main`).

---

## Phase 5: User Story 3 — Enterarse de cambios antes de pagar (P2)

- [x] T015 [US3] TDD de `carrito/dominio/avisos.ts` / `avisos.spec.ts`: `agotado`, `retirado`, `fuera_de_horario`, `existencias_insuficientes` (bloquean); `cambio_precio` con anterior y nuevo y `fin_promocion` (informativos); `confirmable`; tras mostrarse se actualiza la «vista» y el aviso informativo no se repite (LOCAL; R7, US3.1–3.3, FR-006, FR-007).
- [x] T016 [US3] Integrar los avisos en la vista del servicio y en `CarritoApi.paraConfirmar` (LOCAL; dep. T006, T015).

---

## Phase 6: Interfaz para Pedidos y cierre

- [x] T017 `CarritoApi` (`paraConfirmar`, `vaciarTrasPedido` idempotente por `pedidoId`) exportada desde `carrito/index.ts`, con tests (LOCAL; dep. T006, T016). Hecho: `paraConfirmar` no guarda nada; `vaciarTrasPedido` recuerda los 10 últimos pedidos, acepta las líneas pedidas para conservar lo añadido mientras tanto y reintenta ante conflictos; persistencia probada con Postgres y Redis reales.
- [ ] T018 Añadir «contenido del carrito» al inventario de datos personales (finalidad: compra; retención: 30 días de inactividad) — COORD con quien mantiene el inventario (Spec 1/2).
- [x] T019 Cobertura ≥ 80 % del módulo, lint, typecheck y ejecución de `quickstart.md` (LOCAL). Resultado en `evidence/cobertura.md`: API 99,75 % de sentencias (unitarios + integración fusionados), web 97,5 %; lint y typecheck sin errores.

---

## Phase 7: Pantallas (revisión del equipo, 2026-12-01)

Todas con `design-taste-frontend` + `frontend-design`, siguiendo la dirección visual ya aprobada en la web (Specs 2 y 3), WCAG 2.2 AAA (contraste ≥ 7:1, teclado, foco visible, objetivos ≥ 44×44 px, movimiento reducible) y verificación con Playwright + axe y revisión manual con lector de pantalla.

- [x] T020 [US1] Botón «Agregar» en cada tarjeta de producto del menú; si no hay sesión, invita a iniciar sesión; anuncia el cambio con `aria-live="polite"` sin mover el foco (COORD: la tarjeta es de Catálogo, Spec 3). Hecho con el parámetro opcional `accion` de `TarjetaProducto`, sin cambiar la vista previa del administrador.
- [x] T021 [US1] Icono del carrito con contador de unidades en la cabecera, con nombre accesible que diga cuántos productos hay (COORD: la cabecera es compartida). Hecho: «Carrito (n)» con icono para clientes, nombre accesible «Carrito, n productos» y actualización con el evento `carrito:cambio`.
- [x] T022 [US1, US3] Página `/carrito`: líneas con cantidad editable y quitar/deshacer, precio original, descuento y precio final por línea, subtotal, descuento total y total; avisos de US3; botón «Continuar al pago» deshabilitado con explicación si `confirmable` es falso (FR-004, FR-007, FR-009). Hecho: `apps/web/src/app/(tienda)/carrito/` con pruebas de componentes. Pendiente: revisión AAA manual con lector de pantalla, aprobación de los textos (`textos.ts`), la página `/pedido` de «Continuar al pago» (Spec 6) y añadir `/carrito` a los destinos permitidos tras iniciar sesión (COORD con Identidad).
- [x] T023 [US1] Campo para introducir un cupón en `/carrito`, con el estado devuelto por Promociones (`aplicado`, `monto_minimo` con cuánto falta, `agotado`, `no_vigente`, `no_valido`, `sin_efecto`) y el aviso de demasiados intentos (Spec 5, FR-012). Hecho dentro de `/carrito`, con error en el propio campo y el estado anunciado sin mover el foco.
- [x] T024 E2E Playwright: menú → agregar → `/carrito` → cambiar cantidad, deshacer y cupón → «Continuar al pago»; solo con teclado y con axe sin violaciones (SC-005). Hecho en `tests/e2e/carrito-us1.spec.ts`: cada control se alcanza con Tab y tiene foco visible, el cupón aplica el 20 % al café, axe sin violaciones en el menú y en el carrito, y sin desborde a 320 px. La prueba destapó que los botones se deshabilitaban mientras se guardaba el cambio y el navegador les quitaba el foco; ahora usan `aria-disabled`. Axe sin violaciones no demuestra AAA: sigue pendiente la revisión manual con lector de pantalla (T022).

---

## Dependencies & Execution Order

- T001–T002 → T003 → US1 (T004–T006) → US3 (T015–T016) → T017.
- T007 → T008 → T012, T013 (Docker).
- T009, T010, T011 → T020–T024 (pantallas).
- Ya desbloqueado: Identidad (Spec 2), Catálogo (Spec 3) y Promociones (Spec 5) están en `main`.
- Por coordinar: «fuera de horario» en la interfaz de Catálogo, la tarjeta del menú, la cabecera y `app.ts` (archivos compartidos).
- Pedidos (006) usa `contracts/carrito-api.md`; «Continuar al pago» lleva al flujo de Pedidos y Pagos.

## Implementation Strategy

1. Dominio completo con TDD (T001–T006, T015–T016) y `CarritoApi` (T017).
2. Persistencia (T007–T008, T012–T013) con Redis y Postgres reales.
3. Adaptadores, HTTP y registro en la app (T009–T011).
4. Pantallas y E2E (T020–T024); después, el PR deja de ser borrador.
