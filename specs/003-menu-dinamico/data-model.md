# Modelo de datos — Spec #3: Menú dinámico

Un único esquema PostgreSQL propiedad exclusiva del módulo Catálogo: **`catalog`** (migración expansiva `proyecto/infra/migrations/020_catalog.sql`, bloque reservado `020`–`029`). Ningún otro módulo lee ni escribe estas tablas; las referencias a cuentas de administradores o personal se guardan solo como UUID (`cuenta_id`) sin claves foráneas entre esquemas (Constitución V).

## Esquema `catalog` (módulo Catálogo)

| Tabla | Campos principales | Notas |
|---|---|---|
| `menu` | `id` (uuid PK), `nombre` (text, 1–120), `descripcion` (text, ≤ 500), `estado` (`borrador`/`publicado`/`retirado`), `version_actual_id` (uuid, FK diferida/nullable a `menu_version`), `revision` (int, default 1), `creado_por` (uuid), `creado_en`, `actualizado_en` | Un menú nuevo nace en `borrador` (`version_actual_id IS NULL`) y es invisible para clientes. `revision` implementa bloqueo optimista (FR-011). |
| `menu_horario` | `id` (uuid PK), `menu_id` (uuid FK `menu` ON DELETE CASCADE), `dia_semana` (smallint, 1=lunes..7=domingo), `hora_inicio` (time), `hora_fin` (time) | CHECK `hora_inicio < hora_fin`. Sin filas = disponible todo el día mientras el menú esté publicado. Interpretado siempre en la zona horaria local de la cafetería. |
| `categoria` | `id` (uuid PK), `menu_id` (uuid FK `menu` ON DELETE CASCADE), `nombre` (text, 1–80), `orden` (int, default 0), `creada_en`, `actualizada_en` | `UNIQUE (menu_id, lower(nombre))` para evitar categorías duplicadas dentro del mismo menú. |
| `imagen` | `id` (uuid PK), `nombre_archivo` (text UNIQUE), `tipo_mime` (`image/jpeg`/`image/png`/`image/webp`), `tamano_bytes` (int, 1..2097152), `sha256` (text), `contenido` (bytea NOT NULL), `subida_por` (uuid), `creada_en` | `nombre_archivo` generado en servidor (`<uuid>.<ext>`). `contenido` (máx. 2 MiB) solo se lee desde `AlmacenImagenes.leer()`, nunca en consultas del menú. |
| `producto` | `id` (uuid PK), `menu_id` (uuid FK `menu` ON DELETE CASCADE), `categoria_id` (uuid FK `categoria` ON DELETE RESTRICT), `nombre` (text, 1–120), `descripcion` (text, ≤ 600), `precio_centavos` (int CHECK >= 0), `imagen_id` (uuid FK `imagen`, nullable en borrador), `texto_alternativo` (text, nullable en borrador, ≤ 300), `alergenos` (text[] nullable; `NULL` = sin informar, `{}` = sin alérgenos), `disponibilidad` (`disponible`/`agotado`), `existencias` (int nullable CHECK >= 0), `orden` (int, default 0), `revision` (int, default 1), `creado_en`, `actualizado_en` | CHECK `(existencias IS NULL OR existencias > 0 OR disponibilidad = 'agotado')`. Montos siempre en enteros de centavos (Constitución VI). Publicar exige `imagen_id IS NOT NULL`, `trim(texto_alternativo) <> ''` y `alergenos IS NOT NULL` (FR-004). |
| `menu_version` | `id` (uuid PK), `menu_id` (uuid FK `menu` ON DELETE RESTRICT), `numero` (int CHECK > 0), `instantanea` (jsonb NOT NULL), `resumen_cambios` (jsonb NOT NULL), `publicada_por` (uuid NOT NULL), `publicada_en` (timestamptz NOT NULL DEFAULT now()), `restaurada_desde_version` (int nullable) | `UNIQUE (menu_id, numero)`. **Solo inserción** mediante trigger `BEFORE UPDATE OR DELETE` (FR-005). |
| `auditoria` | `id` (uuid PK), `entidad` (`menu`/`categoria`/`producto`/`version`/`imagen`), `entidad_id` (uuid NOT NULL), `accion` (`crear`/`editar`/`eliminar`/`publicar`/`retirar`/`restaurar`/`cambiar_precio`/`cambiar_disponibilidad`/`cambiar_existencias`/`subir_imagen`), `actor_id` (uuid NOT NULL), `actor_rol` (`admin`/`personal`/`sistema`), `antes` (jsonb), `despues` (jsonb), `creado_en` (timestamptz NOT NULL DEFAULT now()) | **Solo inserción** mediante trigger `BEFORE UPDATE OR DELETE` (FR-012). |
| `outbox_catalogo` | `id` (uuid PK), `tipo` (text NOT NULL), `carga` (jsonb NOT NULL), `creado_en` (timestamptz NOT NULL DEFAULT now()), `publicado_en` (timestamptz) | Índice parcial en `WHERE publicado_en IS NULL`. Eventos: `catalogo.menu_publicado`, `catalogo.menu_retirado`, `catalogo.disponibilidad_cambiada`, `catalogo.producto_agotado`. |

