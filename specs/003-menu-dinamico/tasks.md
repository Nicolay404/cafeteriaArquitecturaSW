# Tareas — Spec #3: Menú dinámico

**Entrada:** [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/catalogo.md](contracts/catalogo.md).
**Rama:** `feature/spec-3`. **Alcance:** local con Docker (Postgres, Redis, RabbitMQ); sin nube ni cuentas de pago; sin Python; sin dependencias nuevas sin autorización.

**Tests obligatorios** (Constitución VI): cada historia incluye pruebas unitarias (Vitest/Jest), integración con Testcontainers (Postgres + Redis reales) y E2E con Playwright + axe. La lógica de precios/centavos, horarios, validación de imágenes, publicación/versionado, bloqueo optimista y descuento de existencias se escribe con TDD (test que falla → implementación → refactor).

**Interfaz:** construida con `design-taste-frontend` y `frontend-design` sobre el sistema visual aprobado en `packages/ui` (`specs/002-identidad-clientes/decisions/visual-direction.md`). WCAG 2.2 AAA: contraste ≥ 7:1, teclado, foco visible, objetivos ≥ 44×44 px, sin desborde a 320 px, `prefers-reduced-motion`, disponibilidad siempre con texto y no solo color. Sin datos inventados del negocio; productos de prueba marcados como `[Ensayo]`; sin imágenes generadas con IA.

Formato: `- [ ] T### [P] [US#] Descripción con ruta`. Rutas relativas a la raíz del repositorio.

---

## Fase 1: Preparación y cimientos (bloquean todas las historias)

- [X] T001 Registrar el flag técnico `catalogo-habilitado` en `TECHNICAL_FLAGS` (`proyecto/apps/api/src/platform/flags.service.ts`), añadir `CAFE_TIMEZONE` (por defecto `America/Guayaquil`) en `proyecto/.env.example`, `proyecto/packages/config/src/env.ts` y `proyecto/apps/api/src/platform/config.ts`, con pruebas en `proyecto/tests/unit/config.spec.ts` y `proyecto/tests/integration/flags.int.spec.ts`.
- [X] T002 [P] Crear los esquemas compartidos (zod), tipos y lista cerrada de alérgenos en `proyecto/packages/contracts/src/catalogo.ts`, exportarlos en `proyecto/packages/contracts/src/index.ts` y probarlos en `proyecto/tests/unit/catalogo-contracts.spec.ts`.
- [X] T003 Escribir la migración expansiva `proyecto/infra/migrations/020_catalog.sql` (esquema `catalog`, tablas `menu`, `menu_horario`, `categoria`, `imagen`, `producto`, `menu_version`, `auditoria`, `outbox_catalogo` y triggers de solo inserción) y probarla en `proyecto/tests/integration/catalog-schema.int.spec.ts` (idempotencia, restricciones, inmutabilidad de `menu_version` y `auditoria`).
- [X] T004 [P] TDD de lógica pura de horarios y proyección pública (franjas por día/hora en zona horaria configurada, próximo horario disponible, deduplicación por solapamiento, filtro por categoría y exclusión de alérgenos) en `proyecto/apps/api/src/modules/catalogo/horarios.ts` y `proyecto/tests/unit/catalogo-horarios.spec.ts`.
- [X] T005 [P] TDD del validador de imágenes (*magic bytes* JPEG/PNG/WebP, rechazo de archivos falsificados, límite de 2 MiB, generación de nombre UUID seguro) en `proyecto/apps/api/src/modules/catalogo/imagen-validador.ts` y `proyecto/tests/unit/catalogo-imagenes.spec.ts`.
- [X] T006 [P] TDD del generador de instantáneas inmutables, validación de publicación (FR-004: imagen, texto alternativo y alérgenos declarados) y cálculo de `resumen_cambios` (diff de precios y contenidos) en `proyecto/apps/api/src/modules/catalogo/version-diff.ts` y `proyecto/tests/unit/catalogo-version-diff.spec.ts`.
- [X] T007 Implementar la caché Redis versionada del catálogo público (clave `v<epoch>`, `INCR` en cada escritura para evitar carreras de lectura en curso, TTL 60 s y degradación segura a PostgreSQL si Redis falla) en `proyecto/apps/api/src/modules/catalogo/catalogo.cache.ts` y probarla en `proyecto/tests/integration/catalogo-cache.int.spec.ts` (incluyendo prueba explícita de la carrera lectura/invalidación y verificación < 10 s).
- [X] T008 Implementar los puertos del módulo (`ConsultaCatalogo`, `DescuentoExistencias`, `AlmacenImagenes`) en `proyecto/apps/api/src/modules/catalogo/ports.ts`, el adaptador PostgreSQL `bytea` de `AlmacenImagenes` (sin cargar bytes en consultas del menú), y cablear `buildCatalogoModule` en `proyecto/apps/api/src/composition/app.ts` y `proyecto/apps/api/src/modules/catalogo/index.ts`, verificando fronteras con `eslint` y `proyecto/tests/unit/module-boundaries.spec.ts`.

