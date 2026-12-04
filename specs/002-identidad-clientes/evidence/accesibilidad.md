# T041 — accesibilidad de las pantallas del Spec #2

2026-11-29 · rama `feature/spec-2` · Windows 11, Chromium de Playwright.

**Estado: incompleta.** Lo automático y la revisión de diseño están hechos; la prueba manual con teclado y NVDA (SC-003) **no se ha hecho**. axe sin violaciones no demuestra WCAG AAA.

## Comprobado automáticamente

- axe (A, AA, AAA automatizable y buenas prácticas) en el navegador, dentro de los recorridos E2E de la portada y de US1–US4: 0 violaciones.
- A 320 px sin desplazamiento horizontal; campos y botones de 44 px o más.
- Animación de la portada: finita, termina antes de 5 s (WCAG 2.2.2) y con movimiento reducido no hay ninguna. El texto solo se desplaza, no se desvanece.

## Contrastes de los colores actuales (`packages/ui/src/ui.css`)

Calculados con la fórmula de WCAG 2.2; `form.spec.tsx` falla si alguno baja del mínimo.

| Primer plano | Fondo | Medido | Mínimo |
|---|---|---|---|
| `--tinta` #1f1109 | `--blanco` #ffffff | 18.38:1 | 7:1 |
| `--tinta` #1f1109 | `--piedra` #faf3e8 | 16.68:1 | 7:1 |
| `--tinta` #1f1109 | `--tinte` #f1e6d6 | 14.91:1 | 7:1 |
| `--tinta` #1f1109 | `--destacado` #f3dec6 | 14.07:1 | 7:1 |
| `--tinta-suave` #4a3324 | `--blanco` #ffffff | 11.73:1 | 7:1 |
| `--tinta-suave` #4a3324 | `--piedra` #faf3e8 | 10.64:1 | 7:1 |
| `--tinta-suave` #4a3324 | `--tinte` #f1e6d6 | 9.51:1 | 7:1 |
| `--blanco` #ffffff | `--marco` #2b160b | 17.18:1 | 7:1 |
| `--piedra` #faf3e8 | `--marco` #2b160b | 15.59:1 | 7:1 |
| `--blanco` #ffffff | `--marco-suave` #452413 | 13.86:1 | 7:1 |
| `--piedra` #faf3e8 | `--marco-suave` #452413 | 12.58:1 | 7:1 |
| `--blanco` #ffffff | `--espresso` #3d1e0d | 15.11:1 | 7:1 |
| `--enlace` #5c2a0c | `--blanco` #ffffff | 11.72:1 | 7:1 |
| `--enlace` #5c2a0c | `--piedra` #faf3e8 | 10.63:1 | 7:1 |
| `--error` #8c1818 | `--error-fondo` #fdf2f2 | 8.48:1 | 7:1 |
| `--exito` #144d24 | `--exito-fondo` #eff8f1 | 9.15:1 | 7:1 |
| `--aviso` #6b3d00 | `--aviso-fondo` #fdf6e9 | 8.52:1 | 7:1 |
| `--borde` #6e513e | `--blanco` #ffffff | 7.22:1 | 3:1 |
| `--borde-suave` #8c6d58 | `--piedra` #faf3e8 | 4.29:1 | 3:1 |
| `--foco` #1a110c | `--piedra` #faf3e8 | 16.87:1 | 3:1 |
| `--foco-oscuro` #ffffff | `--marco` #2b160b | 17.18:1 | 3:1 |

No hay texto sobre fotografías: el recuadro de las pantallas de acceso tiene fondo casi opaco (`rgba(43, 22, 11, 0.9)`).

## Revisión de diseño

Portada y registro revisados en capturas a 1440 px (y la portada a 390 px). Corregido: una foto de la portada cortaba el café y el recuadro de texto de las pantallas de acceso lo tapaba; la cabecera y el pie de la portada pasaron fuera de `<main>`; un texto afirmaba compatibilidad con lector de pantalla sin haberla probado.

Desviación de `design-taste-frontend`: no se ejecutaron sus comprobadores propios (pensados para sitios estáticos); mandan la constitución y las pruebas del repositorio.

## Pendiente: prueba manual con teclado y NVDA

Preparación: `pnpm dev`, NVDA encendido, ratón sin usar. En cada flujo: Tab sigue un orden lógico, el foco siempre se ve, cada campo se anuncia con su etiqueta y su error, y los mensajes de resultado se leen solos.

| Flujo | Recorrido | Resultado | Quién y cuándo |
|---|---|---|---|
| US1 | Portada → registro → confirmar desde Mailpit → entrar → salir → recuperar contraseña | pendiente | |
| US2 | Administrador: configurar y verificar segundo factor → invitar personal → restablecer 2FA (diálogo, Escape) | pendiente | |
| US3 | Editar perfil → cambiar correo → cambiar contraseña → historial | pendiente | |
| US4 | Privacidad: consentimientos → descargar copia → eliminar cuenta | pendiente | |

## Actualización 2026-12-04

Prueba hecha por Nicolay con NVDA en Brave y **reportada por él** el 2026-12-04, sin fallos. No hay grabación ni notas por paso.

| Recorrido | Resultado reportado |
|---|---|
| Registro (envío vacío y correcto) | sin fallos |
| Confirmación del correo desde Mailpit | sin fallos |
| Acceso (contraseña incorrecta y correcta) | sin fallos |
| Recuperación de contraseña | sin fallos |
| Perfil (cambiar un dato) | sin fallos |
| Menú público (recorrido, búsqueda y filtros) | sin fallos |

**T041 sigue abierta:** faltan con NVDA US2 (segundo factor y personal), US4 (privacidad) y de US3 el cambio de correo, de contraseña y el historial; y la revisión de diseño solo cubrió portada y registro.
