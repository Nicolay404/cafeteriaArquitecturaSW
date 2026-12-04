# Contrato: endpoints de administración de promociones

Todos requieren rol `admin` con MFA verificado en el servidor (`@Access` de Identidad) y la
cabecera `x-csrf-token` en los métodos que cambian datos. Están detrás del flag
`promociones-habilitado` (apagado por defecto; `deps.isEnabled`, registrado en T027): si está
apagado, todas las rutas responden 404 y el carrito cotiza a precio base, sin promociones ni
cupones. Los tipos compartidos están
en `packages/contracts/src/promociones.ts`.

| Método y ruta | Uso | Respuestas |
|---|---|---|
| `GET /api/admin/promociones?estado=&etiqueta=` | Listar | 200 `PromocionHttp[]`; 400 si `estado` no es válido |
| `POST /api/admin/promociones` | Crear (FR-001) | 201 `PromocionHttp`; 400 `datos_invalidos` con `campos[]` (US1.4); 409 `cupon_duplicado` |
| `GET /api/admin/promociones/:id` | Detalle con historial de cambios | 200 `{ promocion, historial }`; 404 |
| `PUT /api/admin/promociones/:id` | Editar; el cuerpo lleva `revisionEsperada` | 200; 409 `conflicto_version` si otra persona la cambió, `promocion_archivada`, `cupon_duplicado`; 400 |
| `POST /api/admin/promociones/:id/pausar` · `/reanudar` · `/archivar` | Transiciones de estado; cuerpo `{ revisionEsperada }` | 201 `PromocionHttp`; 409 `transicion_no_permitida` o `conflicto_version` |
| `POST /api/admin/promociones/simular` | Simular un carrito en un instante futuro (FR-013) | 201 `CotizacionHttp`; no consume cupones |

Los errores siguen el formato de Identidad: `{ codigo, mensaje, campos?: [{ campo, mensaje }] }`.
Las fechas se envían en hora local de la cafetería (`YYYY-MM-DDTHH:mm`) y se convierten a UTC en el
servidor; las respuestas incluyen ambas (`inicio`/`fin` en UTC e `inicioLocal`/`finLocal`). Cada
cambio inserta una fila en `promotions.promotion_changes` (FR-014).

La web llega a estas rutas por un proxy del mismo origen
(`apps/web/src/app/api/admin/promociones/[[...ruta]]/route.ts`) con una lista cerrada de rutas y
métodos.

Para clientes no se expone un endpoint propio: la tienda (spec 3) y el carrito (spec 4) obtienen
precios con descuento a través de `PromocionesApi.cotizar()`.
