# Evidencia — US2: Crear y publicar un menú (Spec #3)

**Fecha:** 2026-11-29 · **Rama:** `feature/spec-3` · **Entorno:** local con Docker (PostgreSQL 17, Redis 8, RabbitMQ 4, Mailpit).

## Alcance verificado

- **Backend e integración (T014–T015):**
  - `POST/GET/PATCH /api/admin/catalogo/menus`, categorías, productos, `POST /api/admin/catalogo/imagenes` (`bytea` en PostgreSQL, máx. 2 MiB, validación por *magic bytes*, rechazo `400` de SVG falsificado y `413` por tamaño), `GET .../previsualizacion`, `POST .../publicar` y `POST .../retirar`.
  - Permisos en servidor: `@Access({ roles: ['admin'] })` con MFA verificado; `personal` recibe `403`.
  - Borradores invisibles en `GET /api/catalogo/menu` hasta publicar; publicación bloqueada con `422 publicacion_incompleta` cuando falta imagen, texto alternativo o declaración de alérgenos (FR-004).
  - Publicación atómica con invalidación de caché Redis versionada visible en `< 10 s` (`tests/integration/catalogo-us2.int.spec.ts`: 1/1).
- **Puente, interfaz `/catalogo` y E2E + axe AAA (T016–T018):**
  - Puente same-origin `apps/web/src/app/api/admin/catalogo/[...ruta]/route.ts`.
  - Panel `/catalogo` con pruebas de componente (`apps/web/src/app/(admin)/catalogo/panel.spec.tsx`: 2/2).
  - E2E en Chromium real (`tests/e2e/catalogo-us2.spec.ts`: 1/1 en 5.3 s): acceso admin + TOTP MFA, **0 violaciones axe WCAG 2.2 AAA**, creación de borrador, categoría, subida de PNG, producto con texto alternativo, previsualización, publicación y visibilidad inmediata en `/menu` en `< 10 s`.
