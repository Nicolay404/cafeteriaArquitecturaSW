# Observabilidad local de la entrega

Todo en `127.0.0.1`, desde la carpeta `proyecto/`. Diseño y límites: `specs/001-plataforma-entrega/evidence/`.

```bash
cp infra/observability/observability.env.example infra/observability/observability.env   # cambia las tres contraseñas
docker compose -p cafeteria-observabilidad -f infra/observability/compose.yaml --env-file infra/observability/observability.env up -d --wait
pnpm observability:setup          # organización restringida, su fuente, su panel y dos usuarios de ensayo
pnpm infra:check && pnpm db:migrate
# En .env pon METRICS_EXPORT_ENABLED=true (o expórtala solo para este comando)
pnpm telemetry:run --synthetic    # datos inventados para ver los paneles
pnpm telemetry:run                # solo los despliegues locales registrados
pnpm exec tsx scripts/telemetry/verify.ts   # comprueba paneles, permisos y alertas
```

| Qué | Dónde |
|---|---|
| Grafana | http://127.0.0.1:3300 (`admin`, `equipo-lectura` o `responsable-aporte`; contraseñas en `observability.env`) |
| Correos de alerta | http://127.0.0.1:3301 |
| Colector OTLP | `127.0.0.1:4318` |

Para apagar: el mismo comando de Compose con `down` (añade `-v` solo si quieres borrar los datos).

La recogida real de GitHub y Sonar está apagada hasta que el equipo apruebe `decisions/metrics-privacy.md`.
