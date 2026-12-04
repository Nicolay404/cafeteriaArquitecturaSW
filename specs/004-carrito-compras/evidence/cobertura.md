# Cobertura y verificación local (T019)

Fecha: 2026-12-04. Código de `main` tras fusionar los Specs 4 y 5 (`d14decb`). Node 24.22.1,
Docker 29.4.3.

## API — `apps/api/src/modules/carrito`

Cobertura fusionada de los unitarios (Jest, 122 pruebas) y de la integración con Postgres y Redis
reales (`tests/integration/carrito-almacen.int.spec.ts` y `carrito-app.int.spec.ts`, 16 pruebas).
El almacén Redis + Postgres solo se mide en integración, por eso hay que fusionar ambas.

| Métrica | % |
|---|---|
| Sentencias | 99,75 |
| Ramas | 98,20 |
| Funciones | 100 |
| Líneas | 100 |

Solo quedan ramas defensivas sin cubrir: `carrito.service.ts`, `olvidar-cliente.ts`,
`carrito.deps.ts`, `carrito.ts` y `almacen-redis-postgres.ts`.

## Web — `(tienda)/carrito`, `server/carrito-proxy.ts`, `carrito-eventos.ts` y `navegacion.tsx`

Vitest, 64 pruebas.

| Métrica | % |
|---|---|
| Sentencias | 97,50 |
| Ramas | 91,09 |
| Funciones | 97,89 |
| Líneas | 98,96 |

`carrito-proxy.ts` está al 100 %. `page.tsx` solo monta la vista; la cubrirá el E2E de T024.
Las ramas que faltan son textos alternativos y valores por defecto de la vista.

## Comandos de `quickstart.md`

| Comando | Resultado |
|---|---|
| Jest unitario de `apps/api/src/modules/carrito` | 122 pruebas en verde |
| Integración `carrito-almacen` y `carrito-app` (Docker) | 2 suites, 16 pruebas en verde |
| `pnpm lint` | sin errores |
| `pnpm typecheck` (raíz, web, api, worker, ui, contracts) | sin errores |
