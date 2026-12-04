# Dirección visual — Proyecto Cafetería (PROPUESTA, pendiente de aprobación)

**Fecha:** 2026-11-28 · **Spec:** `#2 Identidad y gestión de clientes` (T009 / rediseño de interfaz y T029)  
**Estado:** **Rediseño implementado, incluida la portada, aprobado por el líder el 2026-11-29; pendiente del equipo (T045).** Los bocetos y la paleta de abajo son la propuesta del 2026-11-28; lo vigente se resume en «Revisión del 2026-11-29».

## Revisión del 2026-11-30 (vigente, pendiente del equipo)

El líder delegó la decisión de diseño y pidió una versión de más calidad, propia y dinámica. Falta la aprobación del equipo (T045).

- **Sello visual:** fotografías en arco (portada, carta, página no encontrada).
- **Color:** se conserva espresso y crema; se añade un solo acento, yema `#ffc94d`, con texto espresso encima o sobre espresso.
- **Tipografía:** Bricolage Grotesque autoalojada (SIL OFL, `/fonts/BricolageGrotesque-OFL.txt`) para títulos; Plus Jakarta Sans para el texto.
- **Portada:** un solo botón principal, «De la carta de hoy» con productos reales del catálogo (no se muestra si no hay carta) y la cuenta en lista.
- **Cabecera:** en móvil el menú se pliega tras el botón «Secciones» (sin JavaScript queda visible). **Pie** con enlaces.
- **Carta:** cabecera compacta, categorías fijas en escritorio y tarjetas compactas (foto en arco a un lado, datos al otro) para ver más productos sin desplazarse.
- **Movimiento:** entrada única de la portada y, al desplazarse, los bloques pasan de borroso a nítido, suben y entran en cascada (pedido del líder, referencia de ritmo: sofmuai.com; código propio). Solo afecta a lo que está bajo la primera pantalla, dura menos de 1 s, ocurre una vez, el foco del teclado lo revela al instante y con movimiento reducido no existe. Durante la transición el texto es translúcido; el contraste AAA se cumple en el estado final.
- **Mi cuenta (mejora de Antigravity):** tarjetas en cuadrícula según el rol.
- **Nombre comercial:** «Café de tus ojos», definido por el líder el 2026-11-30. Dirección y horarios siguen sin definirse y no se inventan.

## Revisión del 2026-11-29 (sustituida)

- **Portada** con hero fotográfico, accesos a iniciar sesión y crear cuenta, y dos secciones sobre la cuenta. Sin menú, precios ni datos del negocio.
- **Acceso y alta** en dos columnas (formulario y foto) desde 960 px; en móvil, solo el formulario. **Área de cliente y personal** a todo el ancho.
- **Colores:** los de `proyecto/packages/ui/src/ui.css`; contrastes medidos en `../evidence/accesibilidad.md`.
- **Fotografías:** CC0, de relleno; ver `fotografias.md`.
- **Movimiento:** al cargar la portada, el texto sube, las fotos entran y sale vapor de la taza; ocurre una vez y termina antes de 5 s. Sin bucles ni efectos al desplazar; con movimiento reducido no hay animación.

---

## 1. Inspiración, criterio y límites

Esta propuesta actualiza la dirección anterior tomando como **inspiración** las dos referencias gráficas nuevas compartidas por el equipo, combinando su carácter con la disciplina de `design-taste-frontend`, `frontend-design` y la **Constitución (WCAG 2.2 AAA, LOPDP, cero invención de datos)**:

- **Referencia 1 (editorial con contraste):** titular display en sans muy gruesa que abraza visualmente la fotografía del producto, acento caligráfico puntual, filtros en píldoras, cuadrícula ordenada de bebidas y una franja de novedad en color de contraste suave.
- **Referencia 2 (marco arquitectónico):** lienzo predominantemente blanco y limpio enmarcado por un café espresso muy oscuro, palabra gigante en segundo plano como marca de agua sutil y tarjeta destacada que sobresale del ritmo de la cuadrícula.

**Qué NO se toma:** no se copian marcas, logos, textos, fotografías ni composiciones exactas (nada de «Drinko» ni «McCafé»). Tampoco se conservan los marrones claros, grises tenues ni texto blanco sobre rosa/caramelo de las referencias, porque **incumplen WCAG AAA**. Todos los tonos se ajustan y miden para garantizar **≥ 7:1** en texto y **≥ 3:1** en bordes y foco.

