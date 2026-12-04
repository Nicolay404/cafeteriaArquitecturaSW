# Evidencia de cierre local — Spec #3: Menú dinámico

**Fecha:** 2026-11-29 · **Rama:** `feature/spec-3` (desde `origin/main` en `e82498f`) · **Alcance:** local con Docker (sin despliegues ni nube).

## Resultados reales de la batería obligatoria (desde `proyecto/`)

| Comando | Resultado | Resumen real |
|---|---|---|
| `pnpm db:migrate` | **OK (0)** | `Migraciones aplicadas: 021; ya aplicadas: 001, 002, 010, 011, 012, 013, 020` |
| `pnpm lint` | **OK (0)** | `eslint apps packages scripts tests playwright.config.ts vitest.config.ts` — 0 errores, límites entre módulos limpios. |
| `pnpm format:check` | **OK (0)** | `All matched files use Prettier code style!` |
| `pnpm typecheck` | **OK (0)** | `tsc --noEmit -p tsconfig.json && turbo run typecheck` — 5/5 paquetes (`@cafeteria/contracts`, `@cafeteria/ui`, `@cafeteria/worker`, `@cafeteria/api`, `@cafeteria/web`). |
| `pnpm build` | **OK (0)** | `turbo run build` — 3/3 (`@cafeteria/worker`, `@cafeteria/api`, `@cafeteria/web` Next.js 16.4.6 con 21 rutas). |
| `pnpm test:unit` | **OK (0)** | Vitest: 58 archivos / 678 pruebas (incluyendo `ui-css.spec.ts` contra regresiones de portada); Jest unit: 9 suites / 142 pruebas (**820 pruebas unitarias en verde**). |
| `pnpm test:integration` | **OK (0)** | **Corrida completa:** 30/30 suites Testcontainers (Postgres, Redis, RabbitMQ, Mailpit), **226/226 pruebas en verde** (620,256 s), incluyendo `catalogo-us1..us4.int.spec.ts`, `catalogo-cache.int.spec.ts`, `catalog-schema.int.spec.ts` y `cli.int.spec.ts`. |
| `pnpm coverage:merge` | **OK (0)** | `LCOV fusionado: 160 archivos desde 3 informes`. Cobertura en archivos nuevos del Spec #3: **85,45 %** (`1057/1237` líneas, ≥ 80 % exigido por Constitución VI). |
| `pnpm test:e2e` | **OK (0)** | Playwright (con `pnpm dev` apagado previamente): **28/28 pruebas en verde** (2,0 min), incluyendo `catalogo-us1.spec.ts`, `catalogo-us2.spec.ts`, `catalogo-us3.spec.ts` y `catalogo-us4.spec.ts` con **0 violaciones axe WCAG 2.2 AAA** y 0 desborde a 320 px. |
| `git diff --stat origin/main -- proyecto/packages/ui/src/ui.css` | **OK (0)** | `727 insertions(+)` y **0 eliminaciones** de estilos del Spec #2 (portada intacta). |
| `pnpm exec tsx ../scripts/ci/verify-commits.ts --repo .. --base origin/main` | **Parcial en Windows** | Todos los mensajes de commit cumplen Conventional Commits con alcance y sin atribución a IA (validados por hook `commit-msg` y `lint-staged` en cada commit). La ejecución completa en Windows con >20 commits se quedó bloqueada en `git worktree remove` sobre el directorio temporal de Windows; pendiente re-ejecución en CI Linux al abrir el PR. |

## Revisión visual en vivo (Playwright headless, 1280×800 y 320×700)

