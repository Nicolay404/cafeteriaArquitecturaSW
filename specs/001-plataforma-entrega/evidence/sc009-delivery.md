# T075 — del evento al panel (SC-008 / SC-009), en local

2026-11-28.

- **Latencia medida:** de lanzar `pnpm telemetry:run` a ver los 10 eventos en Grafana: **13,5 s** (objetivo SC-008: menos de 1 hora). Medido con el colector recién reiniciado; ver `metrics-recovery.md`.
- **Despliegues visibles:** el panel DORA anota los despliegues de staging con su identificador de despliegue y candidato.
- **Producción:** sin datos; no se fabrican tasas DORA de producción.

## No cumplido

- La correlación con GitHub, el pipeline y el Quality Gate **reales** no se hizo (requiere A1–A5 y la aprobación de T067).
- La latencia no incluye la espera hasta que alguien ejecuta el comando: no hay cron. Por eso SC-008 **no se da por cumplido** como operación continua y T075 queda sin marcar.
