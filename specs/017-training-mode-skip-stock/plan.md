# Implementation Plan: El modo formación valora la entrega en su fecha original

**Branch**: `017-training-mode-skip-stock` | **Date**: 2026-12-16 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/017-training-mode-skip-stock/spec.md`

## Summary

En modo formación (retrospectivo) la línea se evalúa hoy con las existencias y los lotes actuales de Siweb360, así que
un producto ya vendido queda en «Pendiente de stock» y se pide motivo de lote distinto. El alta manual (specs/011) ya
evita esto con un stock «entregado» sintético en `RecetasService.evaluar`. La solución es **ampliar esa misma condición**
de «entrega pasada» al modo formación, en los sitios donde se lee el stock actual o se usa el lote recomendado, y
valorar la caducidad del envase **y la validez de la receta** en la fecha original. La prueba sigue siendo la comprobación de ventas del día original
(`SIN_MOVIMIENTO_STOCK_RETROSPECTIVO`, ya existente) y la conciliación con los tickets de esa fecha (ya existente). No se
toca `packages/domain`, ni el esquema de base de datos, ni la forma de los contratos HTTP. Decisiones en
[research.md](research.md).

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22, pnpm 9

**Primary Dependencies**: Fastify + zod (API), Drizzle (PostgreSQL), React + TanStack Query (web); nada nuevo

**Storage**: PostgreSQL 16, sin migraciones

**Testing**: Vitest con Testcontainers (`apps/api/test/dispensacion-retrospectiva.test.ts`), MSW con `fixtures/siweb/`

**Target Platform**: Azure Container Apps (API) + PWA web

**Project Type**: aplicación web (monorepo `apps/api`, `apps/web`, `packages/*`)

**Performance Goals**: sin cambio; en formación se ahorra la lectura de stock a Siweb360 (una llamada menos por línea)

**Constraints**: `BLOQUEANTE_DURO` nunca forzable; en vivo y alta manual sin cambios observables (SC-004); reglas en
el servidor (FR-007)

**Scale/Scope**: 2 servicios de la API (`recetas.ts`, `dispensaciones.ts`), 1 ruta (`rutas/recetas.ts`) y 1 pantalla
(`dispensacion.tsx`)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principio | Estado | Nota |
|-----------|--------|------|
| I. Calidad de código (dominio puro, decisiones con evidencias) | ✅ | No se toca `packages/domain`; `decidirLinea` recibe el mismo stock sintético que en alta manual y sigue devolviendo `{ decision, motivos, evidencias, reglaVersion }`. |
| II. Pruebas (lint/typecheck/test, sin servicios reales) | ✅ | Casos nuevos en el test de integración existente con MSW; sin llamadas reales. |
| III. Seguridad (duros no forzables, en la API) | ✅ | Los bloqueos duros no cambian; la condición se decide en el servidor con `RETROSPECTIVE_DISPENSATION_MODE`. Para que «Receta caducada» no se esquive con la fecha original, la API exige una fecha original entre la emisión y hoy (FR-012). |
| IV. Mantenibilidad (config documentada, PR acotado) | ✅ | Sin variables nuevas; un PR `fix:` de un solo bloque. |
| V. Español en producto | ✅ | Textos de la pantalla y comentarios en español. |
| Regulación y trazabilidad | ✅ | Lote y caducidad siguen obligatorios; dispensación append-only; sin escrituras de stock en Siweb360. |

**Re-check post-design**: sin cambios; no hay violaciones que justificar.

## Project Structure

### Documentation (this feature)

```text
specs/017-training-mode-skip-stock/
├── spec.md
├── plan.md              # este fichero
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── comportamiento-api.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
apps/api/src/servicios/
├── recetas.ts           # evaluar(), validez(), evaluacionDocumental(): stock «entregado» y validez en fecha original en formación
└── dispensaciones.ts    # con y sin receta: sin lote recomendado ni stock actual; caducidad en fecha original
apps/api/src/rutas/
└── recetas.ts           # POST /evaluar acepta `retrospectivo` opcional
apps/api/test/
└── dispensacion-retrospectiva.test.ts   # casos nuevos (US1–US3) y en vivo sin cambios
apps/web/src/paginas/
└── dispensacion.tsx     # oculta «Lote recomendado» y explica la entrega pasada en modo formación
```

**Structure Decision**: estructura existente del monorepo; sin ficheros de código nuevos.

## Diseño

1. **Una sola noción de «entrega pasada»** (research R1): `entregaPasada = manual || (retrospectivo &&
   RETROSPECTIVE_DISPENSATION_MODE === 'enabled')`, donde `retrospectivo` es `conf.modo === 'retrospectivo'` o el
   modo de la petición (la casilla puede marcarse solo en la pantalla de dispensación, R2).
2. **`RecetasService.evaluar`**: el ternario `manual ? stockEntregado : leerStock(...)` pasa a
   `entregaPasada ? stockEntregado : leerStock(...)`. Desaparecen `PENDIENTE_STOCK`/`SIN_MAPEO` en formación (FR-001).
3. **`dispensarConReceta`**:
   - pasa `retrospectivo` a `evaluar` cuando `s.modo === 'retrospectivo'`;
   - `loteRecomendado: entregaPasada ? null : loteRecomendado` en `validarEnvases` → sin motivo de lote (FR-002);
   - en sustitución, no llama a `this.d.stock.lotes(...)` si `entregaPasada` (US3);
   - `hoy` de `validarEnvases` = fecha original en formación, como en alta manual (FR-004);
   - `retrospectivoDe` (ventas del día) y su evidencia, igual (FR-005);
   - `loteFefoRecomendado` y `motivoLoteDistinto` se guardan `null` (data-model).
4. **`dispensarSinReceta`** en formación: sin `stock.lotes`, `recomendado = null`, caducidad en fecha original.
5. **Web**: tarjeta «Lote recomendado FEFO» oculta con `manual || modoRetrospectivo`; `loteDistinto` falso en
   formación; texto de la tarjeta de formación según FR-009; al marcar la casilla se pide de nuevo la evaluación con
   `retrospectivo: true`.
6. **Validez de la receta** (research R4, FR-010/FR-011): en `RecetasService.validez` y `evaluacionDocumental` la
   fecha de referencia es la original cuando `entregaPasada` (hoy solo con `origen === 'manual'`); en
   `dispensarConReceta`, `fechaRef = entregaPasada ? s.fechaOriginal : null`, que ya se pasa a `evaluar` y a
   `primeraDispensacion(...)`. «Receta caducada» sigue bloqueando como en vivo (defecto de forma: solo pasa forzado con motivo).
7. **Fecha original válida** (research R6, FR-012): una función
   `fechaOriginalValida(fecha, fechaEmision, hoy)` en `recetas.ts` (la regla que hoy está duplicada en
   `datosManuales` y `prepararManual`) se usa también en modo formación: en `dispensarConReceta`, `dispensarSinReceta`
   (sin emisión), `evaluar` con `retrospectivo` y `validez`. Error `FECHA_ORIGINAL_INVALIDA` antes de evaluar.
8. **Conciliación**: sin cambios (`conciliarDia` ya usa `fechaOriginal`, FR-006).

## Complexity Tracking

Sin violaciones de la constitución.
