# Entrega del Spec #1: contratos, comandos y pendientes

2026-11-28 (borrador de T084). Responsable del Spec #1: Nicolay.

## Qué puede usar cualquier otro spec

- Comandos desde `proyecto/`: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm dev`, `pnpm infra:check`, `pnpm db:migrate`, `pnpm flags:set`, `pnpm staging`, `pnpm release`.
- Contratos en `packages/contracts` (candidato, entorno, despliegue, telemetría, acceso a Postgres).
- Migraciones: cada spec usa su bloque de numeración (`proyecto/infra/migrations/README.md`). El `002` es de la telemetría del Spec #1.
- Panel de métricas local: `proyecto/infra/observability/README.md`.

## Pendiente de personas

| Qué | Tareas |
|---|---|
| Dirección visual, fotos, textos y aprobación de las tres personas | T035–T040 |
| Repetir T002–T020 desde un clon limpio con otra persona | T022 |
| Revisión con lector de pantalla y por otra persona | T023, T040, T083 |
| Aprobar el inventario de datos de actividad | T067 |
| Revisar umbrales de alertas y acordar un canal | T076 |
| Repetir el arranque desde un clon limpio con otra persona | T082 |
| Decidir sobre la excepción de administrador en `main` | [matriz](../evidence/acceptance-matrix.md) |
| Confirmar con el docente si la nube es obligatoria | [alcance local](alcance-local.md) |

## Solo se comprueba después de fusionar en `main`

`staging.yml` (T046), el horario de carga (T049) y el título del siguiente commit de release.

## No evaluable con el alcance local

Vista previa, despliegue en la nube y sus permisos y secretos: T043–T045, T047, T048, T060, T061, T063–T066, T072, T079, T080.

## Fechas

La excepción de OSV vence el 2026-12-18.
