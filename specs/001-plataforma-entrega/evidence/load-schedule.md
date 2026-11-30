# T049 — carga contra staging

2026-11-28, k6 v2.4.0 (imagen por digest) contra el staging local, 20 usuarios virtuales durante 1 minuto, solo las rutas existentes.

| Medida | Resultado |
|---|---|
| Peticiones | 4167 |
| Fallidas | 0 |
| Comprobaciones | 100 % |
| Latencia p95 | 54,44 ms |
| Objetivo de producción | Rechazado por la guardia antes de enviar tráfico |

## Programación

`.github/workflows/load.yml` define la ejecución nocturna y la manual (antes de una temporada de festividades). Solo se validó con `actionlint`.

## Límites

- **El horario nunca se ha ejecutado:** el workflow no está en `main`. FR-018 no se da por cumplido y T049 queda sin marcar.
- Las cifras son de un portátil con el generador y el sistema en la misma máquina; no predicen capacidad en producción.
- Solo se cargan las rutas de la plataforma; no hay flujos de negocio todavía.