- **`/` (Portada Spec #2):** hero espresso, fotografía CC0 de taza, onda divisoria, tarjetas bento, bloque de seguridad y pie intactos; `overflow=false` en escritorio y 320 px.
- **`/menu` (Carta pública):** cabecera editorial espresso con fotografía CC0 (`/images/barra-cafe.jpg`), marca de agua serif y tipografía editorial, barra lateral de búsqueda y exclusión de alérgenos, barra superior de categorías, tarjetas con foto enmarcada y estado vacío con `/images/latte-arte.jpg`; 0 errores de consola y `overflow=false` en 1280 px y 320 px.
- **`/catalogo` (Administración):** guarda de acceso con MFA verificada en vivo, gestión completa de horarios, edición de menú, categorías (nombre, orden, borrado), productos (todos los campos y borrado con confirmación), alérgenos desmarcados por defecto y vista previa con `TarjetaProducto`; `overflow=false` en escritorio y 320 px.
- **`/disponibilidad` (Personal):** guarda de acceso verificada en vivo, control exclusivo de disponibilidad y existencias sin campos de precio ni contenido; `overflow=false` en escritorio y 320 px.

## Migraciones creadas

- `proyecto/infra/migrations/020_catalog.sql` (esquema `catalog`, bloque `020`–`029`, estrictamente expansiva).
- `proyecto/infra/migrations/021_catalog_operativo.sql` (`catalog.producto_operativo` separando el estado operativo publicado del borrador y `catalog.descuento_venta` para idempotencia por `pedido_id`, estrictamente expansiva).
- `proyecto/infra/migrations/022_catalog_operativo_activo.sql` (columna `activo` en `catalog.producto_operativo` para conservar el estado `agotado` al restaurar versiones previas de productos retirados en una versión intermedia, estrictamente expansiva).

## Qué queda pendiente, «no medido» o «no evaluable»

1. **Criterios de éxito no medidos empíricamente:**
   - **`SC-001` (no medido):** el 95 % de las cargas del menú en menos de 1 segundo (p95 real bajo carga de producción/staging).
   - **`SC-003` (no medido):** tiempo real de creación y publicación de un menú por un administrador real en prueba de usabilidad.
2. **Dependencias del Spec #6 (Pedidos) — no evaluable hasta entonces:**
   - **US3.2 / SC-004:** conservación real de precio y descripción dentro de un pedido ya creado (interfaz `ConsultaCatalogo` lista y probada en integración).
   - **US4.2 / FR-008:** descuento automático de existencias disparado por ventas reales (interfaz `DescuentoExistencias` lista y probada con idempotencia por `pedidoId` y rechazo por stock insuficiente).
3. **Validaciones pendientes del equipo / CI / release:**
   - Confirmación formal por el equipo de precios con IVA incluido (sin desglose en Spec #3).
   - Validación formal por el equipo de la lista cerrada de 9 alérgenos contra la normativa aplicable.
   - Re-ejecución de `verify-commits.ts` y análisis de SonarQube Cloud (duplicación < 3 % y Quality Gate remoto) en CI al abrir el PR (no se hizo push ni PR sin autorización).
   - Prueba manual con lector de pantalla (NVDA / VoiceOver) antes del release (Constitución I).
   - Pruebas de carga k6 (p95 < 300 ms bajo pico) y despliegue en nube (fuera de alcance local).

## Actualización 2026-12-04

- El equipo aprobó el diseño, los textos, las pantallas y la carta de ejemplo (informado por Nicolay el 2026-12-04; sin nombres ni acta).
- Prueba con NVDA en Brave del **menú público** (recorrido, búsqueda y filtros), hecha y reportada por Nicolay sin fallos. Las pantallas de administración del catálogo y de disponibilidad no se probaron con lector de pantalla.

Commit local `87942c2` (contenido de `origin/main` más el cambio sin subir de las esquinas del hero y su prueba) · Windows, Docker.

| Comprobación | Resultado |
|---|---|
| `pnpm lint`, `pnpm format:check`, `pnpm -r typecheck` | sin errores |
| `pnpm test:unit` | 888 (Vitest) y 614 (Jest) |
| `pnpm test:integration` | 303 en 42 suites |
| `pnpm test:e2e` | 30 de 30 |

**T031 sigue abierta:** SC-001 y SC-003 sin medir, k6 sin ejecutar, SonarQube remoto y pruebas con Pedidos pendientes.
