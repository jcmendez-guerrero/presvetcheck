# Implementation Plan: DNI visible al introducir los datos y enmascarado después

**Branch**: `claude/mystifying-goodall-c52763` (feature `038-visible-dni-data-entry`) | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/038-visible-dni-data-entry/spec.md`

## Summary

La ficha de la receta dejará de taparse mientras su registro esté pendiente. Son tres cambios:

1. **Cuándo se tapa** (R1): `enmascararFicha` devuelve la ficha sin tapar también si `registroDiferido` es verdadero y
   `registroCompletadoAt` es nulo. Es el mismo criterio que ya usan Pendientes y los informes.
2. **Nadie reabre un registro cerrado** (R2): desde la primera dispensación, aunque se anule, volver a confirmar la receta no puede convertir
   en pendiente un registro que no lo estaba. Sin esto, bastaría una petición para volver a ver el DNI.
3. **Textos** (R5): la ayuda del campo y la de la app dicen que el DNI se oculta al completar el registro.

No cambian el guardado del DNI (R3), los informes (R4), la base de datos, las rutas ni los permisos.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: las actuales (Fastify, Drizzle, React, TanStack Query). Ninguna nueva

**Storage**: PostgreSQL 16, sin migración: `receta.confirmacion.registroDiferido` y `receta.registro_completado_at` ya existen

**Testing**: Vitest (API con el entorno de pruebas actual, componentes web)

**Target Platform**: Azure Container Apps y navegador

**Project Type**: monorepo web (API + aplicación React)

**Performance Goals**: sin cambio; no hay consultas nuevas

**Constraints**: el DNI completo no sale de la API con el registro completado; ningún DNI en logs, errores ni auditoría

**Scale/Scope**: 1 servicio de la API, 2 textos y sus pruebas

## Constitution Check

_GATE: superado antes de la fase 0 y revisado después de la fase 1._

| Principio                         | Estado | Motivo                                                                                                      |
| --------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| I. Calidad del código             | ✅     | Se amplía la función que ya decide; sin capas nuevas                                                        |
| II. Pruebas                       | ✅     | Pruebas de API antes del cambio, sin servicios reales y con DNI sintéticos                                  |
| III. Seguridad y datos personales | ✅     | La regla sigue en la API. El DNI se ve más tiempo, solo por quien completa el registro. R2 impide reabrirlo |
| IV. Mantenibilidad                | ✅     | Sin configuración nueva. `SPEC.md` §4.7 y `specs/023` se actualizan en el mismo PR                          |
| V. Español                        | ✅     | Textos y documentos en español claro                                                                        |
| Trazabilidad                      | ✅     | No se modifica `dispensacion` ni `audit_event`                                                              |

## Project Structure

### Documentation (this feature)

```text
specs/038-visible-dni-data-entry/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/api.md
├── checklists/requirements.md
└── tasks.md             # lo genera /speckit-tasks
```

### Source Code (repository root)

```text
apps/api/
├── src/servicios/recetas.ts                 # enmascararFicha y confirmar
└── test/receta-dni-enmascarado.test.ts      # casos con el registro pendiente
apps/web/src/paginas/
├── revision.tsx                             # ayuda del campo del DNI
└── revision-dni.test.tsx                    # texto esperado
packages/shared/src/ayuda/secciones.ts       # ayuda «Datos personales y conservación»
SPEC.md                                      # §4.7
specs/023-controlled-dni-unmask/spec.md      # nota: sustituida en parte por specs/038
```

**Structure Decision**: se usa la estructura actual. `paginas/registro.tsx` y `componentes/tras-dispensar.tsx`, donde se
completa el registro, no cambian: enseñan lo que entrega la API.

## Complexity Tracking

Sin incumplimientos que justificar.
