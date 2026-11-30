# Evidencia — US3: Modificar un menú publicado sin afectar pedidos (Spec #3)

**Fecha:** 2026-11-29 · **Rama:** `feature/spec-3` · **Entorno:** local con Docker (PostgreSQL 17, Redis 8, RabbitMQ 4, Mailpit).

## Alcance verificado

- **Integración (T019–T020 — `tests/integration/catalogo-us3.int.spec.ts`: 1/1):**
  - Cambiar el precio de un producto publicado y republicar crea versión `v2` inmutable (`375` centavos) reflejada en `/api/catalogo/menu`, mientras `ConsultaCatalogo.obtenerVersion(menuId, 1)` conserva intacta la instantánea original (`250` centavos y descripción original).
  - Detección de ediciones concurrentes (FR-011): un segundo administrador que guarda con `revisionEsperada` obsoleta recibe `409 conflicto_edicion` sin sobrescribir.
  - Historial `GET /api/admin/catalogo/menus/:id/versiones` devuelve autor, fecha y `resumenCambios` con el diff de `precioCentavos`.
  - Restaurar `v1` crea la versión inmutable `v3` (`restauradaDesdeVersion = 1`) y devuelve la tienda al precio original.
  - Auditoría inmutable (`GET /api/admin/catalogo/auditoria`) registra `cambiar_precio`, `publicar` y `restaurar`.
- **Interfaz y E2E + axe AAA (T021–T022 — `tests/e2e/catalogo-us3.spec.ts`: 1/1 en 5.7 s):**
  - Flujo completo en Chromium: publicar v1 (`$2,50`) → cambiar precio a `$3,75` y publicar v2 → restaurar v1 desde el historial con `ConfirmDialog` creando v3 → verificar `$2,50` en `/menu`, con **0 violaciones axe WCAG 2.2 AAA**.

## No evaluable en este spec

- **US3.2 / SC-004 (persistencia real en un pedido ya creado):** el módulo Pedidos corresponde al **Spec #6** y aún no existe. Aquí se deja implementado y probado el puerto `ConsultaCatalogo` (`obtenerProductoPublicado` y `obtenerVersion`) sobre versiones inmutables; la comprobación contra un pedido real queda **no evaluable hasta el Spec #6**.
