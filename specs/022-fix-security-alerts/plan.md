# Implementation Plan: Corrección de las alertas de seguridad abiertas (diciembre de 2026)

**Branch**: `022-fix-security-alerts` (PR 1) y `022-fix-fraccion-regex` (PR 2, aún sin crear), ambas desde `origin/main` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/022-fix-security-alerts/spec.md`

## Summary

Cerrar las 11 alertas abiertas en GitHub y los avisos que solo ve la auditoría local, en 2 PR independientes (FR-010):

1. **PR 1, `fix(deps)`**: subir vite, refrescar el bloqueo de cross-spawn, semver y fast-xml-parser, ajustar los forzados
   de glob y minimatch y añadir el de unzipper, con un ajuste en la compilación de la API y del _worker_ (R3). En el mismo PR se actualiza la tabla de la ADR-16 y se retiran los
   descartes caducados de la integración continua.
2. **PR 2, `fix(seguridad)`**: quitar de `parseFraccion` el código muerto que señala CodeQL y añadir un caso patológico.

## Technical Context

**Language/Version**: TypeScript 5.8 estricto sobre Node.js 22

**Primary Dependencies**: vite 6, exceljs 4.4.0 (trae unzipper), @azure/storage-blob (trae fast-xml-parser),
@fastify/static 10 (trae glob), eslint 10 (trae cross-spawn y minimatch)

**Storage**: N/A (sin cambios de esquema ni migraciones)

**Testing**: Vitest, Testcontainers (`pnpm test:int`) y Playwright (`pnpm test:e2e`)

**Target Platform**: Azure Container Apps; integración continua en GitHub Actions

**Project Type**: monorepo web (pnpm 9 y turbo)

**Performance Goals**: `parseFraccion` procesa 100 000 caracteres patológicos en menos de 1 s (SC-004)

**Constraints**: sin cambios de comportamiento visible, sin saltos de versión mayor de dependencias directas y sin
librerías nuevas

**Scale/Scope**: 7 librerías, 1 función, 2 configuraciones de compilación, 1 ADR y 1 workflow

No queda ningún NEEDS CLARIFICATION; las decisiones están en [research.md](./research.md).

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principio              | Cómo se cumple                                                                     | Estado |
| ---------------------- | ---------------------------------------------------------------------------------- | ------ |
| I. Calidad             | `packages/domain` sigue puro y pierde código; no se añade ninguna librería         | ✅     |
| II. Pruebas            | Cada PR pasa todas las suites; el caso nuevo va en tabla; sin servicios reales     | ✅     |
| III. Seguridad y datos | Los textos de prueba son sintéticos; no cambian el acceso a Azure ni los registros | ✅     |
| IV. Mantenibilidad     | Sin variables nuevas; Conventional Commits; 2 PR acotados                          | ✅     |
| V. Español             | Spec, plan, ADR y comentarios en español                                           | ✅     |

**Tras el diseño**: sin violaciones.

## Project Structure

### Documentation (this feature)

```text
specs/022-fix-security-alerts/
├── spec.md
├── plan.md
├── research.md
├── quickstart.md
├── checklists/requirements.md
└── tasks.md             # Lo crea /speckit-tasks
```

No hay `data-model.md` ni `contracts/`: no cambian los datos ni ninguna interfaz. Las excepciones viven en la ADR-16.

### Source Code (repository root)

```text
# PR 1
package.json                                             # pnpm.overrides
apps/web/package.json                                    # vite
pnpm-lock.yaml
apps/api/tsup.config.ts                                  # external: SDK de S3 opcional de unzipper (R3)
apps/worker/tsup.config.ts                               # ídem
docs/adr/0016-dependencias-vulnerables-y-excepciones.md  # tabla de excepciones
.github/workflows/ci.yml                                 # quitar allow-ghsas y su comentario

# PR 2
packages/domain/src/fraccion.ts                          # parseFraccion
packages/domain/test/fraccion.test.ts                    # caso patológico
```

**Structure Decision**: se mantiene la estructura actual; no se crea ningún fichero de código.

## Diseño

### PR 1: tabla de la ADR-16

| Id     | Cambio                                                                                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EXC-01 | Pasa a «retirada (fecha)»: el aviso se retiró                                                                                                                       |
| EXC-04 | Nuevo rango y destino (`<14.0.6` → `^14.0.6`); se añaden GHSA-qxr8-q827-836c y GHSA-c6wh-w8c3-cv3g; «Revisar cuando» pasa a glob ≥ 14.0.6                           |
| EXC-05 | Nuevo rango y destino (`<11.0.8` → `^11.0.8`); se añaden GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4 y GHSA-hqmv-qgp3-jx75; «Revisar cuando» pasa a minimatch ≥ 11.0.8 |
| EXC-06 | Pasa a «retirada (fecha)»: las versiones 3 y 5 ya no están afectadas                                                                                                |
| EXC-08 | Fila nueva: forzado de unzipper (GHSA-2756-j7rr-9464); revisar cuando exceljs pida unzipper ≥ 0.12.5 o se sustituya                                                 |

El bloqueo se genera como indica R2. No se versionan los forzados temporales.

### PR 2: `parseFraccion`

`limpio` pasa a ser `normalizeText(texto)`, con un comentario que explique que ya quita los paréntesis. No cambia nada más
en la función. El PR indica que se han revisado las tablas de casos de `fraccion.test.ts`.

## Riesgos

| Riesgo                                                                     | Mitigación                                                                          |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| unzipper 0.12 fuera del rango que pide exceljs                             | Ensayado (R3), incluida la compilación; el repositorio no usa la vía que lo carga   |
| Ninguna prueba usa el almacén de ficheros real ni arranca la API compilada | T007 y T008 lo comprueban con PostgreSQL y Azurite locales                          |
| Avisos nuevos antes de fusionar                                            | Repetir `pnpm audit` justo antes; se aplica la regla de los casos límite de la spec |
| La alerta #103 u otra no se cierra sola                                    | Comprobar en GitHub tras fusionar (SC-001)                                          |

## Complexity Tracking

Sin violaciones.
