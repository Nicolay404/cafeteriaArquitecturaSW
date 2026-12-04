# T044 — cierre del Spec #2

2026-11-29 · rama `feature/spec-2`, commit `755c2ce` · Windows 11, Docker Desktop, Node 24.

**Estado: parcial.** Las comprobaciones locales pasan; faltan SonarQube en el PR y las revisiones manuales.

## Comprobaciones locales (todas con salida 0)

| Comprobación | Resultado |
|---|---|
| `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build` | sin errores |
| `pnpm test:unit` | 625 (Vitest) y 142 (Jest) |
| `pnpm test:integration` (Testcontainers) | 215 |
| `pnpm coverage:merge` | informe generado |
| `pnpm test:e2e` (Playwright + axe) | 24 |
| `verify-commits.ts --base origin/feature/spec-2` | los 28 commits pasan por sí solos |
| Gitleaks 8.30.1 sobre `origin/main..HEAD` | sin hallazgos |

## Recorridos de `quickstart.md`

Pasos 1–4 ejecutados en local (entorno, migraciones, flag, primer administrador, `pnpm dev`). Los recorridos de US1–US4 los cubren las pruebas E2E y de integración (detalle en `us1.md`–`us4.md`); **nadie los ha repetido a mano de principio a fin** ni con lector de pantalla.

## Hallazgo corregido

La regla `proyecto/** text eol=lf` de `.gitattributes` trataba fotografías y fuentes como texto: una foto y dos fuentes se guardaron en Git con bytes de menos (en commits que no se habían subido). Ahora son binarios, se restauraron desde los originales y `tests/unit/static-assets.spec.ts` detecta una fuente incompleta. Los commits anteriores de la rama conservan las versiones dañadas; la punta de la rama es la correcta.

## Pendiente

- Quality Gate de SonarQube (cobertura del código nuevo ≥ 80 %): solo se evalúa en el PR.
- T023 y T041: prueba manual con teclado y NVDA (tabla en `accesibilidad.md`).
- T045: aprobación del equipo; hasta entonces `identidad-habilitada` sigue apagado por defecto. La portada ya enlaza a la cuenta, así que con el flag apagado esos enlaces llevan a una función no disponible.

## Actualización 2026-12-04

Commit local `87942c2` (contenido de `origin/main` más el cambio sin subir de las esquinas del hero y su prueba) · Windows, Docker.

| Comprobación | Resultado |
|---|---|
| `pnpm lint`, `pnpm format:check`, `pnpm -r typecheck` | sin errores |
| `pnpm test:unit` | 888 (Vitest) y 614 (Jest) |
| `pnpm test:integration` | 303 en 42 suites |
| `pnpm test:e2e` | 30 de 30 |

- El equipo aprobó el diseño, los textos, las pantallas y la carta de ejemplo (informado por Nicolay el 2026-12-04; sin nombres ni acta).
- **T044 sigue abierta:** falta el Quality Gate de SonarQube en el PR, repetir `pnpm build` y completar a mano los recorridos de `quickstart.md`.
