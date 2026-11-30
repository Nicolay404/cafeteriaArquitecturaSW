# Contrato HTTP e interfaces — Catálogo (Spec #3)

Prefijo `/api`. JSON en cuerpo y respuestas (salvo subida y lectura binaria de imágenes). Cookie de sesión `sid` (`HttpOnly; Secure; SameSite=Lax`) y cabecera `X-CSRF-Token` en todas las mutaciones autenticadas. Errores con forma uniforme `{ "codigo": "...", "mensaje": "...", "campos": [{ "campo": "...", "mensaje": "..." }] }` donde `mensaje` indica cómo corregir.

Todo el conjunto está detrás del flag técnico `catalogo-habilitado` (`404` si está apagado).

## 1. Catálogo público (US1)

| Método y ruta | Rol | Cuerpo / respuesta | Notas |
|---|---|---|---|
| `GET /api/catalogo/menu` | público | Query opcional: `categoria`, `excluirAlergenos` (lista separada por comas). Respuesta `200`: `{ generadoEn, zonaHoraria, moneda, menusVigentes, proximosMenus, categorias, alergenosDisponibles }` | `Cache-Control: public, max-age=5, stale-while-revalidate=5`. Evalúa horarios en hora local; deduplica productos repetidos por categoría si dos menús se solapan; productos agotados vienen marcados con `disponible: false` y texto de estado. |
| `GET /api/catalogo/imagenes/:nombre` | público | Binario de imagen (`image/jpeg`, `image/png` o `image/webp`) | Valida patrón `^[0-9a-f-]{36}\.(jpg\|png\|webp)$`. Cabeceras: `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'`, `Cache-Control: public, max-age=31536000, immutable`. |

## 2. Administración del catálogo (US2 y US3)

Todas las rutas exigen `@Access({ roles: ['admin'] })` (MFA verificado en servidor) y `Cache-Control: no-store`. Un usuario con rol `personal` recibe `403` y genera evento `acceso_denegado`.

| Método y ruta | Cuerpo / respuesta | Notas |
|---|---|---|
| `GET /api/admin/catalogo/menus` | → `200 { menus: [...] }` | Lista todos los menús (borradores, publicados y retirados) con su versión actual y `revision`. |
| `POST /api/admin/catalogo/menus` | `{ nombre, descripcion, horarios? }` → `201 { menu }` | Crea un menú en estado `borrador`, invisible para clientes. Registra auditoría. |
| `GET /api/admin/catalogo/menus/:id` | → `200 { menu, horarios, categorias, productos }` | Detalle completo editable con `revision` actual. |
| `PATCH /api/admin/catalogo/menus/:id` | `{ revisionEsperada, nombre?, descripcion?, horarios? }` → `200 { menu }` | `409 conflicto_edicion` si `revisionEsperada` no coincide (FR-011). |
| `GET /api/admin/catalogo/menus/:id/previsualizacion` | → `200` (misma forma que `/api/catalogo/menu` proyectada para este menú) | Permite al administrador ver el borrador tal como lo verá el cliente (US2.4), más avisos si faltan datos para publicar. |
| `POST /api/admin/catalogo/menus/:id/publicar` | `{ revisionEsperada }` → `200 { menu, version }` | Bloquea con `422 publicacion_incompleta` y lista de `campos`/productos faltantes si alguno carece de imagen, texto alternativo o declaración de alérgenos (FR-004). Crea versión inmutable, registra auditoría, escribe outbox e invalida caché (< 10 s). |
| `POST /api/admin/catalogo/menus/:id/retirar` | `{ revisionEsperada }` → `200 { menu }` | Pasa a `retirado`, registra auditoría, escribe outbox e invalida caché. |
| `GET /api/admin/catalogo/menus/:id/versiones` | → `200 { versiones: [{ id, numero, publicadaPor, publicadaEn, restauradaDesdeVersion, resumenCambios }] }` | Historial ordenado de la versión más reciente a la más antigua (US3.4). |
| `POST /api/admin/catalogo/menus/:id/versiones/:numero/restaurar` | `{ revisionEsperada }` → `200 { menu, version }` | Restaura la instantánea de `:numero`, crea una **nueva versión** inmutable (`restauradaDesdeVersion = numero`), registra auditoría e invalida caché (US3.3). |
| `POST /api/admin/catalogo/menus/:id/categorias` | `{ nombre, orden?, revisionEsperada }` → `201 { categoria, menuRevision }` | Añade categoría al menú. |
| `PATCH /api/admin/catalogo/categorias/:id` | `{ nombre?, orden?, revisionEsperada }` → `200 { categoria, menuRevision }` | Edita categoría. |
| `DELETE /api/admin/catalogo/categorias/:id` | `{ revisionEsperada }` → `204` | Solo si no tiene productos asignados (`409 categoria_con_productos`). |
| `POST /api/admin/catalogo/menus/:id/productos` | `{ categoriaId, nombre, descripcion, precioCentavos, imagenId?, textoAlternativo?, alergenos?, disponibilidad?, existencias?, orden? }` → `201 { producto }` | Permite guardar en borrador con `imagenId`/`textoAlternativo`/`alergenos` pendientes; publicar lo validará. |
| `PATCH /api/admin/catalogo/productos/:id` | `{ revisionEsperada, categoriaId?, nombre?, descripcion?, precioCentavos?, imagenId?, textoAlternativo?, alergenos?, orden? }` → `200 { producto }` | `409 conflicto_edicion` si `revisionEsperada` no coincide. Si cambia `precioCentavos`, registra acción `cambiar_precio` en auditoría. |
| `DELETE /api/admin/catalogo/productos/:id` | `{ revisionEsperada }` → `204` | Elimina el producto del borrador editable (las versiones pasadas ya publicadas permanecen intactas). |
| `POST /api/admin/catalogo/imagenes` | Binario con `Content-Type: image/jpeg \| image/png \| image/webp` (≤ 2 MiB) → `201 { id, nombreArchivo, tipoMime, tamanoBytes, url }` | Valida *magic bytes* reales y tamaño; nombre UUID generado en servidor. `400 imagen_invalida` o `413 archivo_demasiado_grande`. |
| `GET /api/admin/catalogo/auditoria` | Query opcional: `entidad`, `entidadId`, `limite` → `200 { registros: [...] }` | Registro de auditoría inmutable (FR-012), más reciente primero. |