**Punto de control:** migración `020_catalog.sql` aplicada, contratos, lógica pura, caché Redis y fronteras verificadas.

---

## Fase 2: US1 — Consultar el menú (P1)

**Objetivo:** cualquier cliente (con o sin sesión) consulta el menú vigente por categorías, ve precios/imágenes/alérgenos/disponibilidad con texto claro, ve cuándo abrirán menús fuera de horario y filtra excluyendo alérgenos.
**Prueba independiente:** cargar un menú `[Ensayo]` y navegarlo, filtrar por categoría y excluir alérgenos solo con teclado y verificando axe AAA.

- [X] T009 [US1] Pruebas de integración de US1 en `proyecto/tests/integration/catalogo-us1.int.spec.ts`: menú publicado vigente con categorías/productos/alérgenos, producto agotado marcado con texto y `disponible: false`, menú fuera de horario con próximo horario calculado, solapamiento de dos menús sin duplicar producto en la misma categoría, filtro por alérgenos a excluir, lectura desde caché Redis y servicio seguro de imágenes (`nosniff`, `immutable`, `404` ante rutas inválidas).
- [X] T010 [US1] Implementar el repositorio de lectura pública (`proyecto/apps/api/src/modules/catalogo/catalogo.repository.ts`), servicio público (`catalogo.service.ts`), servicio de imágenes (`imagenes.service.ts`) y controlador público (`catalogo-publico.controller.ts`) para `GET /api/catalogo/menu` y `GET /api/catalogo/imagenes/:nombre`.
- [X] T011 [P] [US1] Implementar el puente same-origin web→API para catálogo público en `proyecto/apps/web/src/server/catalogo-proxy.ts` y `proyecto/apps/web/src/app/api/catalogo/[...ruta]/route.ts`, con pruebas unitarias en `proyecto/apps/web/src/server/catalogo-proxy.spec.ts`.
- [X] T012 [P] [US1] Construir la página pública `/menu` (`proyecto/apps/web/src/app/(tienda)/menu/`) con `design-taste-frontend` + `frontend-design` y `packages/ui`: categorías en píldoras accesibles ≥ 44 px, filtro de alérgenos a excluir con anuncio en `<output>`, tarjetas con texto alternativo, precio formateado, estado «Agotado — no disponible» en texto, aviso de menús fuera de horario con próxima hora, estado vacío claro si no hay productos disponibles, y enlace desde `SiteHeader`/portada. Pruebas de componente en `proyecto/apps/web/src/app/(tienda)/menu/menu.spec.tsx`.
- [X] T013 [US1] E2E y axe AAA de US1 en `proyecto/tests/e2e/catalogo-us1.spec.ts` (navegación solo con teclado, filtro por categoría y exclusión de alérgenos, verificación a 320 px sin desborde) y evidencia en `specs/003-menu-dinamico/evidence/us1.md`.

---

## Fase 3: US2 — Crear y publicar un menú (P1)

**Objetivo:** el administrador crea menús en borrador (invisibles para clientes), agrega categorías, productos, horarios e imágenes con texto alternativo, previsualiza el borrador y lo publica reflejándose en < 10 s.
**Prueba independiente:** crear un menú `[Ensayo]` en borrador, verificar que no es visible en `/menu`, intentar publicar sin texto alternativo/alérgenos (bloqueado), completar, previsualizar y publicar viendo el cambio en `/menu` en < 10 s.

