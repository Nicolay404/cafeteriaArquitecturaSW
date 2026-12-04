# Demo en la nube con planes gratuitos

**Fecha:** 2026-12-04 · **Estado:** decidida por el líder (Nicolay); pendiente de revisión del equipo.

Se publica una demostración (no producción) con la web en Vercel y la API en Render. Amplía y
sustituye, solo para la demo, a `alcance-local.md`.

## Diferencias con el plan

- API y worker comparten un contenedor: no hay workers gratuitos.
- RabbitMQ en CloudAMQP, no privado en Render.
- PostgreSQL en Supabase (plan gratuito) y no en Render, cuya base gratuita caduca a los 30 días.
  `DATABASE_URL` es la del *Session pooler* con `?uselibpqcompat=true&sslmode=require`: la conexión
  va cifrada, pero no se verifica el certificado del servidor. La *Data API* de Supabase queda
  desactivada.
- La base se prepara al arrancar el contenedor (`RENDER_DEMO_BOOTSTRAP=true`).
- Sin correo: se entra con cuentas de demo ya confirmadas.
- Pagos simulados.

## No demostrado

Previews, staging, rollback, disponibilidad sin interrupción, métricas en la nube y correo. Las
tareas correspondientes siguen abiertas. El servicio gratuito se duerme sin tráfico y Supabase pausa
el proyecto tras una semana sin uso.
