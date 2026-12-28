# Implementation Plan: Vincular los movimientos de Siweb360 a las salidas importadas

**Branch**: `035-link-imported-exits` | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/035-link-imported-exits/spec.md`

## Summary

Las salidas importadas se guardan en `salida_importada` y `candidatosVinculo` solo lee `dispensacion`: nunca se ofrecen.
Además, busca las dispensaciones por `fecha_venta`, que en las registradas a posteriori es el momento del registro y no
la entrega. Se añade el vínculo `VINCULO_SALIDA_IMPORTADA`, se corrige el día de las dispensaciones y un vínculo a una
importación anulada deja de contar como vigente. Una migración, un tipo nuevo en el contrato y la misma pantalla.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: Fastify, zod, Drizzle, React, TanStack Query. Ninguna nueva.

**Storage**: PostgreSQL 16; migración `0034_vinculo_salida_importada`

**Testing**: Vitest con PGlite y `conRolApp`; Testcontainers para la concurrencia; Playwright con la API simulada

**Target Platform**: API y web existentes en Azure Container Apps

**Project Type**: Aplicación web en monorepo

**Performance Goals**: sin objetivo nuevo; la búsqueda filtra por `salida_importada.fecha`, que ya tiene índice

**Constraints**: tablas de solo inserción; el rol `mmx_app` no tiene `UPDATE` ni `DELETE` sobre movimientos ni
justificaciones; ningún dato del propietario en la respuesta; días en `Europe/Madrid`

**Scale/Scope**: decenas de movimientos pendientes; hasta 20 000 filas por importación

## Constitution Check

_GATE: superado antes de la fase 0 y revisado tras la fase 1._

| Principio                   | Cumplimiento                                                                                                      |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| I. Calidad                  | Se amplían las funciones existentes; sin servicio, endpoint ni dependencia nuevos                                 |
| II. Pruebas                 | Casos con los permisos de producción, concurrencia en PostgreSQL real y pantalla; sin llamar a servicios reales   |
| III. Seguridad y datos      | Las candidatas no leen columnas del propietario ni de la receta; las condiciones se comprueban al guardar         |
| IV. Mantenibilidad          | Sin configuración nueva; ayuda, glosario y `SPEC.md` al día                                                       |
| V. Español                  | Textos de pantalla y mensajes en español claro                                                                    |
| Cumplimiento y trazabilidad | Solo inserciones; el vínculo anterior se conserva; no se escribe stock; la conservación de 5 años sigue como está |

Tras el diseño: sin infracciones.

## Project Structure

### Documentation (this feature)

```text
specs/035-link-imported-exits/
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
packages/db/
├── migrations/0034_vinculo_salida_importada.sql   # nueva, con su entrada en meta/_journal.json
└── src/schema/{infra,importacion}.ts              # columna del vínculo; envasesImportados (viene de reports)
packages/shared/src/
├── schemas/stock-siweb.ts                         # variante VINCULO_SALIDA_IMPORTADA
└── ayuda/secciones.ts
packages/siweb/
├── src/conciliacion-movimientos.ts                # candidatas, guardado, vigencia y trabajo nocturno
└── test/{conciliacion-movimientos.test,justificar.int.test}.ts
packages/reports/src/datos.ts                      # importa envasesImportados de @mmx/db
apps/api/
├── src/rutas/operativa.ts                         # solo el texto del endpoint
└── test/{stock-siweb,informe-anual}.test.ts
apps/worker/test/jobs.test.ts                      # retención con un vínculo
apps/web/
├── src/componentes/movimientos-siweb.tsx
├── src/paginas/registros.tsx                      # refrescar Pendientes al anular
└── e2e/movimientos-siweb.spec.ts                  # nueva
docs/glosario.md, SPEC.md
```

**Structure Decision**: se mantiene el monorepo. La lógica vive donde ya está la conciliación, en `packages/siweb`.

## Complexity Tracking

Sin infracciones que justificar.
