# Implementation Plan: Especies de destino según el estándar de CIMAVet

**Branch**: `037-cimavet-standard-species` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/037-cimavet-standard-species/spec.md`

## Summary

El diccionario de especies ya está en `cimavet_maestra`, pero cada pantalla usa su lista y las salidas guardan solo texto.
Se añade un catálogo único: una función pura en el dominio que relaciona textos con códigos, alimentada por el
diccionario, un fichero de reglas aprobado y las asignaciones de la veterinaria responsable. La usan la receta, la venta,
el comparador, el asistente y los registros. Las salidas anteriores se concilian al leerlas; no se modifican.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: Fastify, zod, Drizzle, React, TanStack Query. Ninguna nueva.

**Storage**: PostgreSQL 16; migración `0035_especies_cimavet` (solo añade)

**Testing**: Vitest (tablas de casos en el dominio), PGlite con `conRolApp`, Testcontainers para registros, Playwright

**Target Platform**: API, web y worker existentes en Azure Container Apps

**Project Type**: Aplicación web en monorepo

**Performance Goals**: elegir una especie en menos de 10 s (SC-005); el catálogo se carga una vez por petición

**Constraints**: `dispensacion` y `salida_importada` no se modifican; reglas en `config/rules`, no en pantallas ni en
instrucciones de IA; columnas obligatorias de `SPEC.md` §4.8 intactas

**Scale/Scope**: 371 especies; decenas de miles de salidas por consulta; 4 pantallas y una tarjeta nueva en Pendientes

## Constitution Check

_GATE: superado antes de la fase 0 y revisado tras la fase 1._

| Principio | Cumplimiento |
| --- | --- |
| I. Calidad | La correspondencia es una función pura del dominio; contratos en zod; sin dependencias nuevas |
| II. Pruebas | Tabla de casos en el dominio; permisos de producción con `conRolApp`; sin servicios reales |
| III. Seguridad y datos | Las tablas de registro no se actualizan; los textos sin correspondencia no van a trazas ni a auditoría |
| IV. Mantenibilidad | Una sola lista en lugar de cuatro; decisión abierta D-21 como configuración con `TODO(decision D-21)` |
| V. Español | Textos claros; glosario y ayuda al día |
| Trazabilidad | Asignaciones solo de inserción, con persona y fecha; el texto original se exporta; reglas versionadas |

Tras el diseño: sin infracciones.

## Project Structure

### Documentation (this feature)

```text
specs/037-cimavet-standard-species/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/api.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
config/rules/especies.v1.yaml                      # nueva
packages/shared/src/
├── rules.ts                                       # esquema y RULE_FILES
├── errors.ts, i18n/index.ts                       # ESPECIE_PRODUCCION_SIN_RESPONDER
├── schemas/{especies,receta,asistente}.ts         # contratos; especies.ts nueva
└── ayuda/secciones.ts
packages/domain/src/especies.ts                    # nueva: catálogo y correspondencia, sin E/S
packages/db/
├── migrations/0035_especies_cimavet.sql           # nueva, con su entrada en meta/_journal.json
├── src/schema/{cimavet,recetas,especies}.ts       # especies.ts nueva
├── src/seed/maestras.ts                           # marca las especies retiradas
└── src/especies.ts                                # nueva: carga el catálogo
packages/cimavet/src/repo.ts                       # especies(rules), buscar y códigos canónicos
packages/extraction/src/borrador.ts                # deja de asignar especie
packages/assistant/src/tools/                      # usan el catálogo
packages/reports/src/{datos,salidas,movimientos,analisis}.ts
apps/api/src/
├── rutas/{especies,medicamentos}.ts               # especies.ts nueva
├── servicios/{especies,medicamentos,recetas,dispensaciones}.ts   # especies.ts nueva
├── plugins/errores.ts
└── schemas.ts
apps/web/src/
├── componentes/{selector-especie,especies-sin-identificar}.tsx   # nuevas
└── paginas/{revision,vademecum,resultado,venta,pendientes}.tsx
docs/adr/0026-especies-conciliadas-al-leer.md      # nueva
docs/glosario.md, SPEC.md
```

**Structure Decision**: se mantiene el monorepo. La regla vive en `packages/domain`; la carga, en `packages/db`, porque la
necesitan `cimavet`, `reports` y la API.

## Complexity Tracking

Sin infracciones que justificar.
