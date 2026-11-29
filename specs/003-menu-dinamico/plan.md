# Plan — Spec #3: Menú dinámico

**Rama:** `feature/spec-3` (desde `origin/main` en `e82498f`) · **Fecha:** 2026-11-29 · **Estado:** aprobado por el líder el 2026-11-29 (IVA y lista de alérgenos pendientes de confirmar por el equipo).

Entrada: [spec.md](spec.md), sin modificar. Fuentes: `.specify/memory/constitution.md` v1.0.0 (prevalece), `promtp.md` §RF-02 y §5, `ROADMAP.md` Fase 2, `AGENTS.md` y la referencia de `specs/002-identidad-clientes/`. Complementan el diseño [research.md](research.md), [data-model.md](data-model.md) y [contracts/catalogo.md](contracts/catalogo.md).

## 1. Resumen

Un módulo de dominio en el monolito NestJS — **Catálogo** (`proyecto/apps/api/src/modules/catalogo/`, esquema PostgreSQL `catalog`, caché en Redis) — y las vistas correspondientes en Next.js (`proyecto/apps/web/`): tienda pública del menú (`/menu`), panel de administración del catálogo (`/admin/catalogo`) y gestión rápida de disponibilidad del día para el personal (`/personal/disponibilidad`). Todo se desarrolla y verifica **en local con Docker** (`specs/001-plataforma-entrega/decisions/alcance-local.md`): Postgres, Redis y RabbitMQ reales; sin nube ni cuentas de pago.

