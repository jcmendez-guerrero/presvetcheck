# Implementation Plan: Confirmar o quitar los medicamentos detectados en una receta

**Branch**: `032-confirm-detected-medicines` | **Date**: 2026-12-25 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/032-confirm-detected-medicines/spec.md`

## Summary

Cuando la lectura detecta varios medicamentos, la revisión pide una respuesta por cada uno. Los que no están en la receta
dejan de contar, pero no se borran. Aparte, en el resultado se puede marcar un medicamento recetado como no querido por el
propietario. Una función pura del dominio decide cuándo queda cerrada la receta con esos dos estados nuevos.

La respuesta viaja en la confirmación que ya se guarda (`enReceta` en cada línea) y el estado, en la columna de texto que
ya existe. No hay migración ni dependencias nuevas.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: las actuales (Fastify, zod, Drizzle, React, TanStack Query). Ninguna nueva

**Storage**: PostgreSQL 16, sin migraciones: `receta_linea.estado` es texto y `receta.confirmacion` es jsonb

**Testing**: Vitest (dominio, esquemas, API con la base de datos de pruebas) y Playwright con `EXTRACTOR=fake`

**Target Platform**: API en contenedor y web en navegador

**Project Type**: monorepo pnpm (API, web y paquetes)

**Performance Goals**: ninguna llamada externa nueva; marcar o deshacer es una sola transacción corta

**Constraints**: reglas validadas en la API; sin datos personales en la auditoría; nunca escribir en Siweb360

**Scale/Scope**: dos pantallas cambiadas, un endpoint nuevo, dos estados de línea y una función de dominio

## Constitution Check

| Principio          | Evaluación                                                                                                                       | Estado |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ------ |
| I. Calidad         | Cierre de la receta en una función pura; tipos inferidos de zod; errores con `code` estable                                      | Cumple |
| II. Pruebas        | Tabla de casos del cierre; API con rechazos y concurrencia; recorrido en navegador; receta de ejemplo inventada                  | Cumple |
| III. Seguridad     | Todo se valida en la API; ningún bloqueo se relaja: un medicamento recetado sigue contando para la validez; sin datos personales | Cumple |
| IV. Mantenibilidad | Sin variables nuevas; glosario, ayuda y SPEC actualizados                                                                        | Cumple |
| V. Idioma          | Textos y documentos en español claro                                                                                             | Cumple |
| Trazabilidad       | La línea quitada se conserva; quién y cuándo quedan en `correcciones` y `audit_event`; `dispensacion` no se modifica             | Cumple |

Revisión posterior al diseño: sin infracciones. No hace falta ADR: no hay decisión de arquitectura nueva.

**Criterios ya decididos** (ver Clarifications de la spec): un antimicrobiano no querido sigue contando para la validez,
confirmado por el farmacéutico garante, y la renuncia no se comunica al veterinario.

## Project Structure

### Documentation (this feature)

```text
specs/032-confirm-detected-medicines/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/api.md
├── checklists/requirements.md
└── tasks.md                      # lo crea /speckit-tasks
```

### Source Code (repository root)

```text
packages/shared/src/enums.ts                       # EstadoLinea + NO_EN_RECETA, NO_QUERIDA
packages/shared/src/schemas/receta.ts              # enReceta; lineasRecetadas; lineasSinRespuesta
packages/shared/src/errors.ts                      # cuatro códigos nuevos
packages/shared/src/i18n/errores.es.json           # sus mensajes
packages/shared/src/ayuda/secciones.ts             # ayuda de revisión y resultado
packages/domain/src/parcial.ts                     # estadoRecetaSegunLineas
packages/domain/test/varios.test.ts                # tabla de casos del cierre
apps/api/src/servicios/recetas.ts                  # confirmar, evaluar, validez, sincronizar, marcar no querida
apps/api/src/servicios/dispensaciones.ts           # rechazos, cierre y orden de bloqueo
apps/api/src/servicios/sustituciones.ts            # rechazo al crear
apps/api/src/servicios/pendientes.ts               # sustituciones de líneas que ya no cuentan
apps/api/src/plugins/errores.ts                    # códigos HTTP
apps/api/src/rutas/recetas.ts                      # PUT …/no-querida
apps/api/openapi.json                              # regenerado
apps/api/test/medicamentos-detectados.test.ts      # nuevo
fixtures/recetas/demo-dos-medicamentos.expected.json # nueva, datos inventados
apps/web/src/lib/tipos.ts                          # estado y noQuerida en la línea evaluada
apps/web/src/paginas/nueva-receta.tsx              # nueva receta en la lista de demos
apps/web/src/paginas/revision.tsx                  # pregunta por medicamento y recuento
apps/web/src/paginas/resultado.tsx                 # marcar, deshacer y tarjeta «No entregado»
apps/web/e2e/medicamentos-detectados.spec.ts       # nuevo
docs/glosario.md, SPEC.md                          # términos, §4.1.1, §4.3 y §6
```

**Structure Decision**: se amplían los módulos existentes. No se crea ningún servicio ni paquete.

## Complexity Tracking

Sin infracciones que justificar.