- [X] T014 [US2] Pruebas de integración de US2 en `proyecto/tests/integration/catalogo-us2.int.spec.ts`: creación de borrador invisible para clientes, CRUD de categorías/productos/horarios, subida de imagen válida y rechazo de archivo falsificado o > 2 MiB, bloqueo de publicación sin imagen/texto alternativo/alérgenos (`422`), previsualización de borrador, publicación atómica con invalidación de caché y visibilidad inmediata (< 10 s), y denegación (`403`) para `cliente` y `personal`.
- [X] T015 [US2] Implementar los casos de uso de borrador, categorías, productos, horarios, previsualización, publicación, retiro y subida de imágenes en `catalogo.service.ts`, `imagenes.service.ts` y `catalogo-admin.controller.ts`.
- [X] T016 [P] [US2] Extender el puente same-origin para `/api/admin/catalogo/*` (JSON + subida binaria ≤ 2 MiB) en `proyecto/apps/web/src/server/catalogo-proxy.ts` y `proyecto/apps/web/src/app/api/admin/catalogo/[...ruta]/route.ts`, con pruebas en `catalogo-proxy.spec.ts`.
- [X] T017 [P] [US2] Construir la interfaz de administración `/catalogo` (`proyecto/apps/web/src/app/(admin)/catalogo/`) para crear/editar menús en borrador, gestionar horarios, categorías (crear, editar, ordenar, eliminar), productos (crear, editar todos los campos, eliminar con confirmación), subir imagen con campo obligatorio de texto alternativo y selector de alérgenos (desmarcado por defecto y reiniciado tras guardar), previsualizar el borrador con la tarjeta de tienda (`TarjetaProducto`) y publicar/retirar, con pruebas en `proyecto/apps/web/src/app/(admin)/catalogo/panel.spec.tsx`.
- [X] T018 [US2] E2E y axe AAA de US2 en `proyecto/tests/e2e/catalogo-us2.spec.ts` (flujo completo de borrador → bloqueo por falta de `alt`/alérgenos → previsualización → publicación → visible en `/menu` en < 10 s) y evidencia en `specs/003-menu-dinamico/evidence/us2.md`.

---

## Fase 4: US3 — Modificar un menú publicado sin afectar pedidos (P1)

**Objetivo:** editar precios o contenidos de un menú publicado crea una nueva versión inmutable; el historial muestra autor, fecha y cambios; se puede restaurar una versión anterior; las ediciones concurrentes devuelven conflicto sin sobrescribir; todo queda auditado.
**Prueba independiente:** publicar un menú `[Ensayo]`, cambiar precio y volver a publicar verificando nueva versión y versión anterior intacta vía `ConsultaCatalogo`, probar conflicto `409` por edición simultánea y restaurar la versión anterior.

