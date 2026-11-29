# T031–T033 — US3: perfil, credenciales e historial (lógica)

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

## Pendiente y no evaluable

- Pantallas (T034) y recorrido en el navegador (T035).
- Historial real: no evaluable hasta el Spec #6.
