# T076 — alertas en Grafana local

2026-11-28 · reglas en `proyecto/infra/observability/alerts.yaml`, canal: correo a un Mailpit local (no hay canal externo autorizado). Datos sintéticos.

| Regla | Umbral | Con los datos de ensayo | Resultado |
|---|---|---|---|
| main con ejecuciones fallidas | éxito en main < 100 % | Hay fallos | **Disparada**, correo recibido en `equipo@cafeteria.local` |
| Quality Gate por debajo del 95 % | < 0,95 con ≥ 5 análisis | 13 de 14 | **Disparada**, correo recibido |
| Tasa de fallo de cambios | > 20 % con ≥ 5 despliegues | 1 de 4 (25 %) | **No disparada**: faltan muestras, como pide el plan |

Sin datos las reglas no se disparan (`noDataState: OK`).

## Límites

- Los umbrales son los **propuestos** en el plan; el equipo no los revisó.
- «main en rojo» se evalúa cada minuto sobre la proporción de la ventana de 30 días, no sobre la última ejecución: con un solo fallo antiguo seguirá avisando hasta que salga de la ventana. Conviene revisarlo con el equipo.
- No se probó la entrega a un canal real (A6).
