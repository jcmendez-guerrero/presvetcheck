# Tasks: El modo formación valora la entrega en su fecha original

**Input**: Design documents from `specs/017-training-mode-skip-stock/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/comportamiento-api.md, quickstart.md

**Tests**: incluidos. La constitución (II) exige pruebas y research R5 las define. Van en
`apps/api/test/dispensacion-retrospectiva.test.ts` (Testcontainers). Ayudas existentes en `apps/api/test/entorno.ts`:
`entorno({ config, stock })` fija `RETROSPECTIVE_DISPENSATION_MODE` y el stock actual; el reloj de pruebas marca
**2026-10-14**; las ventas del TPV salen de la tabla `ticket_demo` (`DemoSalesMovementsSource`). Para recetas con
fecha de emisión y plazo concretos, seguir el patrón de `recetaManualConfirmada` de
`apps/api/test/dispensacion-alta-manual.test.ts` (antimicrobiano emitido el 2026-10-01, plazo 5 días), confirmando con
`confirmar(app, id, …)` y `modo: 'retrospectivo'`. No hace falta ningún fixture nuevo. Ejecutar con:
`pnpm --filter @mmx/api exec vitest run test/dispensacion-retrospectiva.test.ts`.

**Organization**: por historia de usuario. US1, US2 y US4 son P1; US3 es P2.

**Regla común** (research R1): `entregaPasada = origen === 'manual' || (retrospectivo &&
config.RETROSPECTIVE_DISPENSATION_MODE === 'enabled')`. Comentarios de código en español.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (otro fichero, sin dependencias pendientes)
- **[Story]**: historia a la que pertenece (US1…US4)

---

## Phase 1: Setup

- [X] T001 Ejecutar `pnpm --filter @mmx/api exec vitest run test/dispensacion-retrospectiva.test.ts` y anotar que pasa antes de tocar nada (línea base) en apps/api/test/dispensacion-retrospectiva.test.ts

---

## Phase 2: Foundational (bloquea todas las historias)

**Purpose**: que la evaluación y la dispensación sepan si es una «entrega pasada», y que la fecha original no pueda
usarse para esquivar un bloqueo duro (FR-012, constitución III).

- [X] T002 [P] Añadir `retrospectivo: z.boolean().optional()` a `EvaluarBody` (comentario: modo formación, specs/017) en apps/api/src/schemas.ts
- [X] T003 Añadir en `RecetasService` un método privado `entregaPasada(origen: string | null, modo: string | null | undefined, retrospectivo = false): boolean` con la regla común (`modo === 'retrospectivo' || retrospectivo`, solo si `this.d.config.RETROSPECTIVE_DISPENSATION_MODE === 'enabled'`; `origen === 'manual'` siempre true), en apps/api/src/servicios/recetas.ts
- [X] T004 Añadir a `RecetasService.evaluar(...)` un parámetro final `retrospectivo = false` y pasarlo también a `evaluacionDocumental(id, fechaReferencia, retrospectivo)` (nuevo tercer parámetro); en `evaluar` calcular `const pasada = this.entregaPasada(r.origen, conf.modo, retrospectivo)` junto a `const manual = ...`; en la ruta `POST /api/recetas/:id/evaluar` pasar `req.body?.retrospectivo ?? false`; en apps/api/src/servicios/recetas.ts y apps/api/src/rutas/recetas.ts
- [X] T005 En `DispensacionesService.dispensarConReceta`, justo después de `const manual = await this.prepararManual(s, c);` y **antes** de calcular `fechaRef`, añadir `const pasada = manual || (s.modo === 'retrospectivo' && this.d.config.RETROSPECTIVE_DISPENSATION_MODE === 'enabled');`, y pasar `s.modo === 'retrospectivo'` como nuevo último argumento en las dos llamadas a `this.recetas.evaluar(...)`, en apps/api/src/servicios/dispensaciones.ts
- [X] T006 Exportar desde apps/api/src/servicios/recetas.ts `fechaOriginalValida(fecha: string | null, fechaEmision: string | null, hoy: string): boolean` (no nula, no posterior a `hoy`, no anterior a `fechaEmision` si la hay) y usarla: (a) en `datosManuales` y en `prepararManual` en lugar de la comparación duplicada (sin cambio de comportamiento); (b) en `dispensarConReceta` cuando `s.modo === 'retrospectivo'` y no es manual, con la `fechaEmision` de la receta (antes de evaluar); (c) en `dispensarSinReceta` con `fechaEmision = null`; (d) en `evaluar`/`evaluacionDocumental` cuando la entrega es pasada por modo formación, con `fechaReferencia ?? conf.fechaOriginal`; (e) en `validez` cuando el borrador está en modo formación. Lanzar `DomainError('FECHA_ORIGINAL_INVALIDA')` en todos los casos; en apps/api/src/servicios/recetas.ts y apps/api/src/servicios/dispensaciones.ts
- [X] T007 Tests de FR-012 en un `describe('specs/017 – fecha original en modo formación')`: (a) dispensación con receta emitida el 2026-10-01 y `fechaOriginal: '2026-09-28'` → 422 `FECHA_ORIGINAL_INVALIDA`, también con `forzado`; (b) `fechaOriginal` posterior al 2026-10-14 → 422; (c) receta confirmada en formación con `fechaOriginal` anterior a la emisión → `POST /evaluar` 422; (d) venta sin receta en formación con fecha futura → 422; (e) regresión: las pruebas de apps/api/test/dispensacion-alta-manual.test.ts siguen pasando sin cambios; en apps/api/test/dispensacion-retrospectiva.test.ts

**Checkpoint**: `pnpm typecheck` en verde y T007 pasa; aún no cambia la decisión de stock ni de validez.

---

## Phase 3: User Story 1 - Dispensar en modo formación un producto ya agotado (P1) 🎯 MVP

**Goal**: en formación la decisión de la línea no depende de las existencias actuales y la salida se concilia con el
ticket de la fecha original (FR-001, FR-005, FR-006, FR-007; SC-001, SC-003).

**Independent Test**: con stock vacío hoy y una venta en la fecha original, la línea no queda en `PENDIENTE_STOCK`, se
dispensa con `modo=retrospectivo` y su `fechaOriginal`, y la conciliación de esa fecha la empareja con el ticket.

### Tests for User Story 1

- [X] T008 [US1] Añadir `describe('specs/017 – modo formación sin stock actual')` con: (a) `entorno({ config: { RETROSPECTIVE_DISPENSATION_MODE: 'enabled' }, stock: { '570016': [] } })`, receta confirmada con `modo: 'retrospectivo'` y `fechaOriginal: '2026-10-10'`, `POST /evaluar` → la línea 1 no tiene decisión `PENDIENTE_STOCK`; (b) igual con `POST /evaluar` `{ retrospectivo: true }` sobre receta en vivo; (c) regresión en vivo: sin stock y sin modo formación → `PENDIENTE_STOCK`; (d) con `RETROSPECTIVE_DISPENSATION_MODE: 'disabled'` y `{ retrospectivo: true }` → `PENDIENTE_STOCK`; (e) conciliación (FR-006): insertar en `ticket_demo` (`@mmx/db`) una venta de 1 envase de 570016 el 2026-10-10, dispensar en formación con esa fecha y llamar a `POST /api/conciliacion` con `{ fecha: '2026-10-10' }` → existe una fila de `conciliacion` para la dispensación; en apps/api/test/dispensacion-retrospectiva.test.ts

### Implementation for User Story 1

- [X] T009 [US1] En `RecetasService.evaluar`, cambiar el ternario `const stock = manual ? { stock: { [cn]: [{ lote: '(entregado)', ... }] }, avisos: [] } : await this.leerStock(...)` para que use `pasada` en vez de `manual`, y actualizar su comentario («Entrega pasada (alta manual o modo formación): el TPV ya descontó el stock; el de hoy no cuenta») en apps/api/src/servicios/recetas.ts
- [X] T010 [US1] Ejecutar T008 y el fichero completo; verificar que el caso existente con evidencia `SIN_MOVIMIENTO` no cambia (FR-005) en apps/api/test/dispensacion-retrospectiva.test.ts

**Checkpoint**: US1 funciona en la API.

---

## Phase 4: User Story 2 - Registrar el lote entregado sin lote recomendado (P1)

**Goal**: sin lote recomendado ni motivo de lote distinto; caducidad del envase en la fecha original; lote obligatorio
y caducidad cuando el envase la tiene (FR-002, FR-003, FR-004, FR-009; SC-002).

**Independent Test**: en formación, un envase con un lote que no existe hoy y caducidad posterior a la fecha original
pero anterior a hoy se registra sin `motivoLoteDistinto`, con `loteFefoRecomendado` y `motivoLoteDistinto` a `null`.

### Tests for User Story 2

- [X] T011 [US2] Añadir casos: (a) stock actual con lote `L-HOY` y envase entregado `L-PASADO` sin `motivoLoteDistinto` en formación → 201, y la fila de `dispensacion` tiene `loteFefoRecomendado = null` y `motivoLoteDistinto = null`; (b) envase con caducidad 2026-10-12 y `fechaOriginal: '2026-10-10'` (hoy 2026-10-14) → sin `ENVASE_CADUCADO`; (c) envase con `caducidad: null` en formación → se registra igual que en vivo; (d) regresión en vivo: lote distinto sin motivo sigue fallando; en apps/api/test/dispensacion-retrospectiva.test.ts

### Implementation for User Story 2

- [X] T012 [US2] En `dispensarConReceta`, justo antes de `this.validarEnvases(...)`, hacer `if (pasada) loteRecomendado = null;` (sustituye al `manual ? null : loteRecomendado` del argumento, que pasa a `loteRecomendado`); así no se exige motivo y se guardan `loteFefoRecomendado` y `motivoLoteDistinto` a `null` (data-model.md). En la misma llamada, la fecha de caducidad: `...(pasada && s.fechaOriginal ? { hoy: s.fechaOriginal } : {})`. Actualizar los comentarios, en apps/api/src/servicios/dispensaciones.ts
- [X] T013 [P] [US2] En la pantalla de dispensación: ocultar la tarjeta «Lote recomendado FEFO» con `!manual && !modoRetrospectivo`; `loteDistinto` falso si `modoRetrospectivo`; añadir `modoRetrospectivo` a la `queryKey` de `ev` y enviar `retrospectivo: true` en el cuerpo de `/evaluar` cuando esté marcado; texto bajo la casilla: «Registra el lote y la caducidad del envase que se entregó ese día. Se comprueba con los tickets del TPV de esa fecha, no con las existencias de hoy.» (FR-009); mostrar el mensaje de `FECHA_ORIGINAL_INVALIDA` que ya traduce `packages/shared/src/i18n/errores.es.json`; en apps/web/src/paginas/dispensacion.tsx

**Checkpoint**: US1 y US2 funcionan; la pantalla ya no pide motivo en formación.

---

## Phase 5: User Story 4 - Validez de la receta en la fecha original (P1)

**Goal**: en formación la validez de la receta se valora en la fecha original, en la evaluación y en la revisión, y
`primeraDispensacionAt` guarda la fecha original (FR-010, FR-011; SC-005). «Receta caducada» sigue bloqueando como en vivo (defecto de forma, forzable con motivo).

**Independent Test**: receta válida en la fecha original pero caducada hoy → evalúa y dispensa sin `RECETA_CADUCADA`;
con fecha original fuera de plazo → bloquea.

### Tests for User Story 4

- [X] T014 [US4] Con una receta antimicrobiana emitida el 2026-10-01 (plazo 5 días, patrón de `recetaManualConfirmada` pero con origen normal y `modo: 'retrospectivo'`): (a) `fechaOriginal: '2026-10-04'` → `POST /evaluar` sin incidencia `RECETA_CADUCADA` y `POST /api/dispensaciones` 201; (b) `fechaOriginal: '2026-10-09'` → `RECETA_CADUCADA` y la dispensación 422 aunque se pida forzar; (c) tras dispensar la línea 1 con `fechaOriginal: '2026-10-04'`, `receta.primeraDispensacionAt` cae el 2026-10-04 (Europe/Madrid) y la línea 2 se evalúa desde ese día; (d) regresión en vivo: la misma receta sale caducada; (e) `POST /api/recetas/:id/validez` con el borrador en formación devuelve `caducada: false` y `fechaReferencia: '2026-10-04'`; en apps/api/test/dispensacion-retrospectiva.test.ts

### Implementation for User Story 4

- [X] T015 [US4] En `RecetasService.evaluacionDocumental`, cambiar `r.origen === 'manual' ? (fechaReferencia ?? conf.fechaOriginal) : null` por `this.entregaPasada(r.origen, conf.modo, retrospectivo) ? (fechaReferencia ?? conf.fechaOriginal) : null` (solo cuando no hay `primeraDispensacionAt`) en apps/api/src/servicios/recetas.ts
- [X] T016 [US4] En `RecetasService.validez`, cambiar `r.origen === 'manual' ? conf.fechaOriginal : null` por `this.entregaPasada(r.origen, conf.modo) ? conf.fechaOriginal : null` en apps/api/src/servicios/recetas.ts
- [X] T017 [US4] En `dispensarConReceta`, cambiar `const fechaRef = manual ? (s.fechaOriginal ?? null) : null` por `const fechaRef = pasada ? (s.fechaOriginal ?? null) : null`; con ello `evaluar`, `validarEnvases` y `primeraDispensacion(...)` reciben la fecha original; quitar el `hoy` duplicado de T012 si ya lo cubre `fechaRef`, en apps/api/src/servicios/dispensaciones.ts

**Checkpoint**: las tres historias P1 funcionan.

---

## Phase 6: User Story 3 - Sustitución y venta sin receta en modo formación (P2)

**Goal**: la sustitución y la venta sin receta en formación no leen el stock actual (FR-002; US3 escenarios 1 y 2).

**Independent Test**: sustitución aprobada con sustituto sin stock hoy, y venta sin receta con lote que no está hoy,
se registran en formación sin lote recomendado ni motivo.

### Tests for User Story 3

- [X] T018 [US3] Añadir casos: (a) sustitución aprobada (siguiendo el flujo de sustitución de los tests de apps/api/test/) con `stock: { <cnSustituto>: [] }` en formación → 201 y `loteFefoRecomendado = null`; (b) venta sin receta (`conReceta: false`, canal presencial) en formación con stock vacío y lote distinto sin motivo → 201; en apps/api/test/dispensacion-retrospectiva.test.ts

### Implementation for User Story 3

- [X] T019 [US3] En `dispensarConReceta`, rama `SUSTITUIR`: no llamar a `this.d.stock.lotes(cnPermitido, null)` ni a `proponerLotes` cuando `pasada` (dejar `loteRecomendado = null`) en apps/api/src/servicios/dispensaciones.ts
- [X] T020 [US3] En `dispensarSinReceta`, con `s.modo === 'retrospectivo'` (ya validado como habilitado y con fecha válida por T006): no leer `this.d.stock.lotes`, `recomendado = null`, y pasar `hoy: s.fechaOriginal` a `validarEnvases` en apps/api/src/servicios/dispensaciones.ts

**Checkpoint**: todas las historias funcionan.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T021 [P] Añadir o actualizar las entradas «modo formación / modo retrospectivo» y «entrega pasada» (alta manual o modo formación: sin stock actual, sin lote recomendado, validez y caducidad en la fecha original, fecha original entre emisión y hoy) en docs/glosario.md
- [X] T022 [P] Añadir una nota bajo User Story 2 que remita a specs/017 para existencias, lotes, validez y rango de la fecha original en modo formación, en specs/004-multi-rx-ticket-training-mode/spec.md
- [X] T023 Ejecutar `pnpm lint && pnpm typecheck && pnpm test` y `pnpm test:int` desde la raíz (package.json); todo en verde, incluidas las pruebas de alta manual sin modificar (SC-004)
- [ ] T024 Seguir la validación manual de specs/017-training-mode-skip-stock/quickstart.md con `pnpm dev`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)** → **Foundational (Phase 2)** → historias. T006/T007 (fecha original válida) deben estar antes de
  US4: sin ellos, mover la validez a la fecha original permitiría esquivar «Receta caducada».
- **US1 (Phase 3)**: tras Phase 2. Es el MVP.
- **US2 (Phase 4)**: tras Phase 2; mismo fichero que US1 en la API (recetas.ts/dispensaciones.ts): después de US1.
- **US4 (Phase 5)**: tras US2 (T017 toca `fechaRef`, que T012 también usa).
- **US3 (Phase 6)**: tras US4 (mismo fichero).
- **Polish**: al final.

### Within Each User Story

- Escribir el test primero y verlo fallar; después la implementación; después volver a ejecutar.
- Las tareas en `dispensaciones.ts` y `recetas.ts` son secuenciales entre sí (mismo fichero).

### Parallel Opportunities

- T002 (schemas.ts) en paralelo con T003 (recetas.ts).
- T013 (web) en paralelo con cualquier tarea de la API una vez hecho T002.
- T021 y T022 (documentación) en paralelo con todo lo demás.

## Parallel Example: User Story 2

```text
T012 en apps/api/src/servicios/dispensaciones.ts
T013 en apps/web/src/paginas/dispensacion.tsx      (en paralelo)
```

## Implementation Strategy

### MVP First

1. Phase 1 + Phase 2 (incluye la comprobación de la fecha original).
2. US1 (T008–T010): ya desaparece «Pendiente de stock» en formación y se comprueba la conciliación.

### Incremental Delivery

1. US2 → sin motivo de lote y caducidad en fecha original (incluye pantalla).
2. US4 → validez de la receta en fecha original.
3. US3 → sustituciones y venta sin receta.
4. Polish → un único PR `fix:` (constitución IV).

## Phase 8: Convergence

- [X] T025 Mostrar en la revisión (apps/web/src/paginas/revision.tsx) el error «fecha original no válida» cuando `POST /api/recetas/:id/validez` lo rechaza en modo formación; hoy la consulta falla en silencio y desaparece el aviso de validez per FR-012 (partial)
- [X] T026 Revisar y documentar en spec.md (FR-008, SC-004) que el alta manual ya no muestra el lote «(entregado)» como recomendado ni pide motivo de lote distinto en apps/web/src/paginas/dispensacion.tsx (antes se pedía y la API lo ignoraba), o restaurarlo per FR-008 (contradicts)
- [X] T027 Revisar y documentar que en el alta manual una dispensación con `sustitucionId` ahora sigue el camino de sustitución (`sustitucionPasada` en apps/api/src/servicios/dispensaciones.ts), y añadir una prueba en apps/api/test/dispensacion-alta-manual.test.ts si se mantiene per FR-008 (unrequested)
- [X] T028 Documentar en specs/017-training-mode-skip-stock/contracts/comportamiento-api.md que `POST /api/recetas/:id/evaluar` con `retrospectivo: true` es una vista previa que no guarda la evaluación ni deja registro de auditoría (apps/api/src/rutas/recetas.ts) per plan: contrato de evaluar (unrequested)
