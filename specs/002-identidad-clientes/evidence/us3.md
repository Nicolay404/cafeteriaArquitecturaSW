# T031–T035 — US3: perfil, credenciales e historial

2026-11-28 · rama `feature/spec-2` · Postgres, Redis y Mailpit reales (Testcontainers). Datos inventados.

`tests/integration/clientes-us3.int.spec.ts`: 8 pruebas correctas.

| Comportamiento | Resultado |
|---|---|
| Cada cliente ve y edita solo su perfil; nombre, teléfono y preferencias quedan cifrados | Correcto |
| Identificadores ajenos, teléfono mal formado, falta de CSRF y anónimos | Rechazados |
| Cambiar la contraseña exige reautenticar y la actual; cierra las demás sesiones | Correcto |
| El correo nuevo solo se aplica al confirmarlo, avisa al anterior, vale una vez y no sirve en otra cuenta | Correcto |
| Pedir un correo ya usado responde igual y no cambia nada | Correcto |
| Historial propio, del más reciente al más antiguo | Correcto con un doble de Pedidos |

## Pantallas y recorrido en el navegador (T034, T035)

`/perfil`, `/perfil/confirmar-correo` y `/pedidos` (preparadas con Gemini en Antigravity y revisadas). `tests/e2e/clientes-us3.spec.ts` contra la API, Postgres, Redis y Mailpit locales: editar el perfil (con el error del teléfono), cambiar el correo y confirmarlo desde el enlace, cambiar la contraseña, estado vacío del historial y entrar con los datos nuevos. axe sin violaciones y sin desbordamiento a 320 px.

Defecto encontrado y corregido: una carga repetida de `/perfil` (modo desarrollo) borraba lo que la persona ya había escrito.

## Pendiente y no evaluable

- No hay formulario de preferencias: el equipo no definió cuáles son.
- El importe se mostraría en dólares (es-EC): supuesto sin confirmar.
- axe no demuestra WCAG AAA: falta la prueba manual con lector de pantalla.
- Historial real: no evaluable hasta el Spec #6.
