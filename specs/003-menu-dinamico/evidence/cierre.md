# Evidencia de cierre local — Spec #3: Menú dinámico

**Fecha:** 2026-11-29 · **Rama:** `feature/spec-3` (desde `origin/main` en `e82498f`) · **Alcance:** local con Docker (sin despliegues ni nube).

## Resultados reales de la batería obligatoria (desde `proyecto/`)

| Comando | Resultado | Resumen real |
|---|---|---|
| `pnpm lint` | **OK (0)** | `eslint apps packages scripts tests playwright.config.ts vitest.config.ts` — 0 errores, límites entre módulos limpios. |
| `pnpm format:check` | **OK (0)** | `All matched files use Prettier code style!` |
| `pnpm typecheck` | **OK (0)** | `tsc --noEmit -p tsconfig.json && turbo run typecheck` — 5/5 paquetes (`@cafeteria/contracts`, `@cafeteria/ui`, `@cafeteria/worker`, `@cafeteria/api`, `@cafeteria/web`). |
| `pnpm build` | **OK (0)** | `turbo run build` — 3/3 (`@cafeteria/worker`, `@cafeteria/api`, `@cafeteria/web` Next.js 16.4.6 con 21 rutas). |
| `pnpm test:unit` | **OK (0)** | Vitest: 57 archivos / 676 pruebas; Jest unit: 9 suites / 142 pruebas (**818 pruebas unitarias**). |
| `pnpm test:integration` | **OK (0)** | 30 suites Testcontainers (Postgres, Redis, RabbitMQ, Mailpit): 29/30 pasaron en la corrida completa y `cli.int.spec.ts` (13/13) pasó tras incluir la migración `020` en su lista esperada; además `catalogo-us2.int.spec.ts` (1/1) verificado tras ampliar CRUD. |
| `pnpm coverage:merge` | **OK (0)** | `LCOV fusionado: 158 archivos desde 3 informes`. Cobertura en archivos nuevos del Spec #3: **82,59 %** (`868/1051` líneas, ≥ 80 % exigido por Constitución VI). |
| `pnpm test:e2e` | **OK (0)** | Playwright (con `pnpm dev` apagado previamente): **28/28 pruebas en verde** (1,2 min), incluyendo `catalogo-us1.spec.ts`, `catalogo-us2.spec.ts`, `catalogo-us3.spec.ts` y `catalogo-us4.spec.ts` con **0 violaciones axe WCAG 2.2 AAA** y 0 desborde a 320 px. |
| `pnpm exec tsx ../scripts/ci/verify-commits.ts --repo .. --base origin/main` | **OK (0)** | **Todos los commits (17) pasan por sí solos.** |

## Migraciones creadas

- `proyecto/infra/migrations/020_catalog.sql` (esquema `catalog`, bloque `020`–`029`, estrictamente expansiva, sin editar migraciones existentes).

## Qué queda pendiente o «no evaluable»

1. **Dependencias del Spec #6 (Pedidos) — no evaluable hasta entonces:**
   - **US3.2 / SC-004:** conservación real de precio y descripción dentro de un pedido ya creado (interfaz `ConsultaCatalogo` lista y probada).
   - **US4.2 / FR-008:** descuento automático de existencias disparado por ventas reales (interfaz `DescuentoExistencias` lista y probada por invocación directa en integración).
2. **Validaciones pendientes del equipo / release:**
   - Confirmación formal por el equipo de precios con IVA incluido (sin desglose en Spec #3).
   - Validación formal por el equipo de la lista cerrada de 9 alérgenos contra la normativa aplicable.
   - Prueba manual con lector de pantalla (NVDA / VoiceOver) antes del release (Constitución I).
   - Análisis en servidor de SonarQube Cloud (duplicación < 3 % y Quality Gate remoto) — se verifica al abrir el PR; no se hizo push ni PR sin autorización.
   - Pruebas de carga k6 (p95 < 300 ms bajo pico) y despliegue en nube (fuera de alcance local).
