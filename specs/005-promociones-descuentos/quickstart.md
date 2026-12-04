# Quickstart — Promociones y descuentos

Requisitos: los del [quickstart del Spec 1](../001-plataforma-entrega/quickstart.md) (Node 24.22.1,
pnpm por Corepack; Docker solo para integración). Comandos desde `proyecto/`.

```powershell
pnpm install --frozen-lockfile

# Motor y dominio (TDD, sin Docker)
node --experimental-vm-modules node_modules/jest/bin/jest.js --config tests/unit/jest.config.ts apps/api/src/modules/promociones

# Todos los unitarios con cobertura
pnpm test:unit

# Persistencia, caché, cupones y módulo conectado con Postgres/Redis reales (requiere Docker)
pnpm test:integration tests/integration/promociones

# Pantallas de administración y proxy web (Vitest)
pnpm exec vitest run "apps/web/src/app/(admin)/promociones" apps/web/src/server/promociones-proxy

pnpm lint; pnpm typecheck

# E2E con teclado y axe (T023): Compose levantado y migrado; arranca web, API y worker
$env:E2E_ENV_FILE='.env.example'; pnpm exec playwright test tests/e2e/promociones-admin.spec.ts
```

Si el puerto 5432 está ocupado o reservado en Windows, usa otro en `POSTGRES_PORT` y la misma
`DATABASE_URL`, como explica el [quickstart del Spec 1](../001-plataforma-entrega/quickstart.md).

## Escenarios de verificación

| Escenario del spec | Dónde se prueba |
|---|---|
| US1.1–3 ventana `[inicio, fin)` | `dominio/vigencia.spec.ts`, `dominio/motor-precios.spec.ts` |
| US1.4 validación al crear | `dominio/promocion.spec.ts`, `aplicacion/administracion.service.spec.ts`, `(admin)/promociones/panel.spec.tsx` |
| US2.1–4 tipos | `dominio/motor-precios.spec.ts`, `(admin)/promociones/editor.spec.tsx` |
| US3.1–3 combinación y determinismo (SC-002) | `dominio/motor-combinacion.spec.ts` |
| US4.1–3 cupones | `dominio/motor-precios.spec.ts`, `aplicacion/cotizador.service.spec.ts` |
| US4.4 límite de intentos | `tests/integration/promociones-cupones.int.spec.ts` (Redis real) |
| FR-013 simulación | `aplicacion/cotizador.service.spec.ts`, `(admin)/promociones/panel.spec.tsx` |
| FR-014 historial y usos por pedido | `tests/integration/promociones-usos-auditoria.int.spec.ts` |
| Rendimiento (T024) | `dominio/motor-rendimiento.spec.ts` |
| SC-003 administración con teclado, axe y 320 px | `tests/e2e/promociones-admin.spec.ts` |
| Rutas, flag `promociones-habilitado`, 401/403 | `tests/integration/promociones-app.int.spec.ts` |

La batería de combinaciones (SC-002) es una tabla de casos con el precio esperado calculado a mano;
cualquier cambio del algoritmo que altere un caso debe justificarse en `research.md` (R5).