**Fuera de alcance (spec):** varias sucursales, multilenguaje, promociones y descuentos (Spec #5) y el flujo real de carrito/pedidos (Specs #4 y #6).

**Dependencias con Spec #6 (Pedidos) — marcadas como «no evaluable» hasta entonces:**
- **US3.2 / SC-004** (un pedido ya creado conserva precio y descripción originales al cambiar el menú): el módulo Catálogo expone versiones inmutables y el puerto `ConsultaCatalogo` para que Pedidos guarde la copia inmutable; la persistencia real en un pedido queda *no evaluable hasta el Spec #6*.
- **US4.2 / FR-008** (descuento automático de existencias por ventas confirmadas hasta pasar a agotado): el módulo Catálogo implementa y prueba el puerto `DescuentoExistencias` con un doble/invocación directa en integración; el descuento disparado por una venta real queda *no evaluable hasta el Spec #6*.

## 2. Contexto técnico

| Aspecto | Decisión |
|---|---|
| Lenguaje | TypeScript (Node 24, sin Python). |
| API | NestJS 12 en `proyecto/apps/api/src/modules/catalogo/` (cableado desde `composition/app.ts`). |
| Dependencias externas | **0 dependencias nuevas.** Validación de imágenes por *magic bytes* en TypeScript puro, subida binaria acotada sin `multer`, evaluación de horarios con `Intl.DateTimeFormat` nativo. |
| Almacenamiento | PostgreSQL 17 (esquema `catalog`, migraciones expansivas bloque `020`–`029`, SQL parametrizado) + Redis 8 para caché de lectura pública e invalidación inmediata. |
| Imágenes | Puerto `AlmacenImagenes` respaldado por columna `bytea` en `catalog.imagen` (PostgreSQL, máximo 2 MiB), validación de firma binaria (JPEG/PNG/WebP), nombre UUID generado en servidor, cabeceras `nosniff`, `CSP` e `immutable` y texto alternativo obligatorio antes de publicar. Los bytes nunca se cargan en las consultas del menú. |
| Dinero | USD en enteros de centavos (`precio_centavos >= 0`), nunca coma flotante (Constitución VI); formato con `Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' })`. Precios finales con IVA incluido, sin desglose en este spec (pendiente de confirmar por el equipo). |
| Concurrencia | Bloqueo optimista (`revision` incremental en menús y productos) con `409 Conflict` para detectar ediciones simultáneas (FR-011). |
| Autorización | `@Access()` global de `identidad/index.ts` comprobado en servidor: público (lectura), `personal`/`admin` + MFA (disponibilidad y existencias), `admin` + MFA (gestión completa de menús, categorías, productos, imágenes, publicación y restauración). |
| Auditoría y versiones | Tablas inmutables (`BEFORE UPDATE OR DELETE` bloqueado por trigger) para `catalog.menu_version` y `catalog.auditoria`, más `catalog.outbox_catalogo` en la misma transacción. |
| Web | Next.js 16 en `proyecto/apps/web/` reutilizando `packages/ui` y el sistema visual aprobado en Spec #2 (`specs/002-identidad-clientes/decisions/visual-direction.md`), con puente same-origin web→API. |
| Pruebas | Vitest (unitarias, TDD en precios/horarios/versiones/imágenes/concurrencia), Jest + Testcontainers (Postgres + Redis reales), Playwright + axe (E2E y WCAG AAA). |
| Rendimiento | Lectura pública desde caché Redis con clave versionada (`v<epoch>`) para evitar escrituras obsoletas en carreras lectura/escritura (meta p95 < 300 ms, SC-001 < 1 s); incremento atómico de versión al publicar o cambiar disponibilidad (SC-002 < 10 s); degradación segura a PostgreSQL si Redis falla. |

## 3. Constitution Check

- [x] **I. Accesibilidad AAA:** contraste ≥ 7:1 reutilizando tokens medidos de `packages/ui/src/ui.css`, navegación por teclado y foco visible, objetivos táctiles ≥ 44×44 px, sin desborde horizontal a 320 px, `prefers-reduced-motion`, disponibilidad indicada siempre con texto explícito (nunca solo con color), filtros de categorías y alérgenos accesibles, mensajes de error con instrucciones de corrección. Verificación con axe y prueba manual de teclado.
- [x] **II. Seguridad:** permisos comprobados en el servidor por operación (`@Access`), personal bloqueado para cambiar precios o contenidos (`403` + evento de seguridad), MFA obligatorio para `personal` y `admin`, CSRF en todas las mutaciones autenticadas, validación de tipo real por *magic bytes* y límite de tamaño en imágenes, nombre de archivo generado en servidor, cabeceras `X-Content-Type-Options: nosniff` y `Content-Security-Policy: default-src 'none'` al servir imágenes.
- [x] **III. LOPDP:** el esquema `catalog` no guarda PII; las referencias a autores de publicaciones o auditoría son únicamente UUIDs de cuenta (`cuenta_id` de Identidad). Sin fuentes ni CDNs externos.
- [x] **IV. Escalabilidad y consistencia:** API sin estado; caché compartida en Redis con invalidación activa; publicación, auditoría y evento `outbox_catalogo` en la misma transacción; versiones inmutables para que Pedidos (Spec #6) conserve el precio y descripción al comprar.
- [x] **V. Límites de dominio:** el módulo vive en `apps/api/src/modules/catalogo/` y es dueño exclusivo del esquema `catalog`. Solo importa `identidad` a través de `../identidad/index.js` (`Access`, `AuthError`, `AuthErrorFilter`, `GuardedRequest`, `parse`). No lee ni escribe tablas de otros módulos. Verificado automáticamente por `eslint-plugin-boundaries`.
- [x] **VI. Calidad:** TDD en reglas de precios/centavos, horarios y zonas horarias, bloqueo de publicación (alérgenos y texto alternativo), versionado/diff, bloqueo optimista y validación de imágenes. Pruebas unitarias, integración con Testcontainers y E2E con axe. Cobertura ≥ 80 % del código nuevo y duplicación < 3 % (SonarQube).
- [x] **VII. Reversibilidad:** migraciones expansivas `020`–`029` sin editar las existentes; todo tras el flag técnico `catalogo-habilitado` (404 si está apagado); commits atómicos Conventional Commits con alcance (`catalogo`, `contratos`, `web`, `ui`, `docs`), sin coautor ni atribución a IA.
- [x] **Plataforma:** TypeScript sin Python; todo en local con Docker.

Sin violaciones que justificar. Sin dependencias nuevas.

## 4. Estructura

```text
specs/003-menu-dinamico/
  spec.md, plan.md, research.md, data-model.md, tasks.md
  contracts/catalogo.md
  evidence/{us1.md, us2.md, us3.md, us4.md, cierre.md}

proyecto/
  infra/migrations/020_catalog.sql                # esquema catalog (expansiva)
  packages/contracts/src/catalogo.ts              # esquemas zod, tipos, alérgenos
  packages/ui/src/                                # extensiones reutilizables si hacen falta
  apps/api/src/modules/catalogo/
    index.ts                                      # interfaz pública del módulo y puertos
    catalogo.module.ts                            # buildCatalogoModule(deps)
    catalogo.deps.ts                              # contrato de dependencias e interruptor
    ports.ts                                      # ConsultaCatalogo, DescuentoExistencias, AlmacenImagenes
    horarios.ts                                   # lógica pura de franjas horarias y próximo horario
    imagen-validador.ts                           # magic bytes, tamaño, extensión segura
    version-diff.ts                               # construcción de instantánea inmutable y diff
    catalogo.cache.ts                             # caché Redis + invalidación inmediata
    catalogo.repository.ts                        # acceso SQL parametrizado al esquema catalog
    catalogo.service.ts                           # casos de uso de lectura pública y administración
    disponibilidad.service.ts                     # cambios de disponibilidad/existencias (personal)
    imagenes.service.ts                           # subida y lectura segura de imágenes
    catalogo-publico.controller.ts                # GET /api/catalogo/menu, /imagenes/:nombre
    catalogo-admin.controller.ts                  # /api/admin/catalogo/* (admin + MFA)
    catalogo-personal.controller.ts               # /api/personal/catalogo/* (personal/admin + MFA)
  apps/web/src/
    server/catalogo-proxy.ts                      # puente same-origin (JSON y binario acotado)
    app/api/catalogo/[...ruta]/route.ts           # proxy público
    app/api/admin/catalogo/[...ruta]/route.ts     # proxy admin
    app/api/personal/catalogo/[...ruta]/route.ts  # proxy personal
    app/(tienda)/menu/                            # US1: vista pública del menú (SSR + filtros)
    app/(admin)/catalogo/                         # US2 y US3: borradores, publicación, versiones, auditoría
    app/(personal)/disponibilidad/                # US4: disponibilidad del día y existencias
  tests/
    unit/catalogo-*.spec.ts
    integration/catalogo-*.int.spec.ts
    e2e/catalogo-*.spec.ts
```

## 5. Fases (alimentan `tasks.md`)

1. **Preparación y cimientos:** flag `catalogo-habilitada` (`catalogo-habilitado`), contratos compartidos (`packages/contracts/src/catalogo.ts`), migración `020_catalog.sql`, lógica pura con TDD (horarios, validación de imágenes, diff de versiones), caché Redis e interfaces públicas (`index.ts`).
2. **US1 (P1) — Consultar el menú:** lectura pública con proyección de horarios, deduplicación por solapamiento, filtros de categoría y alérgenos a excluir, servicio de imágenes seguras, pantalla `/menu` AAA y E2E + axe.
3. **US2 (P1) — Crear y publicar un menú:** CRUD de menús en borrador, categorías, productos y horarios, subida de imágenes, validación bloqueante de texto alternativo y alérgenos, previsualización de borrador, publicación atómica con invalidación de caché (< 10 s), pantalla `/admin/catalogo` y E2E + axe.
4. **US3 (P1) — Modificar un menú publicado sin afectar pedidos:** bloqueo optimista (`409` en ediciones simultáneas), nuevas versiones inmutables al publicar cambios, historial con autor/fecha/diff, restauración de versión anterior, auditoría inmutable, puerto `ConsultaCatalogo` probado con doble y E2E + axe.
5. **US4 (P2) — Gestionar la disponibilidad del día:** endpoints de personal (`disponible`/`agotado` y existencias), denegación en servidor (`403`) si personal intenta cambiar precios o contenidos, puerto `DescuentoExistencias` con paso automático a `agotado` al llegar a 0, pantalla `/personal/disponibilidad` y E2E + axe.
6. **Cierre transversal:** verificación completa (`lint`, `format:check`, `typecheck`, `build`, `test:unit`, `test:integration`, `coverage:merge`, `test:e2e`, `verify-commits`), revisión de cobertura ≥ 80 % y duplicación < 3 %, y registro de evidencia final en `specs/003-menu-dinamico/evidence/cierre.md`.

## 6. Decisiones confirmadas (2026-11-29) y pendientes del equipo

- **Moneda (confirmada):** `USD` en enteros de centavos; formato en interfaz con `Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' })`, igual que en el Spec #2.
- **Impuestos / IVA (aprobado para Spec #3; pendiente de confirmar por el equipo):** precios finales con IVA incluido, sin desglose en este spec.
- **Zona horaria (confirmada):** `America/Guayaquil` por defecto, configurable mediante `CAFE_TIMEZONE`.
- **Almacenamiento de imágenes (confirmada — Opción B):** `bytea` en PostgreSQL (máximo 2 MiB) detrás del puerto `AlmacenImagenes`, porque el despliegue futuro no garantiza disco persistente ni compartido entre instancias. Los bytes no se cargan en las consultas del menú.
- **Caché (confirmada):** Redis con clave versionada (`INCR` de versión en cada modificación) para evitar que una lectura en curso guarde datos obsoletos tras la invalidación; degradación segura a PostgreSQL si Redis falla; `Cache-Control: public, max-age=5, stale-while-revalidate=5`.
- **Lista de alérgenos (pendiente de validar por el equipo):** lista base cerrada de 9 grupos frecuentes, pendiente de verificación formal por el equipo contra la normativa aplicable.
