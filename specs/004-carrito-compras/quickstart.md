# Quickstart — Carrito de compras

Requisitos: los del [quickstart del Spec 1](../001-plataforma-entrega/quickstart.md). Comandos
desde `proyecto/`.

```powershell
# Dominio (TDD, sin Docker)
node --experimental-vm-modules node_modules/jest/bin/jest.js --config tests/unit/jest.config.ts apps/api/src/modules/carrito

# Persistencia Redis + Postgres reales y la app registrada (requiere Docker)
pnpm test:integration --runTestsByPath tests/integration/carrito-almacen.int.spec.ts tests/integration/carrito-app.int.spec.ts

# Pantallas, proxy y cabecera (Vitest)
pnpm exec vitest run carrito boton-agregar navegacion

pnpm lint; pnpm typecheck

# E2E con teclado y axe (T024): Compose levantado y migrado; arranca web, API y worker
$env:E2E_ENV_FILE='.env.example'; pnpm exec playwright test tests/e2e/carrito-us1.spec.ts
```

Si el puerto 5432 está ocupado o reservado en Windows, usa otro en `POSTGRES_PORT` y la misma
`DATABASE_URL`, como explica el [quickstart del Spec 1](../001-plataforma-entrega/quickstart.md).

Resultado de la última ejecución y cobertura: [`evidence/cobertura.md`](evidence/cobertura.md).

| Escenario del spec | Dónde se prueba |
|---|---|
| US1.1–1.3, 1.5 añadir, sumar, cambiar, quitar, deshacer | `dominio/carrito.spec.ts` |
| Casos límite de cantidad (0, negativa, máximos, existencias) | `dominio/carrito.spec.ts` |
| US1.4 precio original, descuento y final | `aplicacion/carrito.service.spec.ts` (con dobles de los puertos) |
| US2.1–2.2 mismo carrito entre dispositivos y concurrencia | `tests/integration/carrito-almacen.int.spec.ts` |
| US2.3 caducidad a los 30 días | `dominio/carrito.spec.ts` y la integración de la purga |
| US3.1–3.3 avisos y confirmable | `dominio/avisos.spec.ts` |
| Rutas HTTP, flag `carrito-habilitado`, 401/403 | `carrito.controller.spec.ts` y `tests/integration/carrito-app.int.spec.ts` |
| Borrar el carrito al eliminarse la cuenta (LOPDP) | `aplicacion/olvidar-cliente.spec.ts` y `tests/integration/carrito-almacen.int.spec.ts` |
| US1 y US3 en pantalla: cantidades, deshacer, cupón, avisos | `apps/web/src/app/(tienda)/carrito/carrito.spec.tsx` |
| US3.4, FR-009 anuncios sin mover el foco | Pruebas de componentes y `tests/e2e/carrito-us1.spec.ts` (teclado, foco visible, axe, 320 px) |
