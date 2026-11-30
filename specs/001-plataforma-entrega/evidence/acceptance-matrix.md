# T081 (borrador) — matriz de aceptación del Spec #1

2026-11-28. **Borrador:** T081 sigue abierta porque sus dependencias (T048, T056, T066, T080) no se han cerrado. Entorno: local con Docker ([alcance local](../decisions/alcance-local.md)) y GitHub / SonarQube Cloud.

Estados: **probado** (ejecución real), **fallido** (se ejecutó o se comprobó y no cumple), **bloqueado** (falta una persona, una aprobación o fusionar en `main`), **no evaluable** (requiere una plataforma que no se usa). «Probado en local» no prueba la nube.

## Requisitos funcionales

| Req. | Estado | Evidencia o motivo |
|---|---|---|
| FR-001 formato de commits | Probado | [us1-acceptance](us1-acceptance.md), escenario 5 |
| FR-002 cada commit verde por sí solo | Probado | PR #6 bloqueó el commit roto ([us1-controls](us1-controls.md)) |
| FR-003 `main` protegida | **Probado en parte** | Rechazo real de push directo, force push y borrado ([main-protection](main-protection.md)). La aprobación obligatoria **no se ha ejercido**: ver «Hallazgos» |
| FR-004 versión y registro de cambios | Probado | PR #17 generó `v0.1.0`. El título del commit incumplía commitlint; corregido, falta verlo en el siguiente release |
| FR-005 flags y guía de migraciones | Probado en local | [t050-t054](t050-t054-reversibilidad-local.md), [guía](../decisions/reversibility.md) |
| FR-006 controles en cada PR | Probado | [ci-timing](ci-timing.md). Un PR de release-please se fusionó sin controles: ver «Hallazgos» |
| FR-007 umbral de calidad | Probado en parte | [sonar-gate](sonar-gate.md). El 95 % de promociones, pedidos y pagos no está conectado (sin lógica aún) |
| FR-008 bloqueo con motivo | Probado en parte | PR #5 a #9. El bloqueo se puede saltar con la excepción de administrador |
| FR-009 E2E y accesibilidad sobre la vista previa | No evaluable | No hay vista previa |
| FR-010 tres entornos | No evaluable | Staging y producción solo locales; sin vista previa ni datos anonimizados |
| FR-011 solo despliega el proceso automatizado | No evaluable | Los permisos de plataforma no existen en local |
| FR-012 mismo artefacto sin reconstruir | Probado en local | [t041-t042](t041-t042-candidato-local.md), [liberación](t061-t062-liberacion-local.md). Vercel: no evaluable |
| FR-013 staging automático por cambio | Bloqueado | `pnpm staging` ejecutado a mano; `staging.yml` no se ha ejecutado en GitHub |
| FR-014 aprobación para producción | Probado en local, en parte | Sin aprobación falla; la aprobación del ensayo fue un nombre de relleno, no una persona |
| FR-015 migrar antes y cancelar si falla | Probado en local | [reversibility-staging](reversibility-staging.md) |
| FR-016 backend antes que frontend y sin interrupción | **Fallido en la parte de interrupción** | El orden se cumple; se observaron unos 10 s de corte al reemplazar contenedores |
| FR-017 vuelta atrás automática y aviso | Probado en local | 9 s con fallo inyectado; el aviso solo queda registrado, sin canal real |
| FR-018 carga programada | Bloqueado | Carga ejecutada ([load-schedule](load-schedule.md)); el horario nunca ha corrido |
| FR-019 secretos por entorno fuera del repositorio | No evaluable | Gitleaks en verde; no hay entornos reales con secretos distintos |
| FR-020 recogida de datos | Bloqueado | Solo despliegues locales y datos sintéticos; GitHub y Sonar esperan T067 |
| FR-021 paneles | Probado en local | [grafana-access](grafana-access.md); producción dice «Sin datos» |
| FR-022 aporte sin ranking | Probado en local | Mismo panel |
| FR-023 acceso restringido e información al equipo | Bloqueado | Restricción probada; falta aprobar e informar (T067) |
| FR-024 alertas | Probado en local, en parte | Dos de tres disparadas; la tercera sin muestras suficientes ([metrics-alerts](metrics-alerts.md)) |

## Criterios de éxito

| Criterio | Estado | Evidencia o motivo |
|---|---|---|
| SC-001 resultado en < 15 min | Probado en parte | 4 min 31 s sin vista previa ni E2E contra un entorno |
| SC-002 100 % de commits de `main` válidos y verdes | **Fallido** | 6 commits anteriores a los hooks y `chore(main): release 0.1.0` incumplen el formato |
| SC-003 100 % de lo integrado pasó el umbral | **Fallido** | PR #16 se fusionó con SonarQube en rojo; PR #17 sin controles |
| SC-004 en staging en < 20 min | No evaluable | No hay staging automático |
| SC-005 vuelta atrás en < 5 min | Probado en local | 9 s |
| SC-006 sin interrupciones | **Fallido en local** | Unos 10 s de corte |
| SC-007 revertir cualquier commit | Bloqueado | T056 sin ejecutar |
| SC-008 paneles en < 1 h | Bloqueado | 13,5 s tras lanzar el comando; no hay ejecución programada |
| SC-009 cambio mínimo de propuesta a staging y panel | Bloqueado | Sin correlación con GitHub real |

## Constitución

| Principio | Estado en el Spec #1 |
|---|---|
| I Accesibilidad AAA | Bloqueado: falta la revisión manual con lector de pantalla y la aprobación visual (T035–T040) |
| II Seguridad | Controles de secretos, dependencias y código en verde; excepción de OSV hasta el 2026-12-18 |
| III Datos personales | Telemetría sin identificadores por defecto; inventario sin aprobar |
| IV Escalabilidad y pedidos | No evaluable: no hay pedidos |
| V Monolito modular | Estructura creada; sin auditoría específica de límites en este documento |
| VI Calidad verificada | **Incumplido en el PR #16** |
| VII Commits atómicos y reversibles | Verificado commit a commit en PR; excepciones de SC-002; SC-007 pendiente |

## Hallazgos que el equipo debe decidir

1. **La excepción de administrador se usó.** Los PR #11, #13, #14, #16, #17, #18 y #19 se fusionaron sin ninguna aprobación registrada. El #16 tenía «SonarQube Quality Gate», «SonarCloud Code Analysis» y «Calidad del PR» en rojo; el #17 no ejecutó ningún control (los PR creados con el token del workflow no los disparan). Opciones: pedir una aprobación real en cada PR y quitar la excepción, o documentar cuándo se permite.
2. **`main` no se vuelve a analizar** en Sonar después de fusionar, así que no hay una línea base actualizada.
