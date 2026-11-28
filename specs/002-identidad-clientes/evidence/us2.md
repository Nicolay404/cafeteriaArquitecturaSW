# T029 y T030 — US2: segundo factor y personal

2026-11-28 · rama `feature/spec-2` · Windows 11, Docker Desktop: web, API y worker en local contra Postgres, Redis y Mailpit. Datos inventados para el ensayo.

## Recorrido en el navegador (`tests/e2e/identidad-us2.spec.ts`)

| Paso | Resultado |
|---|---|
| Primer administrador creado con `identity:seed-admin`; el primer acceso exige configurar el segundo factor | Correcto |
| QR, secreto en texto, activación con un TOTP calculado en la prueba y diez códigos de recuperación; descarga `.txt`; nada en `localStorage` ni `sessionStorage` | Correcto |
| Invitación del personal, aceptación por el enlace del correo y segundo factor propio | Correcto |
| Siguiente acceso: un código erróneo se explica y un código de recuperación permite entrar | Correcto |
| El personal no puede abrir la administración | «Acceso no permitido» |
| Restablecer el segundo factor: `Esc` cierra el diálogo, una contraseña errónea se explica dentro y la correcta lo restablece | Correcto |
| Desactivar corta la sesión abierta; reactivar permite volver y pide configurar el segundo factor | Correcto |

En las pantallas nuevas: axe sin violaciones (incluida la regla de contraste 7:1), sin desplazamiento horizontal a 320 px y botones y campos de al menos 44 px de alto.

## Defecto encontrado y corregido

`pnpm identity:seed-admin` no arrancaba: sus importaciones arrastraban controladores con decoradores, que `tsx` no compila. Las pruebas llamaban a la función desde Jest y no lo detectaban. Se corrigieron las importaciones y se añadió una prueba que ejecuta el comando como proceso (en `auth-us2.int.spec.ts`; no existe el archivo `seed-admin.int.spec.ts` que cita T025).

## Autoría de las pantallas

Las pantallas y la dirección visual se prepararon con Gemini (Antigravity) a partir de las referencias del equipo y se revisaron antes de integrarlas: no tocan la API ni el puente web, y las cinco fuentes añadidas son idénticas byte a byte a las del repositorio oficial de Plus Jakarta Sans (SIL OFL 1.1).

## Pendiente y límites

- axe sin violaciones **no demuestra WCAG AAA**: falta la prueba manual con teclado y NVDA (T041).
- La dirección visual la aprobó el líder; falta el equipo (T045).
- «Desactivar» actúa sin pedir confirmación; se puede deshacer con «Reactivar», pero corta las sesiones. El equipo debe decidir si quiere confirmación.