## Estructura de `menu_version.instantanea` (JSONB inmutable)

```json
{
  "menuId": "uuid",
  "nombre": "Desayunos",
  "descripcion": "Opciones de la mañana",
  "horarios": [{ "diaSemana": 1, "horaInicio": "07:00", "horaFin": "11:00" }],
  "categorias": [
    {
      "id": "uuid",
      "nombre": "Bebidas calientes",
      "orden": 0,
      "productos": [
        {
          "id": "uuid",
          "nombre": "Café filtrado [Ensayo]",
          "descripcion": "Taza de ensayo",
          "precioCentavos": 250,
          "imagenNombre": "uuid.webp",
          "textoAlternativo": "Taza de cerámica con café filtrado",
          "alergenos": [],
          "orden": 0
        }
      ]
    }
  ]
}
```

## Estructura de `menu_version.resumen_cambios` (JSONB)

```json
{
  "tipo": "publicacion_inicial | actualizacion | restauracion",
  "restauradaDesdeVersion": null,
  "cambios": [
    { "entidad": "producto", "id": "uuid", "nombre": "Café filtrado", "campo": "precioCentavos", "antes": 250, "despues": 275 }
  ]
}
```

## Lista cerrada de alérgenos (pendiente de validar por el equipo)

> Nota: lista base de 9 grupos frecuentes; no se atribuye a ninguna norma específica hasta que el equipo verifique la normativa aplicable.

| Código | Etiqueta en interfaz |
|---|---|
| `gluten` | Gluten (cereales) |
| `crustaceos` | Crustáceos |
| `huevos` | Huevos |
| `pescado` | Pescado |
| `mani` | Maní (cacahuate) |
| `soya` | Soya |
| `leche` | Leche y lácteos |
| `frutos_secos` | Frutos secos |
| `sulfitos` | Sulfitos |

## Validaciones y transiciones de estado

- **`menu.estado`:**
  - `borrador → publicado`: permitido solo si el menú tiene al menos una categoría/producto válido y **todos** los productos del menú tienen imagen, `texto_alternativo` no vacío y `alergenos !== null` (FR-004). Crea una nueva `menu_version` y actualiza `version_actual_id`.
  - `publicado → publicado` (nueva publicación tras editar): valida nuevamente todos los productos, crea `menu_version` con `numero + 1` y actualiza `version_actual_id`.
  - `publicado → retirado`: deja de mostrarse en la tienda pública, invalida caché y emite `catalogo.menu_retirado`.
  - `retirado → publicado`: vuelve a publicar creando una nueva versión (o restaurando una versión previa).
- **`producto.existencias` y `producto.disponibilidad`:**
  - Si `existencias` llega a `0` (por ajuste manual o por `DescuentoExistencias`), `disponibilidad` pasa automáticamente a `agotado`.
  - Si `existencias` es `null`, el producto se gestiona únicamente con `disponible` / `agotado` (Supuesto de `spec.md`).
  - No se permite marcar `disponible` un producto con `existencias === 0` sin reponer existencias (`> 0` o `null`).
- **Concurrencia (FR-011):** toda modificación de menú o producto requiere `revisionEsperada`; si no coincide con `revision`, falla con `409 Conflict`.

## Datos en Redis (caché versionada)

- Contador de versión: `<prefijo>:catalogo:version` (entero incremental vía `INCR`).
- Clave de datos: `<prefijo>:catalogo:publico:v<version>` → JSON con la lista de menús publicados (su última `instantanea` inmutable) + mapa `disponibilidadPorProducto` (`{ disponibilidad, existencias }`).
- TTL: 60 s (respaldo).
- Invalidación segura ante carreras: tras confirmar cada publicación, retiro, restauración o cambio de disponibilidad/existencias se ejecuta `INCR <prefijo>:catalogo:version`. Cualquier lectura lenta en curso que todavía guarde bajo `vN` no afecta a las nuevas lecturas en `v(N+1)`. Si Redis falla, la lectura cae a PostgreSQL.

## Impacto en el inventario LOPDP (Constitución III)

El módulo Catálogo **no almacena datos personales (PII)** de clientes ni de personal. Solo referencia `cuenta_id` (UUID opaco) en `creado_por`, `publicada_por`, `subida_por` y `actor_id` para auditoría interna. No requiere entradas nuevas en el inventario de PII del cliente.
