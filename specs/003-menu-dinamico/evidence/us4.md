# Evidencia — US4: Gestionar la disponibilidad del día (Spec #3)

**Fecha:** 2026-11-29 · **Rama:** `feature/spec-3` · **Entorno:** local con Docker (PostgreSQL 17, Redis 8, RabbitMQ 4, Mailpit).

## Alcance verificado

- **Backend e integración (T023–T024 — `tests/integration/catalogo-us4.int.spec.ts`: 1/1):**
  - `GET /api/personal/catalogo/disponibilidad` y `PATCH /api/personal/catalogo/productos/:id/disponibilidad` con `@Access({ roles: ['personal', 'admin'] })` (MFA obligatorio).
  - Personal marca un producto como agotado → se refleja en `/api/catalogo/menu` (`disponible: false`, `Agotado — no disponible`) en `< 10 s` tras invalidación versionada en Redis.
  - Personal recibe `403` (con evento `acceso_denegado` registrado en `identity.evento_seguridad`) al intentar modificar precios en `/api/admin/catalogo/productos/:id`, y `400` al intentar inyectar `precioCentavos` en la ruta de disponibilidad (esquema `.strict()`).
  - Puerto `DescuentoExistencias.descontarPorVenta`: al descontar existencias hasta `0`, el producto pasa automáticamente a `agotado`, registra auditoría (`actor_rol = 'sistema'`), escribe `catalogo.producto_agotado` en `outbox_catalogo` e invalida caché.
- **Puente, pantalla `/disponibilidad` y E2E + axe AAA (T025–T027):**
  - Puente same-origin `apps/web/src/app/api/personal/catalogo/[...ruta]/route.ts`.
  - Panel `/disponibilidad` sin controles de precio ni contenido (`apps/web/src/app/(personal)/disponibilidad/panel.spec.tsx`: 1/1).
  - E2E en Chromium real (`tests/e2e/catalogo-us4.spec.ts`: 1/1 en 4.6 s): acceso personal + MFA, **0 violaciones axe WCAG 2.2 AAA**, marcar agotado, reflejo inmediato en `/menu` en `< 10 s` y bloqueo al intentar acceder a `/catalogo`.

## No evaluable en este spec

- **US4.2 / FR-008 (descuento automático disparado por ventas reales):** el módulo Pedidos corresponde al **Spec #6** y aún no existe. Aquí se deja implementado y probado el puerto `DescuentoExistencias` mediante invocación directa en integración; el disparo desde una venta real queda **no evaluable hasta el Spec #6**.
