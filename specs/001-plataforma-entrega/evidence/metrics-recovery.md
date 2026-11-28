# T078 — recuperación ante caída del colector y de Grafana (ensayo real)

2026-11-28 · fuente: los 9 registros de despliegue locales (`.release/deployments.json`), sin datos personales.

| Paso | Eventos pendientes / entregados en la base | Visibles en Grafana |
|---|---|---|
| Antes | 0 / 0 | 0 |
| Colector detenido + `pnpm telemetry:run` | 10 / 0 (la pasada termina con éxito; métricas «pendientes») | 0 |
| Colector y Grafana reiniciados + nueva pasada (proceso nuevo) | 0 / 10 | **10**, visibles **13,5 s** después de lanzar la pasada |
| Cursor borrado (solapamiento total) + otra pasada | 0 / 10 | **10** (sin duplicados) |

Sin pérdida ni duplicación. La entrega de código no depende de este sistema: ningún workflow de CI llama al colector.

## Límites

- Si Loki recibiera un lote y la confirmación se perdiera, el reintento lo reenviaría; Loki descarta líneas idénticas con la misma marca de tiempo, pero ese caso concreto no se ensayó.
- El primer intento del ensayo dio 0 eventos por un defecto del cursor, corregido (ver `telemetry-local.md`).
