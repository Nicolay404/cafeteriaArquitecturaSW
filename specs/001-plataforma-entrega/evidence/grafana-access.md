# T073, T074 y T077 — fuentes, paneles y acceso en Grafana local

2026-11-28 · Grafana 13.3.2, Loki 3.7.11, Prometheus 3.16.0, colector OpenTelemetry 0.166.0 (imágenes por digest). `pnpm observability:setup` y `pnpm exec tsx scripts/telemetry/verify.ts`. Datos sintéticos.

## Diseño de la frontera

Grafana OSS no permite restringir permisos **por fuente de datos**. La frontera es la **organización**: la fuente `loki-individual` (inquilino `individual`) solo existe en la organización «Aporte individual»; la organización principal tiene el inquilino `equipo`, cuyos registros no llevan identificadores de persona. Loki y Prometheus no publican puertos.

## Resultado de la verificación (20 comprobaciones, todas correctas)

| Comprobación | Resultado |
|---|---|
| Los cinco paneles se cargan y sus consultas devuelven datos | DORA 5/9 (las 4 de producción dicen «Sin datos», como corresponde: no hay producción), flujo 3/3, calidad 6/6, salud 4/4, aporte 5/5 |
| Los eventos de equipo no contienen `actorId` | Correcto |
| La persona responsable ve el detalle individual | Correcto |
| Usuario del equipo contra la fuente individual desde su organización | HTTP 404 |
| Forzando la organización restringida (consulta y panel) | HTTP 403 |
| Sin sesión | HTTP 401 |
| El usuario del equipo no puede crear fuentes | HTTP 403 |
| Loki (3100) y Prometheus (9090) desde el anfitrión | No accesibles |
| Borrado de una persona en Loki (`/loki/api/v1/delete`, inquilino individual) | Solicitud aceptada (204); el borrado es asíncrono y no se verificó su finalización |

## Límites

- La conexión de Grafana con Loki y Prometheus es HTTP **sin cifrar** dentro de la red de Docker; no sale del equipo. Un despliegue real necesitaría TLS.
- **El administrador de Grafana ve todo**, incluida la organización restringida: esa cuenta debe tenerla solo la persona responsable.
- Los usuarios de ensayo (`equipo-lectura`, `responsable-aporte`) usan contraseñas aleatorias en `infra/observability/observability.env`, ignorado por Git.
- La confirmación A5/A8 (quién accede de verdad) es del equipo: pendiente (T067).
- El tamaño y la antigüedad de los PR y el detalle de calidad por módulo no se recogen; los paneles lo dicen.
