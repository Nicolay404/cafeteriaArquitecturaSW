# T036–T038 y T042 — US4: derechos sobre los datos (lógica)

2026-11-28 · rama `feature/spec-2` · Postgres, Redis y Mailpit reales (Testcontainers). Datos inventados.

`tests/integration/clientes-us4.int.spec.ts`: 6 pruebas correctas.

| Comportamiento | Resultado |
|---|---|
| Inventario: dato, finalidad, base y retención | Correcto |
| Cada cambio de consentimiento queda con fecha; repetirlo no añade registros; la política no se retira aquí | Correcto |
| Copia `cafeteria-export/1` con reautenticación, en menos de un minuto y sin secretos | Correcto |
| Eliminar exige reautenticar y escribir ELIMINAR; borra la PII y las credenciales, corta las sesiones, libera el correo y avisa | Correcto |
| Con un pedido en curso queda pendiente, avisa una vez y se completa al terminar | Correcto con un doble de Pedidos |

`tests/integration/no-sensitive-logs.int.spec.ts` (T042): tras recorrer registro, acceso, recuperación, segundo factor, cambios de perfil y credenciales y eliminación, no aparecen contraseñas, enlaces, códigos, secreto, nombre, correo ni teléfono en la salida del proceso, las respuestas de error, los eventos, los outbox, las solicitudes ni las tablas de cuentas.

## Pendiente y no evaluable

- Pantalla de privacidad (T039) y recorrido en el navegador (T040).
- Anonimizar los pedidos: no evaluable hasta el Spec #6; se publica `cliente.eliminado` en el outbox, que todavía nadie consume.
- Completar una eliminación pendiente: existe la operación, pero la llamará el módulo Pedidos.
- No hay purga automática de eventos de seguridad ni de solicitudes (plazos por decidir).
- La copia no incluye las sesiones activas ni los límites de intentos guardados en Redis (huellas temporales).
