# T067 — datos de actividad del equipo: inventario y permisos (PROPUESTA, sin aprobar)

2026-11-28 · Redactada para que el equipo la apruebe, la cambie o la rechace. **Mientras no se apruebe, no se recoge actividad real de personas:** las fuentes de GitHub y Sonar están apagadas y los paneles se ensayan con datos sintéticos (identificadores 9001–9003, que no son de nadie).

## Qué se recogería

| Dato | De dónde | Para qué | Quién lo ve | Retención propuesta |
|---|---|---|---|---|
| Identificador numérico de GitHub de autor y revisor | GitHub | Hacer visible el aporte (PR, revisiones, commits, pruebas, documentación) | Solo la organización «Aporte individual» de Grafana | 90 días |
| Números de PR, fechas, tipo y alcance de cada commit, resultados | GitHub y Actions | Flujo, salud del pipeline y DORA del equipo | Todo el equipo, sin identificadores de persona | Detalle 90 días; agregados 12 meses |
| Resultado del Quality Gate y medidas | Sonar | Calidad | Todo el equipo | 12 meses |

**No se recoge:** nombres, correos, logins, títulos, descripciones, comentarios ni el texto de los commits. El contrato (`packages/contracts/src/telemetry.ts`) rechaza esas claves y cualquier valor con «@».

## Reglas

- Las metas y las alertas son **del equipo**. Las cifras individuales no puntúan, no ordenan a las personas y no se usan para evaluarlas (constitución, «Flujo de desarrollo, entrega y métricas»).
- La recogida de identificadores está apagada por defecto (`includeActors`); activarla es parte de esta aprobación.
- Acceso individual: solo quien el equipo designe entra en la organización restringida.

## Derechos (acceso, rectificación, eliminación)

- **Acceso:** la persona pide su detalle; quien administra la organización restringida lo exporta filtrando por su identificador.
- **Eliminación:** `TelemetryRepository.eraseActor(id)` quita el identificador de la base (el hecho se conserva sin persona) y se pide a Loki el borrado en el inquilino `individual` (`POST /loki/api/v1/delete`, borrado asíncrono).
- **Rectificación:** los datos vienen de GitHub; se corrigen allí y se vuelven a recoger.

## Lo que el equipo debe decidir

1. ¿Se aprueba recoger el identificador de autor y revisor? ¿Con qué plazos?
2. ¿Quién es la persona responsable del panel individual?
3. ¿Se informó a todas las personas del equipo antes de empezar?
4. ¿Qué canal recibirá las alertas fuera del entorno local?

| Persona | Decisión | Fecha |
|---|---|---|
| Nicolay404 | | |
| mpaguallo | | |
| rafapalacios5 | | |
