# Implementation Plan: Dispensar fracciones cuando no queda el envase completo

**Branch**: `031-fractional-variant-dispensing` | **Date**: 2026-12-23 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/031-fractional-variant-dispensing/spec.md`

## Summary

La app distingue la caja de sus fracciones en Siweb360, lee sus existencias por separado y propone «Dispensar en fracción»
cuando no quedan cajas. La persona registra formato, cantidad, lote, motivo y acuerdo del propietario, y la línea de la
receta queda cerrada.

Tres decisiones sostienen el diseño (detalle en [research.md](./research.md)):

- **Las fracciones se guardan en una tabla aparte.** Lo que hoy lee la relación de productos sigue viendo solo cajas, sin
  tocar entradas, retiradas, costes ni conciliación.
- **Decisión nueva del motor, `DISPENSAR_FRACCION`**, que se puede omitir si el propietario no quiere la fracción.
- **La salida se registra como las fracciones actuales**, con una columna más para el detalle. El registro oficial y los
  informes no cambian.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: Fastify + zod, Drizzle (API); React 19, TanStack Query y Router, Tailwind (web). Nada nuevo.

**Storage**: PostgreSQL 16. Una migración que solo añade: tabla `siweb_variante_formato` y columna `dispensacion.fraccion`.

**Testing**: Vitest, MSW con fixtures, Testcontainers y Playwright.

**Target Platform**: navegador de escritorio, tableta y móvil; API en Azure Container Apps.

**Project Type**: aplicación web (monorepo `apps/*` + `packages/*`).

**Performance Goals**: la detección usa el catálogo en memoria. Se añade una lectura de existencias por producto de
fracción, solo del medicamento prescrito.

**Constraints**: nunca se escriben existencias al dispensar; `dispensacion` es de solo inserción; ningún dato personal
nuevo; Europe/Madrid; AA.

**Scale/Scope**: 4 productos de fracción hoy; 5 pantallas ampliadas; ninguna ruta nueva.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principio             | Cumple | Cómo                                                                                                                                                                                                                                                                                     |
| --------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I. Calidad            | ✅     | Clasificación, validación y decisión son funciones puras en `packages/domain`; la decisión conserva motivos, evidencias y versión de regla. Esquemas zod compartidos.                                                                                                                    |
| Reglas legales        | ✅     | Autorización y cantidades en el dominio; severidades en `config/rules`. La API las aplica aunque se evite la pantalla. El máximo de psicótropos no se puede saltar con una confirmación. En el alta manual los defectos quedan como avisos, según la excepción de la constitución (III). |
| II. Pruebas           | ✅     | Tablas de casos del dominio, API, integración y Playwright. Sin servicios reales.                                                                                                                                                                                                        |
| III. Datos personales | ✅     | Solo se guarda que el propietario está de acuerdo, sin datos nuevos.                                                                                                                                                                                                                     |
| III. Solo inserción   | ✅     | Columna opcional, sin modificar filas. Las correcciones siguen siendo anulaciones.                                                                                                                                                                                                       |
| Existencias           | ✅     | Solo lectura en Siweb360; descuenta el ticket.                                                                                                                                                                                                                                           |
| IV. Mantenibilidad    | ✅     | Los dos puntos sin confirmar se configuran por severidad, con `TODO(decision D-20)`. SPEC, glosario, dudas, ayuda y ADR al día.                                                                                                                                                          |
| V. Idioma             | ✅     | Textos en castellano claro.                                                                                                                                                                                                                                                              |

**Re-check tras el diseño (Phase 1)**: sin violaciones. Queda una dependencia externa a este plan: DUDA-10 consta como
resuelta con el criterio contrario (solo múltiplos de la fracción autorizada). Hay que reabrirla con D-20 y no activar en
producción sin la respuesta de la veterinaria responsable.

## Project Structure

### Documentation (this feature)

```text
specs/031-fractional-variant-dispensing/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── api-fracciones.md
│   └── ui-fracciones.md
├── checklists/requirements.md
└── tasks.md                      # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── enums.ts                      # DISPENSAR_FRACCION
├── codes.ts, i18n/               # códigos y textos nuevos
└── schemas/                      # detalle de la fracción

packages/domain/src/
├── fraccion.ts                   # clasificar producto; validarFraccion
├── sku.ts                        # CN con dos cifras de control y sufijo -Vn
├── decision.ts, parcial.ts       # paso de fracción, omitirFraccion
└── tipos.ts                      # fraccionable: null si no consta

config/rules/receta-campos.v1.yaml  # severidades

packages/db/
├── src/schema/{config,recetas}.ts
└── migrations/                   # siguiente número libre

packages/cimavet/src/repo.ts      # conservar «no consta»

packages/siweb/src/
├── mapeo.ts                      # detectar, clasificar y mover; guardar() rechaza fracciones
└── ventas.ts                     # una fracción no es una venta de caja

apps/api/src/
├── puertos/stock.ts              # fracciones()
├── schemas.ts
├── servicios/recetas.ts          # evaluación con fracciones
├── servicios/dispensaciones.ts   # registro, cierre y ventas del día
├── servicios/sustituciones.ts    # seguir sin la fracción y anotarlo
├── servicios/conciliacion.ts     # ticket con varias recetas
└── rutas/{admin,medicamentos,recetas}.ts

apps/worker/src/                  # revisión nocturna de las relaciones guardadas

packages/reports/src/semanal.ts   # hoja 4d

apps/web/src/
├── paginas/{resultado,dispensacion,revision,admin}.tsx
├── componentes/{estado,relacionar-siweb,bandas}.tsx
└── lib/{textos,tipos,ayudas}.ts

fixtures/siweb/                   # productos y existencias inventados
```

**Structure Decision**: se amplían los módulos existentes. La detección va en `VariantResolver`, por donde pasa toda
relación nueva, y las reglas en el dominio.

## Orden de trabajo

Cada paso compila y deja las pruebas en verde: lo nuevo se añade junto a lo antiguo y lo antiguo se retira al final de la
historia 2.

1. **Base**: esquemas, migración, funciones del dominio y severidades.
2. **Historias 1 y 2 (mínimo utilizable)**: detección, existencias, decisión, registro y pantallas. Van juntas: ver la
   fracción sin poder registrarla no resuelve el problema.
3. **Historia 3**: corregir tipo y formato desde la relación.
4. **Historia 4**: tickets.
5. **Cierre**: hoja 4d, ayuda, `SPEC.md` (§4.3, §5.2.2, §13), `docs/glosario.md`, `docs/dudas.md` (DUDA-10 y D-20) y una
   ADR sobre la tabla aparte.

La exclusión de fracciones en los tickets debe publicarse a la vez que el registro: es un cambio pequeño y sin él una
venta de fracción podría emparejarse con una salida de caja.

## Riesgos

| Riesgo                                                          | Medida                                                                                                                |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| El ticket no lleva el nombre de la fracción                     | Comprobarlo con una venta de prueba antes de publicar; si no lo lleva, identificarla por el movimiento de venta (R10) |
| La veterinaria responsable no acepta alguno de los dos puntos   | Cambiar la severidad a `BLOQUEANTE_DURO`                                                                              |
| Colisión del número de migración o de D-20 con otra rama        | Asignarlos al integrar con `main`                                                                                     |
| El informe anual (specs/030) cuenta dos cajas si hay dos partes | Revisarlo al integrar ambas ramas (R11)                                                                               |

## Complexity Tracking

Sin violaciones que justificar.