**Aplicación por tipo de pantalla:**
- **Página de inicio (propuesta futura; NO se implementa en esta rama):** aplica el sistema completo — marco espresso, hero fotográfico con titular display y acento caligráfico, píldoras, cuadrícula con tarjeta destacada, marca de agua decorativa y franja de novedad.
- **Pantallas de cuenta, MFA y administración (Spec #2):** usan la misma identidad (lienzo blanco, marco espresso, misma tipografía, radios, botones y estados), pero con layout sobrio, enfocado en la tarea y sin fotografías decorativas que distraigan de formularios de seguridad.

---

## 2. Paleta de colores (contrastes WCAG 2.2 AAA medidos)

Cálculo exacto de luminancia relativa WCAG 2.2 sobre los valores hexadecimales reales.  
**Regla:** texto normal y grande **≥ 7:1** (AAA); bordes de controles y anillos de foco **≥ 3:1** (todos los elegidos superan 4,3:1). Sin violetas ni degradados decorativos: colores planos.

### Superficies y estructura

| Token | Hex | Rol | Notas |
|---|---|---|---|
| `--blanco` | `#FFFFFF` | Lienzo principal, tarjetas de formulario y campos | Máxima claridad y aire |
| `--piedra` | `#F7F3EE` | Tarjetas de producto en reposo, fondos secundarios y paneles de apoyo | Gris cálido muy claro |
| `--tinte` | `#EFE8DF` | Hover de controles secundarios, filas alternas y estados suaves | Contraste sutil sobre `--blanco` |
| `--destacado` | `#F2DFCE` | Tarjeta destacada (portada) o bloque de atención cálido | Inspirado en caramelo de Ref. 2, aclarado para texto oscuro AAA |
| `--franja` | `#FCE8E2` | Franja de novedad / anuncio en portada | Rosa arcilla muy pálido; **siempre con texto `--tinta`**, nunca blanco |
| `--marco` | `#26140B` | Marco exterior en escritorio, barra superior / pie oscuro | Café espresso profundo |
| `--marca-agua` | `#EFEAE4` | Palabra decorativa gigante en segundo plano (`aria-hidden="true"`) | Incluso si `--tinta` pasa encima, el contraste es **15,27:1** |

### Tinta, acentos y estados (con ratios verificados)

| Token | Hex | Uso | Combinación medida | Contraste | Cumple |
|---|---|---|---|---|---|
| `--tinta` | `#1F120B` | Texto principal y titulares | sobre `--blanco` / `--piedra` / `--tinte` / `--franja` / `--destacado` | **18,27** / **16,54** / **15,03** / **15,47** / **14,11** :1 | AAA |
| `--tinta-suave` | `#4A3528` | Texto secundario, ayudas y etiquetas de apoyo | sobre `--blanco` / `--piedra` / `--tinte` / `--franja` / `--destacado` | **11,47** / **10,38** / **9,44** / **9,71** / **8,86** :1 | AAA |
| `--espresso` | `#3B1E0E` | Botón principal (fondo) y texto en botón secundario | `--blanco` sobre `--espresso` · `--espresso` sobre `--piedra` / `--tinte` | **15,24** · **13,80** / **12,54** :1 | AAA |
| `--espresso-hover` | `#26140B` | Botón principal al pasar el puntero o pulsar | `--blanco` sobre `--espresso-hover` | **17,69** :1 | AAA |
| `--blanco` / `--piedra` | `#FFFFFF` / `#F7F3EE` | Texto sobre `--marco` | sobre `--marco` (`#26140B`) | **17,69** / **16,01** :1 | AAA |
| `--ocupado` | `#543E31` | Botón en estado de carga (`busy`) | `--blanco` sobre `--ocupado` | **9,95** :1 | AAA |
| `--enlace` | `#5C2B0E` | Enlaces subrayados | sobre `--blanco` / `--piedra` / `--tinte` / `--franja` / `--destacado` | **11,62** / **10,52** / **9,56** / **9,84** / **8,98** :1 | AAA |
| `--borde` | `#6E5341` | Borde de campos, casillas y divisores de control (2 px) | sobre `--blanco` / `--piedra` / `--tinte` | **7,05** / **6,39** / **5,80** :1 | ≥ 3:1 (AAA) |
| `--borde-suave` | `#8A6D5A` | Bordes estructurales de tarjetas y tablas | sobre `--blanco` / `--piedra` | **4,76** / **4,30** :1 | ≥ 3:1 |
| `--error` | `#8C1818` | Mensajes y bordes de error (siempre con icono + «Error:») | sobre `--blanco` / `--piedra` / `--error-fondo` (`#FDF2F2`) | **9,30** / **8,42** / **8,48** :1 | AAA |
| `--exito` | `#144D24` | Confirmaciones (siempre con icono + texto claro) | sobre `--blanco` / `--piedra` / `--exito-fondo` (`#EFF8F1`) | **9,92** / **8,98** / **9,15** :1 | AAA |
| `--aviso` | `#6B3D00` | Avisos preventivos (p. ej. códigos de recuperación únicos) | sobre `--blanco` / `--aviso-fondo` (`#FDF6E9`) | **9,16** / **8,52** :1 | AAA |
| `--foco` | `#1A120E` | Anillo de foco (`3px solid`, `outline-offset: 3px`) | sobre `--blanco` / `--piedra` / `--franja` / `--destacado` | **18,47** / **16,72** / **15,64** / **14,27** :1 | ≥ 3:1 (AAA) |
| `--foco-oscuro` | `#FFFFFF` | Anillo de foco sobre `--marco` | sobre `--marco` | **17,69** :1 | ≥ 3:1 (AAA) |

**Regla sobre fotografías (portada futura):** nunca se coloca texto directamente sobre una foto sin contraste garantizado. Si un titular o barra de navegación se superpone a una imagen, llevará una banda o velo plano oscuro (`rgba(38, 20, 11, 0.82)` o fondo sólido `--marco`) donde el texto blanco supere **≥ 7:1** en toda el área.

---

## 3. Tipografía, escala y privacidad

**Sin Google Fonts ni CDNs de terceros** (constitución III / LOPDP: evitar fuga de IP del visitante). Toda fuente tipográfica que no sea del sistema se **autoaloja en `proyecto/apps/web/public/fonts/`** en formato `.woff2` con `font-display: swap` y su licencia documentada.

### Familias propuestas (pendiente de decisión del equipo)

| Rol | Opción A — Autoalojada (recomendada) | Opción B — Solo sistema (0 archivos) | Uso |
|---|---|---|---|
| `--fuente-display` | **Plus Jakarta Sans** (peso 800, SIL OFL 1.1) | `system-ui, -apple-system, "Segoe UI", sans-serif` (800) | Titulares de hero, títulos de pantalla (`h1`, `h2`) |
| `--fuente-acento` | **Caveat** (peso 600, SIL OFL 1.1) o **Cormorant Garamond Italic** (SIL OFL 1.1) | `Georgia, "Palatino Linotype", serif` (italic) | Solo 1–2 palabras de acento editorial en portada (nunca en formularios ni texto largo) |
| `--fuente-cuerpo` | **Plus Jakarta Sans** (pesos 400, 500, 600, SIL OFL 1.1) | `system-ui, -apple-system, "Segoe UI", sans-serif` | Párrafos, etiquetas, campos, botones y tablas |
| `--fuente-codigo` | `ui-monospace, "Cascadia Mono", "Segoe UI Mono", monospace` | Igual | Secreto TOTP, códigos de 6 dígitos y códigos de recuperación |

### Escala tipográfica (fluida, compatible con zoom 200 % y 320 px)

- **Base del cuerpo:** `1.0625rem` (17 px en móvil) a `1.125rem` (18 px en escritorio), interlineado `1.6`, medida máxima de lectura `65ch`.
- **Hero display (solo portada):** `clamp(2.5rem, 6vw, 4.75rem)`, peso `800`, interlineado `1.02`, `letter-spacing: -0.03em`.
- **Acento caligráfico (solo portada):** `clamp(1.5rem, 3vw, 2.25rem)`, peso `600`, interlineado `1.1`, contraste ≥ 7:1.
- **`h1` de cuenta / administración:** `clamp(1.75rem, 3.5vw, 2.25rem)`, peso `800`, interlineado `1.15`, `letter-spacing: -0.02em`.
- **`h2` de sección / tarjeta:** `clamp(1.25rem, 2.5vw, 1.5rem)`, peso `700`, interlineado `1.25`.
- **Etiquetas de campo y botones:** `1rem`–`1.0625rem`, peso `600`, interlineado `1.3`.
- **Texto de ayuda / metadatos:** `0.9375rem`–`1rem` (mínimo 15–16 px; nunca texto diminuto < 14 px).

---

## 4. Espaciado, cuadrícula y radios

- **Escala de espaciado (múltiplos de 4 px):** `--esp-1: 0.25rem` (4 px), `--esp-2: 0.5rem` (8 px), `--esp-3: 0.75rem` (12 px), `--esp-4: 1rem` (16 px), `--esp-5: 1.5rem` (24 px), `--esp-6: 2rem` (32 px), `--esp-8: 3rem` (48 px), `--esp-10: 4rem` (64 px).
- **Contenedores:**
  - **Formularios de cuenta:** columna máxima `32rem` (512 px) dentro de tarjeta blanca con padding `1.5rem` (móvil) / `2.5rem` (escritorio).
  - **Panel de cuenta y MFA:** máximo `42rem` (672 px).
  - **Administración de personal:** máximo `68rem` (1088 px).
  - **Portada (propuesta):** máximo `76rem` (1216 px) con marco espresso exterior (`1rem` a `1.5rem` en escritorio; a sangre en móvil ≤ 640 px para no robar ancho a 320 px).
- **Radios coherentes (una sola familia):**
  - `--radio-campo: 10px` (inputs, bloques de código, alertas).
  - `--radio-tarjeta: 16px` (tarjetas de formulario, producto y diálogos).
  - `--radio-marco: 20px` (lienzo blanco interior dentro del marco espresso en escritorio).
  - `--radio-pildora: 999px` (botones principales/secundarios, píldoras de categoría y etiquetas de estado).

---

## 5. Componentes del sistema (`packages/ui`) y estados

Solo se construirán en `packages/ui` los componentes realmente usados por las pantallas de esta rama:

1. **Botones (`Button`):**
   - Altura mínima `48px`, ancho mínimo `48px` (objetivo táctil ≥ 44×44 px, separación mínima `8px` entre controles adyacentes).
   - **Primario:** fondo `--espresso`, texto `--blanco`, radio píldora. Máximo **una** acción principal por pantalla o diálogo.
   - **Secundario:** fondo `--blanco`, borde `2px solid --espresso`, texto `--espresso`.
   - **Peligro / acción destructiva controlada** (p. ej. desactivar cuenta o restablecer MFA): fondo `--blanco`, borde `2px solid --error`, texto `--error` (hover `--error-fondo`).
2. **Campos (`Field`, `PasswordField`, `Checkbox`):**
   - Altura mínima `48px`, borde `2px solid --borde`, etiqueta siempre visible arriba (nunca solo placeholder), marca textual `(obligatorio)` cuando aplica, ayuda asociada por `aria-describedby` debajo, error propio con icono `⚠` + prefijo accesible `Error:` debajo.
   - `PasswordField`: botón «Mostrar / Ocultar» con `aria-pressed` y `aria-controls`, altura `48px`, envolviendo limpiamente en 320 px si es necesario.
3. **Tarjetas y marcos (`AccountShell`, `AdminShell`, `Card`):**
   - `AccountShell`: cabecera compacta con el nombre provisional del negocio (enlace al inicio), marco espresso sutil en escritorio (`≥ 768px`), tarjeta blanca centrada con `h1`, frase introductoria y contenido.
   - `AdminShell`: cabecera con navegación mínima de cuenta/personal, ancho amplio (`68rem`) y misma coherencia visual.
4. **Mensajes y resúmenes (`ErrorSummary`, `StatusMessage`, `Badge`):**
   - `ErrorSummary`: caja con borde `2px solid --error` y fondo `--error-fondo`; recibe foco solo al enviar con errores (`attempt`) y enlaza a cada campo por `#id`.
   - `StatusMessage`: `role="alert"` para errores generales y `<output>` (`role="status"`) para confirmaciones. **Nunca desaparecen solos** (sin temporizadores, WCAG 2.2.3).
   - `Badge`: píldora de estado con texto claro + indicador textual/icono (nunca solo color): `Activa` (`--exito`/`--exito-fondo`), `Pendiente` (`--aviso`/`--aviso-fondo`), `Desactivada` (`--error`/`--error-fondo`), `MFA activo` / `Sin MFA`.
5. **Diálogo de confirmación (`ConfirmDialog`):**
   - Usa `<dialog>` nativo con `showModal()`, cierre con `Esc`, retorno de foco al disparador y scroll de fondo bloqueado (`overscroll-behavior: contain`). Se usa para confirmar contraseña antes de restablecer el MFA de un miembro del personal (y para acciones sensibles como desactivar).
6. **Bloque de códigos y QR (`CodeBlock` / `QrDisplay`):**
   - Secreto TOTP en `--fuente-codigo` agrupado en bloques legibles de 4 caracteres + botón «Copiar secreto» con confirmación en `<output>`.
   - Cuadrícula de 10 códigos de recuperación en `--fuente-codigo`, aviso prominente en `--aviso-fondo` de que se muestran una sola vez y botón «Descargar códigos (.txt)» + «Copiar todos».

### Matriz de estados

| Estado | Comportamiento visual y accesible |
|---|---|
| **Reposo** | Bordes `--borde` (campos) o `--borde-suave` (tarjetas); enlaces subrayados (`1px`, offset `0.2em`). |
| **Hover** | Botón primario oscurece a `--espresso-hover` y eleva `1px`; secundario rellena `--tinte`; enlace engrosa subrayado a `3px`. |
| **Foco teclado** | `:focus-visible` con `outline: 3px solid --foco; outline-offset: 3px` (o `--foco-oscuro` sobre `--marco`). Nunca se oculta ni recorta bajo cabeceras. |
| **Error** | Borde `2px solid --error`, mensaje con icono + `Error:`, `aria-invalid="true"`, y `ErrorSummary` enfocado arriba al enviar. |
| **Carga (`busy`)** | Botón cambia a fondo `--ocupado`, texto explícito («Enviando…», «Guardando…», «Cargando…»), `aria-disabled="true"`; pantallas de carga muestran `<output>` claro sin parpadeos. |
| **Vacío** | Explica qué falta y ofrece la acción directa (p. ej. en personal: «Todavía no hay personal invitado» + botón «Invitar persona»). |
| **Éxito** | Caja `<output>` en `--exito-fondo` con borde `--exito`, icono `✓` y siguiente paso claro (sin auto-ocultarse). |

---

## 6. Movimiento

Solo CSS, discreto y con propósito:
- Respuesta táctil/puntero en botones (`translateY(-1px)` en hover, `translateY(1px)` al pulsar, `120ms ease-out`).
- Subrayado progresivo de enlaces (`text-decoration-thickness 120ms`).
- En la portada futura: entrada única suave del hero y leve zoom `1.02` dentro del recorte al pasar sobre tarjeta enlazada (sin parallax en texto, sin animaciones en bucle infinito ni carruseles automáticos).
- **`@media (prefers-reduced-motion: reduce)`:** `transition: none`, `animation: none`, `transform: none` y todo el contenido visible desde el primer fotograma.

---

## 7. Bocetos en texto (móvil y escritorio)

### 7.1 Página de inicio — PROPUESTA FUTURA *(NO se implementa en `feature/spec-2`)*

**Escritorio (1440 px):**
```text
+================================================================================+
|  [MARCO ESPRESSO #26140B]                                                      |
|  +--------------------------------------------------------------------------+  |
|  | [Logo/Nombre]    Menú (próximamente)   Nosotros      [Mi cuenta]         |  |
|  +--------------------------------------------------------------------------+  |
|  | HERO (fondo claro o foto con velo oscuro AAA donde haya texto)           |  |
|  |                                                                          |  |
|  |      TU CAFÉ      +------------------+     DE CADA DÍA                   |  |
|  |                   | [FOTO PRINCIPAL  |       *recién hecho* (caligráf.)  |  |
|  |                   |  PENDIENTE]      |                                   |  |
|  |                   +------------------+                                   |  |
|  |                     [ Crear cuenta ]   Iniciar sesión                    |  |
|  +--------------------------------------------------------------------------+  |
|  | NUESTRA CARTA (próximamente)   *especialidad*                            |  |
|  | [ Todas ]  [ Calientes ]  [ Frías ]  [ Panadería ]   (píldoras ≥ 44px)   |  |
|  |                                                                          |  |
|  |      M A R C A   D E   A G U A   (#EFEAE4, aria-hidden="true")           |  |
|  |  +------------+  +------------+  +==============+  +------------+        |  |
|  |  | [Foto]     |  | [Foto]     |  | [FOTO QUE    |  | [Foto]     |        |  |
|  |  |            |  |            |  |  SOBRESALE]  |  |            |        |  |
|  |  | Bebida 1   |  | Bebida 2   |  | DESTACADA    |  | Bebida 4   |        |  |
|  |  | (pend.)    |  | (pend.)    |  | (#F2DFCE)    |  | (pend.)    |        |  |
|  |  +------------+  +------------+  +==============+  +------------+        |  |
|  +--------------------------------------------------------------------------+  |
|  | FRANJA DE NOVEDAD (#FCE8E2 con texto #1F120B, contraste 15.47:1)         |  |
|  |   Novedad de temporada *próximamente*         +----------------------+   |  |
|  |   Descripción real pendiente del equipo.      | [FOTO NOVEDAD        |   |  |
|  |   [ Acción real pendiente ]                   |  PENDIENTE]          |   |  |
|  |                                               +----------------------+   |  |
|  +--------------------------------------------------------------------------+  |
|  | PIE (#26140B): Nombre · Política de privacidad · Créditos de fotos       |  |
|  +--------------------------------------------------------------------------+  |
+================================================================================+
```

**Móvil (320–390 px):**
```text
+------------------------------+
| [Nombre]          [Mi cuenta]|
+------------------------------+
| TU CAFÉ DE CADA DÍA          |
| *recién hecho*               |
| +--------------------------+ |
| | [FOTO PRINCIPAL PEND.]   | |
| +--------------------------+ |
| [     Crear cuenta       ]   |
| Iniciar sesión               |
+------------------------------+
| NUESTRA CARTA                |
| [Todas] [Calientes] [Frías]  |
| +--------------------------+ |
| | [DESTACADA #F2DFCE]      | |
| | [Foto] Nombre (pend.)    | |
| +--------------------------+ |
| +--------------------------+ |
| | [Tarjeta #F7F3EE]        | |
| | [Foto] Nombre (pend.)    | |
| +--------------------------+ |
+------------------------------+
| FRANJA NOVEDAD (#FCE8E2)     |
| Titular + texto real pend.   |
| [Foto novedad pendiente]     |
+------------------------------+
| PIE (#26140B)                |
+------------------------------+
```

---

### 7.2 Pantallas de autenticación (`/registro`, `/acceso`, `/confirmar`, `/recuperar`, `/restablecer`, `/invitacion`)

**Escritorio (≥ 768 px):**
```text
+======================================================================+
| [Banda superior #26140B]  [Nombre provisional]       [Iniciar sesión]|
+======================================================================+
|                    (fondo piedra suave #F7F3EE)                      |
|                                                                      |
|              +----------------------------------------+              |
|              | [Tarjeta blanca #FFFFFF, radio 16px]   |              |
|              |                                        |              |
|              |  Iniciar sesión                        |              |
|              |  Entra para ver tu cuenta y pedidos.   |              |
|              |                                        |              |
|              |  [Resumen de errores si aplica]        |              |
|              |                                        |              |
|              |  Correo electrónico (obligatorio)      |              |
|              |  +----------------------------------+  |              |
|              |  |                                  |  |              |
|              |  +----------------------------------+  |              |
|              |                                        |              |
|              |  Contraseña (obligatorio)              |              |
|              |  +-----------------------+ +--------+  |              |
|              |  |                       | |Mostrar |  |              |
|              |  +-----------------------+ +--------+  |              |
|              |                                        |              |
|              |  (         Iniciar sesión          )   |              |
|              |                                        |              |
|              |  Olvidé mi contraseña                  |              |
|              |  ¿Aún no tienes cuenta? Crea una       |              |
|              +----------------------------------------+              |
+======================================================================+
```

**Móvil (320–390 px):**
```text
+------------------------------+
| [#26140B] Cafetería          |
+------------------------------+
| Iniciar sesión               |
| Entra para ver tu cuenta.    |
|                              |
| Correo electrónico (oblig.)  |
| +--------------------------+ |
| |                          | |
| +--------------------------+ |
|                              |
| Contraseña (obligatorio)     |
| +--------------------------+ |
| |                          | |
| +--------------------------+ |
| [ Mostrar contraseña ]       |
|                              |
| (     Iniciar sesión      )  |
|                              |
| Olvidé mi contraseña         |
| ¿Aún no tienes cuenta? Crea  |
+------------------------------+
```
*(Nota en 320 px: el botón «Mostrar» puede pasar debajo o mantenerse al lado con ancho suficiente para no comprimir el campo ni producir desbordamiento horizontal.)*

---

### 7.3 Panel de cuenta (`/cuenta`)

- **Móvil y escritorio:** tarjeta principal con saludo (`Hola, <nombre>`), etiqueta de rol (`Cliente`, `Personal` o `Administrador`) y estado del segundo factor (`Segundo factor activo` / `Sin configurar`).
- **Acciones según rol:**
  - Si `rol === 'admin'` y MFA verificado: enlace destacado a **Administrar personal** (`/personal`).
  - Si no tiene MFA configurado: enlace a **Configurar segundo factor** (`/mfa/configurar`).
  - Si `mfaConfigurado && !mfaVerificado`: aviso y enlace directo a **Verificar segundo factor** (`/mfa/verificar`).
  - Botón secundario **Cerrar sesión**.

---

### 7.4 Configurar segundo factor (`/mfa/configurar` — T029a)

**Escritorio:**
```text
+-------------------------------------------------------------------+
| Configurar segundo factor                                         |
| Protege tu cuenta con códigos temporales de una app autenticadora.|
|                                                                   |
| PASO 1 — Escanea o copia la clave                                 |
| +---------------------+   Si no puedes escanear el código QR,     |
| |                     |   copia esta clave en tu aplicación:      |
| |   [ CÓDIGO QR SVG ] |   +-----------------------------------+   |
| |   (alto contraste)  |   | JBSW Y3DP EHPK 3PXP ...           |   |
| +---------------------+   +-----------------------------------+   |
|                           [ Copiar clave ]  (anuncia en <output>) |
|                                                                   |
| PASO 2 — Confirma con un código de 6 dígitos                      |
| Código de verificación (obligatorio)                              |
| +---------------------------+                                     |
| | 123456                    |                                     |
| +---------------------------+                                     |
| ( Activar segundo factor )                                        |
+-------------------------------------------------------------------+
```

**Tras confirmar (pantalla de códigos de recuperación — se muestran UNA sola vez):**
```text
+-------------------------------------------------------------------+
| Segundo factor activado                                           |
| +---------------------------------------------------------------+ |
| | ⚠ Guarda estos códigos ahora. No volveremos a mostrarlos.     | |
| +---------------------------------------------------------------+ |
|                                                                   |
|  1. ABCDE-12345     6. FGHIJ-67890                                |
|  2. KLMNO-23456     7. PQRST-78901                                |
|  3. UVWXY-34567     8. ZABCD-89012                                |
|  4. EFGHI-45678     9. JKLMN-90123                                |
|  5. OPQRS-56789    10. TUVWX-01234                                |
|                                                                   |
| ( Descargar códigos (.txt) )   [ Copiar todos ]                   |
|                                                                   |
| Continuar a mi cuenta -> /cuenta                                  |
+-------------------------------------------------------------------+
```
*(En móvil se apila en 1 columna: QR arriba, clave debajo, formulario debajo; los códigos de recuperación se muestran en 1 columna a 320 px y 2 columnas a ≥ 480 px.)*

---

### 7.5 Verificar segundo factor (`/mfa/verificar` — T029b)

- Tarjeta centrada con alternancia clara entre dos modos (botón secundario o enlace de cambio de modo, nunca pestañas confusas):
  - **Modo por defecto:** campo numérico `inputMode="numeric"`, `autoComplete="one-time-code"`, `maxLength={6}` («Código de 6 dígitos»).
  - **Modo alternativo:** «Usar un código de recuperación» → campo de texto formato `xxxxx-xxxxx` con ayuda clara.
- Botón principal **Verificar y entrar** + enlace secundario **Cerrar sesión** si desea cambiar de cuenta.
- El flujo `/acceso` redirige automáticamente: si `requiereMfa && !mfaConfigurado` → `/mfa/configurar`; si `requiereMfa && mfaConfigurado` → `/mfa/verificar`.

---

### 7.6 Aceptar invitación del personal (`/invitacion?token=...` — T029c)

- Mismo diseño limpio que `/restablecer`: valida el token de la URL, explica que fue invitado como personal de la cafetería, pide elegir una contraseña (≥ 12 caracteres, `PasswordField`), envía `POST /api/auth/invitacion/aceptar`.
- Si el enlace caducó o ya se usó (`410`) o falta el token: mensaje claro indicando que pida una nueva invitación a un administrador.
- Al completar: mensaje de éxito en `<output>` indicando el siguiente paso («Inicia sesión con tu correo y contraseña para configurar tu segundo factor») + enlace a `/acceso`.

---

### 7.7 Administración del personal (`/personal` — T029d)

**Escritorio (≥ 900 px):**
```text
+============================================================================+
| [#26140B] Cafetería     Mi cuenta   Personal (activo)      [Cerrar sesión] |
+============================================================================+
| Administración de personal                           ( Invitar personal )  |
| Crea cuentas de personal, controla su acceso y restablece su 2FA.         |
|                                                                            |
| [Formulario desplegable / tarjeta para invitar: Nombre, Correo, Enviar]    |
| [Mensaje de estado <output> / alerta]                                      |
|                                                                            |
| Nombre        | Correo             | Estado     | 2FA      | Acciones      |
| --------------+--------------------+------------+----------+-------------- |
| Ana Pérez     | ana@ejemplo.com    | Activa     | Activo   | [Desactivar]  |
|               |                    |            |          | [Restabl. 2FA]|
| Luis Gómez    | luis@ejemplo.com   | Pendiente  | Sin 2FA  | [Desactivar]  |
| Marta Ruiz    | marta@ejemplo.com  | Desactivada| Sin 2FA  | [Reactivar]   |
+============================================================================+
```

**Móvil (320–767 px):**
```text
+------------------------------+
| Administración de personal   |
| (    Invitar personal     )  |
|                              |
| +--------------------------+ |
| | Ana Pérez                | |
| | ana@ejemplo.com          | |
| | [Activa] [2FA activo]    | |
| | [Desactivar]             | |
| | [Restablecer 2FA]        | |
| +--------------------------+ |
| +--------------------------+ |
| | Marta Ruiz               | |
| | marta@ejemplo.com        | |
| | [Desactivada]            | |
| | [Reactivar]              | |
| +--------------------------+ |
+------------------------------+
```

**Restablecer segundo factor (reautenticación):**
- Al pulsar **Restablecer 2FA** en una persona, se abre un `<dialog>` nativo accesible que explica el impacto y pide confirmar la **contraseña actual del administrador** (`POST /api/auth/reautenticar` y luego `POST /api/admin/personal/:id/restablecer-mfa`).
- Si la contraseña falla, muestra el error dentro del diálogo sin cerrarlo y mantiene el foco en el campo. Si tiene éxito, cierra el diálogo, recarga la lista y anuncia la confirmación en `<output>`.

---

## 8. Qué necesito de ti antes de construir (Fase 2) y para la portada futura

### A. Decisiones para iniciar Fase 2 (pantallas de cuenta, MFA y personal)

1. **Aprobación de esta dirección visual:** paleta (blanco + marco espresso `#26140B` + piedra `#F7F3EE` + rosa arcilla `#FCE8E2`), radios, botones y bocetos.
2. **Tipografía:** ¿prefieres **Opción A** (autoalojar `Plus Jakarta Sans` + `Caveat` o `Cormorant Garamond` en `.woff2` locales, SIL OFL 1.1) o **Opción B** (mantener solo pilas del sistema por ahora, 0 archivos de fuente)?
3. **Código QR en `/mfa/configurar`:** ¿prefieres un **generador SVG propio en TypeScript sin dependencias externas** (recomendado, 0 paquetes nuevos) o autorizas instalar una librería pequeña como `qrcode`?
4. **Nombre visible y logotipo provisional:** hoy usamos el texto «Cafetería». ¿Tienes ya el nombre definitivo del negocio y un archivo SVG de logotipo propio (sin IA), o seguimos con «Cafetería» como texto provisional en esta rama?
5. **Textos finales de cuenta y política de privacidad:** los mensajes actuales son borradores claros en español. Confirma si los mantenemos así o si quieres ajustar alguno (y si ya existe una ruta o texto oficial de política de privacidad para enlazar desde la casilla del registro).

### B. Material que hará falta más adelante para la página de inicio (fuera de esta rama)

Ninguna de estas piezas se inventará ni se generará con IA; cuando se construya la portada necesitaremos:
- **Fotografías propias o con licencia documentada** (registrando autor, fuente, licencia y `alt` descriptivo):
  1. 1 fotografía principal de hero (bebida insignia con fondo limpio o aire lateral para el titular).
  2. 4–8 fotografías de bebidas/productos reales para la cuadrícula (idealmente con iluminación coherente; 1 recortada o vertical para la tarjeta destacada).
  3. 1 fotografía para la franja de novedad de temporada.
- **Datos reales del negocio:** nombre oficial, catálogo real (nombres, descripciones y precios desde el módulo Catálogo cuando exista), dirección/horarios si se muestran y textos de marca aprobados.

---

## Registro de aprobación

- **Estado actual:** aprobada por el líder el 2026-11-28 y su rediseño con portada y fotografías el 2026-11-29; pendiente del equipo (T045).
- **Alcance aprobado:** pantallas de cuenta (`/registro`, `/acceso`, `/confirmar`, `/recuperar`, `/restablecer`, `/cuenta`), segundo factor (`/mfa/configurar`, `/mfa/verificar`), invitación (`/invitacion`) y administración de personal (`/personal`). El 2026-11-29 el líder pidió el rediseño, vio la portada y la aprobó pidiendo la animación del hero.
- **Decisiones confirmadas (2026-11-28):**
  - Tipografía: **Plus Jakarta Sans** autoalojada en `proyecto/apps/web/public/fonts/` con su licencia `OFL.txt` (la fuente caligráfica queda para la portada futura).
  - Código QR: paquete `qrcode-generator` (versión exacta, sin dependencias, licencia MIT), generado íntegramente en el navegador sin enviar el secreto a servicios externos ni guardarlo en almacenamiento local.
  - Nombre y logo: «Cafetería» como texto provisional, sin logotipo.
  - Textos: borradores actuales en español, sin inventar enlace ni texto de política de privacidad.

## Aprobación del equipo (2026-12-04)

El equipo aprobó el diseño, los textos, las pantallas y la carta de ejemplo (informado por Nicolay el 2026-12-04; sin nombres ni acta). Sustituye las notas anteriores de «pendiente del equipo (T045)».
