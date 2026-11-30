# Evidencia — US1: Consultar el menú (Spec #3)

**Fecha:** 2026-11-29 · **Rama:** `feature/spec-3` · **Entorno:** local con Docker (PostgreSQL 17, Redis 8, RabbitMQ 4, Mailpit).

## Alcance verificado

- **Cimientos (T001–T008):**
  - Flag `catalogo-habilitado` registrado en `TECHNICAL_FLAGS` y `CAFE_TIMEZONE` (`America/Guayaquil`) validado en configuración (`tests/unit/config.spec.ts`: 18/18).
  - Contratos Zod compartidos y formato `Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' })` (`tests/unit/catalogo-contracts.spec.ts`: 6/6).
  - Migración expansiva `020_catalog.sql` aplicada y verificada con Testcontainers (`tests/integration/catalog-schema.int.spec.ts`: 3/3; idempotencia, restricciones y triggers de inmutabilidad en `menu_version` y `auditoria`).
  - Lógica pura TDD de horarios/deduplicación, validación de imágenes por *magic bytes* (≤ 2 MiB) y diff de versiones (`catalogo-horarios.spec.ts`, `catalogo-imagenes.spec.ts`, `catalogo-version-diff.spec.ts`: 11/11).
  - Caché Redis versionada (`v<epoch>`) probada contra carrera lectura-en-curso vs invalidación, < 10 s y degradación segura a PostgreSQL si Redis cae (`tests/integration/catalogo-cache.int.spec.ts`: 3/3).
  - Fronteras de módulos verificadas con ESLint (`tests/unit/module-boundaries.spec.ts`: 8/8).
- **US1 Backend e Integración (T009–T010):**
  - `GET /api/catalogo/menu` (404 con flag apagado; 200 con `Cache-Control: public, max-age=5, stale-while-revalidate=5`, horarios en `America/Guayaquil`, próximos menús fuera de horario, producto agotado marcado con texto `Agotado — no disponible`, filtro `excluirAlergenos`).
  - `GET /api/catalogo/imagenes/:nombre` desde `bytea` en PostgreSQL (sin cargar bytes en consultas del menú), con `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'`, `Cache-Control: public, max-age=31536000, immutable`, y 404 ante nombres inválidos (`tests/integration/catalogo-us1.int.spec.ts`: 1/1).
- **US1 Frontend, Puente y E2E + axe AAA (T011–T013):**
  - Puente same-origin `apps/web/src/server/catalogo-proxy.ts` y pantalla `/menu` (`catalogo-proxy.spec.ts`, `menu.spec.tsx`: 6/6).
  - `tests/e2e/catalogo-us1.spec.ts` en Chromium real: navegación sin sesión, texto alternativo, disponibilidad en texto, filtro de categoría por teclado, exclusión de alérgenos, **0 violaciones axe WCAG 2.2 AAA** y **sin desborde horizontal a 320 px** (1/1 en 3.1 s).

## Pendiente fuera de alcance automatizado

- Prueba manual con lector de pantalla (NVDA / VoiceOver) pendiente antes del release final (Constitución I).
