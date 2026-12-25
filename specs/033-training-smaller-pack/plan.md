# Implementation Plan: Entregar o registrar un envase más pequeño del mismo medicamento

**Branch**: `033-training-smaller-pack` | **Date**: 2026-12-25 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/033-training-smaller-pack/spec.md`

## Summary

La evaluación de cada línea pasa a devolver la lista de presentaciones del mismo medicamento, con su máximo de envases o el
motivo por el que no se pueden elegir. La pantalla de dispensación deja elegir una, y la API acepta cualquiera que cumpla
la regla en lugar de solo la propuesta. El máximo se calcula por cantidad de principio activo pendiente, sumando todas las
entregas vigentes.

La decisión por línea (`DISPENSAR`, `DISPENSAR_CON_AVISO`…) y su orden no cambian: elegir otra presentación es un acto de la
persona sobre una línea que ya se puede dispensar. La petición ya envía el código nacional; solo se añade `cerrarResto`, para cerrar el medicamento cuando el cliente no quiere el resto.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: Fastify, Drizzle, zod, decimal.js, React, TanStack Query y Router. Ninguna nueva

**Storage**: PostgreSQL 16. Sin migración: `dispensacion` ya guarda `cn`, `cn_prescrito`, `nombre_prescrito`,
`cambio_formato` y `cambio_concentracion`

**Testing**: Vitest (dominio, API y web) y Playwright

**Target Platform**: Azure Container Apps; navegador en PC, tableta y móvil

**Project Type**: monorepo con API y web

**Performance Goals**: ninguna lectura más de Siweb360. La evaluación en vivo ya lee las existencias de todos los candidatos

**Constraints**: dominio puro; ningún bloqueo duro forzable; en una entrega pasada no se leen existencias

**Scale/Scope**: 1 función nueva y 1 ampliada en el dominio, 2 servicios de la API, 1 pantalla y 1 componente

## Constitution Check

_GATE: comprobado antes de la fase 0 y repetido tras la fase 1._

| Principio          | Cumplimiento                                                                                                                                                       | Estado |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| I. Calidad         | El cálculo vive en `packages/domain`, sin E/S y con `Decimal`. La decisión conserva `{ decision, motivos, evidencias, reglaVersion }`                              | OK     |
| II. Pruebas        | Tablas de casos en el dominio, API con datos sintéticos y prueba de navegador. Sin llamadas reales                                                                 | OK     |
| III. Seguridad     | `UNIDADES_SUPERAN_PRESCRITAS` sigue siendo un bloqueo duro comprobado en la API. En alta manual es aviso (excepción vigente). Sin cambios en registros finalizados | OK     |
| IV. Mantenibilidad | Reutiliza `ALLOW_PACK_SIZE_CHANGE`. Se actualizan `SPEC.md` §4.3 y §4.3.1 y el glosario                                                                            | OK     |
| V. Idioma          | Textos y documentos en español; «Código nacional» en pantalla                                                                                                      | OK     |
| Trazabilidad       | Se guardan lo entregado, lo prescrito, el tipo de cambio y los avisos. No se escribe stock                                                                         | OK     |

Tras el diseño no hay incumplimientos.

## Project Structure

### Documentation (this feature)

```text
specs/033-training-smaller-pack/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/presentaciones-elegibles.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/domain/src/formato.ts                     # envasesRestantes
packages/domain/src/decision.ts                    # evidencias.presentaciones; entradas entregado y entregaPasada
packages/domain/test/{unidades-formato,decision}.test.ts
apps/api/src/servicios/entregado.ts                # entregas vigentes por línea y código nacional
apps/api/src/servicios/recetas.ts                  # pasa entregado y entregaPasada al motor
apps/api/src/servicios/dispensaciones.ts           # acepta la elegida, máximo, confirmaciones, avisos
apps/api/test/dispensacion-formato.test.ts         # nuevo
apps/web/src/lib/{presentaciones,tipos}.ts         # reglas puras de la pantalla y tipos
apps/web/src/componentes/elegir-presentacion.tsx   # selector
apps/web/src/paginas/dispensacion.tsx
apps/web/e2e/elegir-presentacion.spec.ts           # nuevo
SPEC.md, docs/glosario.md, apps/api/openapi.json
```

**Structure Decision**: se amplían los paquetes existentes. La consulta de entregas vigentes sale a un fichero propio porque
la necesitan los dos servicios.

## Riesgos

- **Otras ramas**: specs/031 (fracciones) y specs/032 (pendientes) cambian `yaDispensado` y el cierre de la línea en
  `dispensaciones.ts`. Quien se integre después debe conservar el cálculo por cantidad pendiente.
- **Datos de prueba**: las pruebas de API necesitan la muestra del Nomenclátor (ver [quickstart.md](quickstart.md)).

## Complexity Tracking

Sin incumplimientos que justificar.
