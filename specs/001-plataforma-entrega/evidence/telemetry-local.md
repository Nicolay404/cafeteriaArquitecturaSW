# T068–T072 — telemetría de la entrega, en local

2026-11-28 · rama `feature/spec-1` · Windows 11, Docker Desktop. Postgres 17 real (Testcontainers y Compose). Datos sintéticos y los despliegues locales ensayados; **ninguna actividad real de personas**.

| Tarea | Entrega | Comprobación |
|---|---|---|
| T068 | Contratos (`packages/contracts/src/telemetry.ts`): fechas UTC, SHA completos, repositorio permitido, payload sin datos personales ni texto libre, métricas sin ceros inventados | 24 pruebas unitarias |
| T069 | Pruebas de durabilidad y de métricas | 13 de integración con Postgres y 13 unitarias de métricas |
| T070 | Migración `002_delivery_telemetry.sql` (esquema `telemetry`, sin claves hacia el negocio) y repositorio | Lote y cursor en una transacción; un evento inválido impide todo el lote; solapamiento sin duplicados; el cursor no retrocede; reintentos 30 s, 60 s, 120 s… hasta 1 h; reserva que vuelve si el proceso muere; 4 exportadores a la vez reparten 40 eventos sin repetir; la retención no borra lo pendiente |
| T071 | Fuentes GitHub, Actions, Sonar y despliegues | 20 pruebas con respuestas sintéticas: títulos, cuerpos, comentarios, logins y correos no llegan a ningún evento; sin identificadores salvo activación explícita; intentos fallidos conservados; una fuente caída no impide las demás |
| T072 | Exportador OTLP, pasada completa (`pnpm telemetry:run`) y colector | Confirma solo con 2xx; con el colector caído deja pendiente y entrega una sola vez al volver (6 pruebas de integración y ensayo real, `metrics-recovery.md`) |

## Defecto encontrado y corregido

La carga sintética avanzaba el cursor de la fuente de despliegues, así que después se ignoraban los despliegues reales anteriores. Lo destapó el ensayo de recuperación (0 eventos donde debía haber 10). Corregido: las fuentes de ensayo no mueven cursores (con prueba).

## No hecho

- `.github/workflows/metrics.yml`: un runner de Actions no debe abrir el Postgres y no hay un worker privado desplegado; **no evaluable** sin plataforma (T072 queda sin marcar).
- Las fuentes reales de GitHub y Sonar nunca se ejecutaron contra los servicios: requieren la aprobación de T067.
- La telemetría no se ejecuta sola: es un comando; no hay cron.
