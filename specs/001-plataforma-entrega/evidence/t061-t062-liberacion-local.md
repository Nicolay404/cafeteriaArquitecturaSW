# T061 (parte local) y T062 — producción local ensayada

2026-11-28, Docker local. `pnpm release deploy` sobre el candidato `cand-8d1cd060185a` (SHA 5ae1795), el mismo que se había liberado en staging con `pnpm staging`: no se reconstruyó nada.

| Paso | Resultado |
|---|---|
| Publicación con aprobación | `dep-20261128203540-11`, `correcto`; el registro pasa por `esperando_aprobacion` |
| Smoke de producción | 6 correctas, 2 omitidas |
| Publicación con un smoke fallido inyectado | `dep-20261128203612-12`: vuelta automática a `-11` en **9 s**, alerta registrada |
| Smoke después de la vuelta atrás | 6 correctas |

La vuelta atrás la hace el adaptador de restauración del propio orquestador de liberación; no hay un `rollback.ts` aparte.

Del ensayo anterior (2026-11-18): publicar en producción sin aprobación falla, y los puertos base se movieron a 5100 porque Windows reserva el rango previo.

## Límites

- **La aprobación no fue de una persona real:** se usó el nombre de relleno `ensayo-local`. FR-014 queda probado como bloqueo técnico, no como aprobación humana.
- En el ensayo del 2026-11-18 se observó una interrupción de unos **10 s** al reemplazar los contenedores. **SC-006 no se cumple** en local.
- SC-005 (menos de 5 minutos) se midió solo en local y con un fallo inyectado.
- No existe `production.yml`: la producción en la nube es **no evaluable** (decisión de alcance local). Por eso T061 queda sin marcar.