- [X] T019 [US3] Pruebas de integración de US3 en `proyecto/tests/integration/catalogo-us3.int.spec.ts`: publicación de v2 tras cambio de precio (v1 intacta en `ConsultaCatalogo.obtenerVersion`, tienda muestra v2), restauración de v1 creando v3 con `restauradaDesdeVersion = 1`, historial con autor/fecha/diff, conflicto `409` ante ediciones concurrentes (`revisionEsperada` obsoleta), y auditoría inmutable de cambios de precio y contenido.
- [X] T020 [US3] Implementar bloqueo optimista (`revisionEsperada`), listado de versiones con diff, restauración creando nueva versión, consulta de auditoría y el puerto `ConsultaCatalogo` en `catalogo.repository.ts`, `catalogo.service.ts` y `catalogo-admin.controller.ts`.
- [X] T021 [P] [US3] Añadir a `/admin/catalogo` el aviso accesible de conflicto de edición (`409` con recarga sin pérdida silenciosa), la vista de historial de versiones (autor, fecha, diff) con diálogo de confirmación para restaurar versión anterior, y la vista de auditoría de cambios, con pruebas de componente.
- [X] T022 [US3] E2E y axe AAA de US3 en `proyecto/tests/e2e/catalogo-us3.spec.ts` y evidencia en `specs/003-menu-dinamico/evidence/us3.md` (documentando explícitamente que la conservación en un pedido real queda **no evaluable hasta el Spec #6**).

---

## Fase 5: US4 — Gestionar la disponibilidad del día (P2)

**Objetivo:** el personal cambia disponibilidad (`disponible`/`agotado`) y existencias durante la jornada reflejándose en segundos, sin poder alterar precios ni contenidos.
**Prueba independiente:** iniciar sesión como personal con MFA, marcar un producto como agotado, verificar que en `/menu` aparece como no disponible en segundos y comprobar que el servidor rechaza con `403` cualquier intento del personal de editar precios o contenidos.

- [X] T023 [US4] Pruebas de integración de US4 en `proyecto/tests/integration/catalogo-us4.int.spec.ts`: personal marca agotado/disponible y ajusta existencias (invalidación inmediata de caché y auditoría), `existencias = 0` fuerza `agotado`, `DescuentoExistencias.descontarPorVenta` descuenta y pasa a `agotado` automáticamente al llegar a 0 con evento en outbox, y personal recibe `403` (con evento `acceso_denegado`) al intentar modificar precios o contenidos en `/api/admin/catalogo/*`.
- [X] T024 [US4] Implementar `disponibilidad.service.ts`, `catalogo-personal.controller.ts` y el puerto `DescuentoExistencias` en `proyecto/apps/api/src/modules/catalogo/`.
- [X] T025 [P] [US4] Añadir el puente same-origin para `/api/personal/catalogo/*` en `proyecto/apps/web/src/server/catalogo-proxy.ts` y `proyecto/apps/web/src/app/api/personal/catalogo/[...ruta]/route.ts`, con pruebas unitarias.
- [X] T026 [P] [US4] Construir la pantalla `/disponibilidad` (`proyecto/apps/web/src/app/(personal)/disponibilidad/`) para personal y administradores (sin campos de precio ni contenido, objetivos ≥ 44 px, confirmaciones en `<output>`, prevención de envíos dobles y errores de carga) y añadir enlace desde `/cuenta` para `personal` y `admin`, con pruebas en `proyecto/apps/web/src/app/(personal)/disponibilidad/panel.spec.tsx`.
- [X] T027 [US4] E2E y axe AAA de US4 en `proyecto/tests/e2e/catalogo-us4.spec.ts` y evidencia en `specs/003-menu-dinamico/evidence/us4.md` (documentando explícitamente que el descuento automático desde una venta real queda **no evaluable hasta el Spec #6**).

---

## Fase 6: Cierre transversal y verificación final

- [X] T028 Verificar `.gitattributes` (binarios), ausencia de datos inventados del negocio y ausencia de dependencias/Python no autorizados.
- [X] T029 Ejecutar desde `proyecto/` toda la batería obligatoria (`pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build`, `pnpm test:unit`, `pnpm test:integration` completo 30/30, `pnpm coverage:merge`, `pnpm test:e2e` con `pnpm dev` apagado y `pnpm exec tsx ../scripts/ci/verify-commits.ts --repo .. --base origin/main`), confirmar cobertura ≥ 80 % del código nuevo y guardar la evidencia completa en `specs/003-menu-dinamico/evidence/cierre.md`.
- [X] T030 Correcciones de revisión en `feature/spec-3`: restaurar estilos de portada del Spec #2 en `proyecto/packages/ui/src/ui.css` con prueba de regresión (`ui-css.spec.ts`), añadir migración expansiva `021_catalog_operativo.sql` separando estado operativo de borrador e idempotencia por `pedidoId`, endurecer `restaurarVersion` y `disponibilidad.service.ts` (`FOR UPDATE` + revisión + rechazo por stock insuficiente), incrementar `menu.revision` al modificar productos (FR-011), corregir IDs de categoría y cancelación de filtros concurrentes en `/menu`, completar edición de horarios/menú/categorías/productos y vista previa con `TarjetaProducto` en `/catalogo`, y refinar el diseño editorial WCAG AAA.
- [ ] T031 Validaciones fuera de alcance local (documentadas en `evidence/cierre.md`): medición empírica de `SC-001` y `SC-003` (no medidos), pruebas reales con Spec #6 Pedidos (`US3.2`/`SC-004`/`US4.2`/`FR-008` — no evaluables), SonarQube remoto en PR, k6 y lector de pantalla manual.

---

## Fase 7: Datos de ejemplo y presentación de la carta (2026-11-30)

- [X] T032 Script repetible `pnpm catalog:seed` (`proyecto/scripts/catalog/`) que publica una carta de ejemplo con fotos CC0 mediante los casos de uso del catálogo; instrucciones en `README.md`.
- [X] T033 Rediseño de `/menu` (cabecera compacta, categorías fijas en escritorio, tarjetas en arco) según `../002-identidad-clientes/decisions/visual-direction.md`; pruebas e2e acotadas a sus propios productos para convivir con datos cargados.
- [ ] T034 Aprobación del equipo de la carta de ejemplo y del rediseño; prueba manual con lector de pantalla.
