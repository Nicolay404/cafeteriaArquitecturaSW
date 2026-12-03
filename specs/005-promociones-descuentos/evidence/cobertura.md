# Cobertura y verificación local (T025)

Fecha: 2026-12-03. Rama `feature/spec-5`. Node 24.22.1, Docker 29.4.3.

## API — `apps/api/src/modules/promociones`

Cobertura fusionada de los unitarios (Jest, 225 pruebas) y de la integración con Postgres y Redis
reales (`tests/integration/promociones-*.int.spec.ts`, 38 pruebas). La infraestructura
(repositorio, caché y limitador) solo se mide en integración, por eso hay que fusionar ambas.

| Métrica | % |
|---|---|
| Sentencias | 98,88 |
| Ramas | 96,34 |
| Funciones | 99,47 |
| Líneas | 99,05 |

Por debajo del 100 %: `administracion.service.ts` (errores de dominio no previstos, que se
relanzan tal cual), `composicion.ts` (rama sin reloj inyectado, 50 % de ramas),
`promociones.repository.ts` y `cache-vigentes.ts` (ramas defensivas).

## Web — `(admin)/promociones` y `server/promociones-proxy.ts`

Vitest, 79 pruebas.

| Métrica | % |
|---|---|
| Sentencias | 98,10 |
| Ramas | 89,94 |
| Funciones | 98,06 |
| Líneas | 99,27 |

`page.tsx` y `route.ts` solo reexportan; los cubren el E2E de T023 cuando el módulo esté
registrado (T027). Las ramas que faltan son textos alternativos y valores por defecto de la vista.

## Comandos de `quickstart.md`

| Comando | Resultado |
|---|---|
| `pnpm lint` | sin errores |
| `pnpm typecheck` (raíz, web, api, worker, ui, contracts) | sin errores |
| Vitest completo | 64 archivos, 770 pruebas en verde |
| Jest unitario completo | 19 suites, 367 pruebas en verde |
| `pnpm test:integration tests/integration/promociones` | 5 suites, 38 pruebas en verde |

Al revisar el quickstart se corrigieron dos rutas que no existían
(`tests/integration/promociones.int.spec.ts` y `aplicacion/cupones.service.spec.ts`).