## 3. Disponibilidad del día — Personal y Administradores (US4)

Exige `@Access({ roles: ['personal', 'admin'] })` (MFA verificado) y `Cache-Control: no-store`. No expone campos de precio ni contenido.

| Método y ruta | Cuerpo / respuesta | Notas |
|---|---|---|
| `GET /api/personal/catalogo/disponibilidad` | → `200 { productos: [{ id, menuId, menuNombre, categoriaNombre, nombre, disponibilidad, existencias, revision }] }` | Lista los productos de menús publicados para gestión rápida de la jornada. |
| `PATCH /api/personal/catalogo/productos/:id/disponibilidad` | `{ disponibilidad, existencias?, revisionEsperada? }` → `200 { producto }` | Solo admite `disponibilidad` (`disponible`/`agotado`) y `existencias` (`integer >= 0 | null`). Rechaza campos extra (`strict()`) para reforzar FR-009. Si `existencias === 0`, fuerza `disponibilidad = 'agotado'`. Registra auditoría e invalida caché al instante. |

## 4. Interfaces entre módulos (no HTTP, en `apps/api/src/modules/catalogo/index.ts`)

- **`ConsultaCatalogo`** (Catálogo → Carrito / Promociones / Pedidos):
  - `obtenerProductoPublicado(productoId: string): Promise<ProductoPublicado | null>` — devuelve datos de la versión publicada vigente (incluyendo `menuVersionId`, `numeroVersion`, `nombre`, `descripcion`, `precioCentavos`, `disponible`, `existencias`).
  - `obtenerVersion(menuId: string, numero: number): Promise<VersionInmutable | null>` — devuelve la instantánea inmutable de una versión histórica.
- **`DescuentoExistencias`** (Catálogo → Pedidos, Spec #6):
  - `descontarPorVenta(items: ReadonlyArray<{ productoId: string; cantidad: number }>, pedidoId: string): Promise<ResultadoDescuento>` — descuenta existencias atómicamente en transacción; si algún producto llega a `0`, lo marca `agotado`, escribe `catalogo.producto_agotado` en outbox e invalida caché.
- **Eventos en `catalog.outbox_catalogo`:** `catalogo.menu_publicado`, `catalogo.menu_retirado`, `catalogo.disponibilidad_cambiada`, `catalogo.producto_agotado`.
