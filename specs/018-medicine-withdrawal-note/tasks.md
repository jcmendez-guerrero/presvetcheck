---

description: "Task list for 018 — Albarán de retirada de medicamentos"
---

# Tasks: Albarán de retirada de medicamentos

**Input**: Design documents from `specs/018-medicine-withdrawal-note/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/api.md](contracts/api.md), [quickstart.md](quickstart.md)

**Tests**: included. The constitution (II. Testing discipline) and AGENTS.md require table-driven domain tests, MSW
for Siweb360 with error cases, and a Playwright smoke test. Write each test before its implementation and see it fail.

**Organization**: tasks are grouped by user story. US1 and US2 are both P1; US2 needs the withdrawals US1 creates.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1–US4 from spec.md
- Paths are repo-relative. R-numbers point to [research.md](research.md).

---

## Phase 1: Setup

**Purpose**: configuration and vocabulary every later task uses.

- [X] T001 Add `entries_and_withdrawals` to `SIWEB_STOCK_WRITE_MODE` (z.enum) and `WITHDRAWAL_LINK_WINDOW_DAYS` (int ≥ 1, default 7) in `packages/shared/src/config.ts`; in production `entries_and_withdrawals` must require `ENTRY_CUTOVER_DATE` like `entries_only` (R4)
- [X] T002 [P] Document both variables (description + default) in `.env.example`
- [X] T003 [P] Add «retirada», «albarán de retirada» and «alerta sanitaria» to `docs/glosario.md`
- [X] T004 [P] Add config tests for the new mode value, the production check and the default window in `packages/shared/test/config.test.ts`

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: shared types, pure rules and storage used by every story. No story work starts before this phase ends.

- [X] T005 Create `packages/shared/src/schemas/retirada.ts`: `MOTIVOS_RETIRADA` (CADUCADO, ALERTA_SANITARIA, DEVOLUCION_PROVEEDOR, ROTURA, ROBO_PERDIDA, OTRO), `TEXTO_MOTIVO_RETIRADA` (Spanish labels), and the zod bodies/responses of [contracts/api.md](contracts/api.md) (`LineaRetiradaBody`, `CrearRetiradaBody`, `AnularRetiradaBody`, `LotesRetiradaResponse`, `RetiradaResponse`, `ListaRetiradasQuery`); export from `packages/shared/src/index.ts`
- [X] T006 Add error codes `RETIRADA_CN_DESCONOCIDO`, `RETIRADA_REFERENCIA_ALERTA`, `RETIRADA_NOTA_OBLIGATORIA`, `RETIRADA_PROVEEDOR_OBLIGATORIO`, `RETIRADA_PROVEEDOR_MIXTO`, `RETIRADA_YA_ANULADA` to `packages/shared/src/codes.ts` (and their UI texts wherever `CODIGOS_ERROR` messages live)
- [X] T007 [P] Add `ALERTA_SANITARIA` («Alerta sanitaria», outflow only) to `MOTIVOS_JUSTIFICACION`, `TEXTO_MOTIVO` and `SOLO_SALIDA` in `packages/shared/src/schemas/stock-siweb.ts` (R12)
- [X] T008 [P] Write table-driven tests (`it.each`) in `packages/domain/test/retirada.test.ts` for: alert reference required, note required for OTRO, return to supplier needs one known supplier across all lines, units integer > 0, expiry with day `00` or month/year only → last day of month, number format `RET-2026-0001`, motivo → Siweb360 reason (CADUCADO→expiry, ROTURA→damage, ROBO_PERDIDA→theft, DEVOLUCION_PROVEEDOR→return_supplier, ALERTA_SANITARIA/OTRO→adjustment_negative)
- [X] T009 Implement `validarRetirada`, `normalizarCaducidad` (reuse the GS1/entry expiry helper in `packages/domain/src/fechas.ts` if it already does day-00), `numeroRetirada(anio, secuencia)` and `reasonSiweb(motivo)` as pure functions in `packages/domain/src/retirada.ts`, returning `DomainError` codes from T006; export from `packages/domain/src/index.ts`; make T008 pass
- [X] T010 Create Drizzle tables `retirada`, `retirada_linea`, `retirada_anulacion` per [data-model.md](data-model.md) in `packages/db/src/schema/retiradas.ts`; add `retiradaLineaId` (uuid null → retirada_linea) to `movimientoJustificacion` in `packages/db/src/schema/infra.ts`; export from `packages/db/src/schema/index.ts`
- [X] T011 Write migration `packages/db/migrations/0024_retiradas.sql` (renumber if another branch took 0024): the three tables, `unique (anio, secuencia)`, `unique (numero)`, `unique (retirada_id, numero)` on lines, `unique (retirada_id)` on cancellations, indexes on `retirada.fecha` and `retirada_linea (cn, lote)`, the append-only trigger of `0001_append_only_triggers.sql` on all three, the new `movimiento_justificacion.retirada_linea_id` column, and grants as in `0010_permisos_app.sql`/`0011_permisos_app_corregidos.sql`
- [X] T012 [P] Integration test in `packages/db/test/postgres.int.test.ts`: migration applies; `UPDATE`/`DELETE` on the three tables fails; a second cancellation of the same withdrawal fails

**Checkpoint**: shared types, pure rules and tables exist; `pnpm typecheck && pnpm test` green.

---

## Phase 3: User Story 1 - Registrar una retirada con su albarán (Priority: P1) 🎯 MVP

**Goal**: staff create a withdrawal note with lines pre-filled from the entries register, confirm it, get a number and
print it; confirmed notes can only be cancelled.

**Independent Test**: with a received lot (known expiry and supplier), register 2 units as «Caducado» and check the
printed note shows quantity, CIMAVet name, Código nacional, lot, expiry, reason and supplier (quickstart scenarios 1–2).

### Tests for User Story 1

- [X] T013 [P] [US1] API tests in `apps/api/test/retiradas.test.ts` (same harness as `apps/api/test/conciliacion.test.ts`): `GET /api/retiradas/lotes` returns CIMAVet name, lots with expiry and suppliers from finalized receptions and imported entries, `stock: null` when Siweb360 fails; 404 for unknown CN; `POST /api/retiradas` numbers sequentially, copies the CIMAVet name ignoring any client name, stores `aviso_stock` (`STOCK_INSUFICIENTE`, `STOCK_NO_CONSULTADO`) without blocking, rejects each validation code server-side, writes an `audit_event`; `POST /api/retiradas/:id/anular` inserts the cancellation, returns 409 the second time; empleado can create, roles without `operativa`/`admin` get 403
- [X] T014 [P] [US1] Concurrency integration test in a new `apps/api/test/retiradas.int.test.ts`: two simultaneous confirmations get consecutive numbers with no gap and no duplicate, and a failed confirmation leaves no gap — *done as «numeración en paralelo» in `apps/api/test/retiradas.test.ts` (10 parallel confirmations on PGlite; `apps/api` has no Testcontainers setup and Vitest's default include would run a `*.int.test.ts` there as a unit test). Uniqueness of (anio, secuencia) is enforced by the migration; a validation failure happens before the transaction, so it leaves no gap.*

### Implementation for User Story 1

- [X] T015 [US1] Create `RetiradasService` in `apps/api/src/servicios/retiradas.ts`: `lotes(cn)` (CIMAVet presentation by CN incl. deregistered; lots from `recepcion_linea` of non-open receptions + live `entrada_importada`, lot compared trimmed/case-insensitive, suppliers from `distribuidor`; live stock via the existing `StockPort` in `apps/api/src/puertos/`, `null` on failure) (R7, R8)
- [X] T016 [US1] In the same service, `confirmar(body, ctx)`: one transaction that validates with `validarRetirada`, resolves name/`nregistro` from CIMAVet, marks `origen_datos`, reads stock for `aviso_stock`, takes `pg_advisory_xact_lock`, computes `max(secuencia)+1` for the Madrid year (inject the clock), inserts header + lines, calls `appendAudit`; returns `{ id, numero, escrituraStock, recordatorios }` with `escrituraStock` = `'no_marcada' | 'desactivada'` for now (US2 adds `'encolada'`) (R2)
- [X] T017 [US1] In the same service, `anular(id, motivo, ctx)` (insert `retirada_anulacion` + audit, `RETIRADA_YA_ANULADA` if present, return reminders for lines with `actualizar_stock`) and `detalle(id)`
- [X] T018 [US1] Create `apps/api/src/rutas/retiradas.ts` with `GET /api/retiradas/lotes`, `POST /api/retiradas`, `GET /api/retiradas/:id`, `POST /api/retiradas/:id/anular` (zod schemas from T005, preHandlers `operativaYAdmin` / `lecturaRegistros` as in `apps/api/src/rutas/operativa.ts`, OpenAPI tags); register it in `apps/api/src/app.ts` next to `rutasRegistros`; make T013 and T014 pass
- [X] T019 [P] [US1] Add help texts (`actualizarStockRetirada`, motivos, alert reference) to `apps/web/src/lib/ayudas.ts`; the checkbox text mirrors `actualizarStock` but for outflows
- [X] T020 [US1] Create the new-withdrawal form in `apps/web/src/paginas/retiradas.tsx`: lines with `CampoEscaneo` (DataMatrix fills CN/lot/expiry like receptions), lot picker from `/api/retiradas/lotes`, read-only CIMAVet name, expiry and supplier pre-filled (editable only when the lot is not in the entries register), units, reason, conditional alert reference/note, stock warning, «Actualizar stock en Siweb360» checkbox ticked by default (reuse the checkbox pattern of `apps/web/src/paginas/recepciones.tsx`), confirm, then the stock reminder (same style as the post-dispensing reminder) and a link to the note
- [X] T021 [US1] Create the print view `apps/web/src/paginas/retirada-albaran.tsx` (route `/retiradas/$id`): header (number, date, author, note), line table (Unidades, Código nacional, Medicamento, Lote, Caducidad, Motivo, Proveedor), «Anulada» mark when cancelled, `@media print` CSS, «Imprimir / Descargar» button calling `window.print()`, cancel action with reason (R9)
- [X] T022 [US1] Register `/retiradas`, `/retiradas/nueva` and `/retiradas/$id` routes in `apps/web/src/main.tsx` and add a «Retiradas» navigation item in `apps/web/src/componentes/sidebar.tsx` (and the command palette) (visible to roles allowed by T018)
- [X] T023 [US1] Playwright smoke test `apps/web/e2e/retiradas.spec.ts` (helpers from `apps/web/e2e/helpers.ts`, `AUTH_MODE=dev`): create a one-line withdrawal from a seeded reception lot, confirm, see the number and the note

**Checkpoint**: US1 works alone with `SIWEB_STOCK_WRITE_MODE=off`.

---

## Phase 4: User Story 2 - La retirada llega sola a los registros y a la conciliación (Priority: P1)

**Goal**: withdrawals appear in the removals and psychotropics registers, ticked lines write the outflow to Siweb360
through the outbox, and the nightly reconciliation links Siweb360 movements so nothing is duplicated.

**Independent Test**: with a simulated Siweb360 history containing an outflow matching a withdrawal line, run the
reconciliation; the movement is linked `AUTO_RETIRADA` and stays out of the tray; the removals register shows one BAJA
(quickstart scenarios 3–4).

### Tests for User Story 2

- [X] T024 [P] [US2] Extend `packages/domain/test/conciliacion-movimientos.test.ts` (`it.each`): link by `MMX-RET-…-L{n}` note; unkeyed match by CN + lot (spaces/case) + `quantity = -unidades` within ±N days; outside the window → unlinked; two identical lines → oldest first, each once; a `sale_shipment` never matches a withdrawal; an inflow never matches
- [X] T025 [P] [US2] Outbox tests in `packages/siweb/test/siweb.test.ts` (MSW, `fixtures/`): withdrawal enqueued only for ticked lines in `entries_and_withdrawals`; payload has negative delta, lot, expiry, reason per motivo and the key in `notes`; 5xx → retry rules as entries; timeout → `needs_reconciliation`, never resent; 409 unlimited stock → `failed` `SIWEB_STOCK_ILIMITADO`; not sent without a valid write test with `salidaOk`; any other negative adjustment (e.g. a dispensation-shaped payload) still throws `SIWEB_SALIDAS_PROHIBIDAS`; `entries_only` never sends withdrawals
- [X] T026 [P] [US2] Extend `packages/siweb/test/prueba-escritura.test.ts`: result records `salidaOk` true only when the −1 adjustment is applied and visible in the history with its note
- [X] T027 [P] [US2] Reports tests: `packages/reports/test/exportaciones.test.ts` for `tablaBajas` with the new CADUCIDAD/PROVEEDOR columns and ordering; `packages/reports/test/registros.int.test.ts` for `bajas()` (BAJA per active line, BAJA + ANULACIÓN BAJA for cancelled ones, no second BAJA for an `AUTO_RETIRADA` movement) and `psicotropos()` (withdrawal of a psychotropic lowers the lot balance); *(`bajas()`/`psicotropos()` are tested through `RegistrosService` in `apps/api/test/retiradas.test.ts`: `packages/reports/test/registros.int.test.ts` does not compile today because `@testcontainers/postgresql` is not a dependency of `@mmx/reports`)*; in `apps/api/test/retiradas.test.ts`, the pending-in-Siweb360 query never returns imported withdrawals (`importacion_id` set) or cancelled ones, even past the window

### Implementation for User Story 2

- [X] T028 [US2] In `packages/siweb/src/outbox.ts`: `ModoEscritura` gains `entries_and_withdrawals`; add `OPERACION_RETIRADA = 'stock_adjustment_withdrawal'` and `claveRetirada(retiradaId, n)`; replace `exigirEntrada` with a per-operation guard (entries unchanged; withdrawals only `quantity < 0`, `delta`, reason from `reasonSiweb`, `MMX-RET-` key, mode `entries_and_withdrawals`; everything else `SIWEB_SALIDAS_PROHIBIDAS`); add `encolarRetirada(tx, retiradaId)` resolving variant via `siwebVariantMap` (unmapped → same pending-mapping handling as entries); dispatch and `verificarDudosos` handle the new operation; withdrawals require `salidaOk` on the valid write test (R3, R4)
- [X] T029 [US2] In `packages/siweb/src/prueba-escritura.ts` store `salidaOk` in the test result and expose it to `pruebaVigente` callers; adapt the admin result view in `apps/web/src/paginas/admin.tsx` to show «Salida comprobada»
- [X] T030 [US2] Call `encolarRetirada` inside the confirm transaction of `apps/api/src/servicios/retiradas.ts` and return `escrituraStock: 'encolada'` when anything was queued; pass the mode through `apps/api/src/crear-deps.ts`
- [X] T031 [US2] Make `apps/worker/src/jobs/outbox.ts` and `apps/worker/src/contexto.ts` send withdrawals only in `entries_and_withdrawals` (entries keep working in both entry modes); test in `apps/worker/test/jobs.test.ts`
- [X] T032 [US2] Extend `conciliarMovimientos` in `packages/domain/src/conciliacion-movimientos.ts`: context gains `lineasRetiradaClave: Map<clave, lineaId>`, `lineasRetiradaLibres: { id, cn, lote, unidades, confirmadaAt }[]` and `ventanaDias`; result gains `{ tipo: 'AUTO_RETIRADA', retiradaLineaId }`; keyed link first, then unkeyed for outflows that are not `sale_shipment`; make T024 pass (R5)
- [X] T033 [US2] In `packages/siweb/src/conciliacion-movimientos.ts` load withdrawal lines of non-cancelled, non-imported withdrawals (keys + unlinked ones), pass `WITHDRAWAL_LINK_WINDOW_DAYS`, and persist `AUTO_RETIRADA` justifications with `retiradaLineaId`; adapt `packages/siweb/test/conciliacion-movimientos.test.ts`
- [X] T034 [US2] Add «pendiente de dar de baja en Siweb360» to the pending tray: query in `apps/api/src/servicios/pendientes.ts` (unticked or not-written lines, no link, `confirmada_at + N días` passed, excluding imported withdrawals (`importacion_id` not null) and cancelled ones (with a `retirada_anulacion`); ticked lines with outbox `failed`/`needs_reconciliation` keep using the existing outbox tray) and the list in `apps/web/src/paginas/pendientes.tsx` linking to the note
- [X] T035 [US2] Extend `Baja` and `tablaBajas` in `packages/reports/src/entradas.ts` with `caducidad`, `proveedor`, `origen` and the CADUCIDAD/PROVEEDOR columns (empty for justified movements); keep the existing sort (R6)
- [X] T036 [US2] In `packages/reports/src/datos.ts` add withdrawal lines to `bajas()` (BAJA at `retirada.fecha`, ANULACIÓN BAJA at cancellation time, REFERENCIA = number, `origen: 'importado'` when `importacion_id`) and to `psicotropos()` (psychotropic `nregistro` only); make T027 pass
- [X] T037 [US2] Add a «Retiradas pendientes en Siweb360» section to the weekly report in `packages/reports/src/semanal.ts`, with the same exclusions as T034 (no imported, no cancelled withdrawals)

**Checkpoint**: US1 + US2 deliver the full P1 scope; quickstart scenarios 1–4 pass.

---

## Phase 5: User Story 3 - Consultar y reimprimir retiradas (Priority: P2)

**Goal**: find past withdrawals by date, reason, supplier, CN or lot and reprint them marked «Copia».

**Independent Test**: with three withdrawals of different reasons and suppliers, filter by «Alerta sanitaria» and a
supplier; only matching ones show; the reprint matches the original with «Copia».

- [X] T038 [P] [US3] API tests in `apps/api/test/retiradas.test.ts` for `GET /api/retiradas` filters (`desde`, `hasta`, `motivo`, `proveedor`, `cn`, `lote`) and the derived `estado`/`pendienteSiweb`/`importada` fields
- [X] T039 [US3] Implement `listar(filtros)` in `apps/api/src/servicios/retiradas.ts` and `GET /api/retiradas` in `apps/api/src/rutas/retiradas.ts` (`lecturaRegistros`)
- [X] T040 [US3] Add the filterable list to `apps/web/src/paginas/retiradas.tsx` (reuse the table/filter pattern of `apps/web/src/paginas/recepciones-tabla.tsx`), with state badges and a link to the print view
- [X] T041 [US3] Show «Copia» on the print view in `apps/web/src/paginas/retirada-albaran.tsx` on every opening except the one right after confirming (the confirm flow navigates with a `?original=1` search param; nothing is stored), keeping «Anulada» when cancelled

**Checkpoint**: US3 works on top of US1.

---

## Phase 6: User Story 4 - Importar retiradas desde un fichero (Priority: P2)

**Goal**: import past withdrawals from Excel/CSV with preview, per-row errors, CIMAVet validation, pre-fill from the
entries register and whole-import cancellation.

**Independent Test**: import 5 rows (one unknown CN): preview flags it; after fixing, 5 lines «importado» appear in the
removals register; cancelling the import cancels them all (quickstart scenario 5).

- [X] T042 [P] [US4] Tests in `packages/reports/test/importar.test.ts` for `analizarRetiradas`: recognised headers (template and visible-text reasons), missing columns, invalid dates/units, unknown reason, alert reference/note rules, a «Devolución a proveedor» row without a known supplier is a row error (FR-007), grouping by (FECHA, PROVEEDOR)
- [X] T043 [P] [US4] API tests in `apps/api/test/flujos.test.ts`: `tipo = 'retiradas'` preview without saving; unknown CN → row error; missing expiry/supplier filled from the entries register with a warning; import creates numbered withdrawals with `importacion_id`, `actualizar_stock = false`, nothing queued in the outbox; cancelling the import inserts one cancellation per withdrawal; a 100-row file is analysed and imported in under 1 minute (SC-006)
- [X] T044 [US4] Implement `analizarRetiradas` and the downloadable template headers in `packages/reports/src/importar.ts` (columns FECHA, CÓDIGO NACIONAL, LOTE, CADUCIDAD, UNIDADES, MOTIVO, PROVEEDOR, REFERENCIA ALERTA, NOTA) (R10)
- [X] T045 [US4] Support `tipo: 'retiradas'` in `apps/api/src/servicios/importaciones.ts` (`analizar`, `vistaPrevia`, `importar`, `anular`), reusing `RetiradasService` numbering and insert code from T016 so imported and manual withdrawals share one path; update the route schemas in `apps/api/src/rutas/registros.ts`
- [X] T046 [US4] Add «Retiradas» to the import type selector and template headers in `apps/web/src/paginas/registros.tsx` (`ImportarAnteriores`)

**Checkpoint**: all four stories work independently on top of the foundation.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T047 [P] Write `docs/adr/0019-escritura-salidas-retirada.md` (renumber if taken): the constitution 1.2.0 exception, the per-operation guard, the mode, the write test `salidaOk`, cancellation without automatic stock return
- [X] T048 [P] Update `SPEC.md`, opening only the sections touched (`grep -n '^## ' SPEC.md`): §5.2.4 mode values `off | entries_only | entries_and_withdrawals`, withdrawals as the only outflow the app writes, and the link window; §6 the `retirada`, `retirada_linea`, `retirada_anulacion` tables and `movimiento_justificacion.retirada_linea_id`; §7 the `/api/retiradas` endpoints and import `tipo = 'retiradas'`; §8 the «Retiradas» screen, the print view and the new CADUCIDAD/PROVEEDOR columns of the removals register
- [X] T049 [P] Add a «Retiradas» help section to `packages/shared/src/ayuda/secciones.ts` (how to withdraw, the checkbox, importing)
- [X] T050 Check no personal data reaches logs/errors in the new service and routes (`apps/api/src/servicios/retiradas.ts`, `apps/api/src/rutas/retiradas.ts`) and that UI texts say «Código nacional», never «CN»
- [X] T051 Run `pnpm lint && pnpm typecheck && pnpm test && pnpm test:int` and walk through [quickstart.md](quickstart.md)

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: none.
- **Foundational (Phase 2)**: after Setup; blocks every story.
- **US1 (Phase 3)**: after Foundational. MVP.
- **US2 (Phase 4)**: after US1 (needs confirmed withdrawals; T030 edits the US1 service).
- **US3 (Phase 5)**: after US1; independent of US2 (its `pendienteSiweb` flag is simply false until US2 lands).
- **US4 (Phase 6)**: after US1 (reuses its numbering/insert path); independent of US2 and US3.
- **Polish (Phase 7)**: after the stories you ship.

### Within each story

Tests first (must fail), then storage/services, then routes, then UI. T015 → T016 → T017 → T018 are sequential (same
file). T028 before T030 and T031; T032 before T033; T035 before T036.

### Parallel Opportunities

- Phase 1: T002, T003, T004 together after T001.
- Phase 2: T007 and T008 together; T012 once T011 exists.
- US1: T013, T014, T019 together; T021 alongside T020 once T018 exists.
- US2: T024–T027 together; then T029, T032, T035 in parallel (different packages).
- After US1: US3 and US4 can be built in parallel by different people.

## Parallel Example: User Story 2

```text
Task: "T024 conciliación tests in packages/domain/test/conciliacion-movimientos.test.ts"
Task: "T025 outbox tests in packages/siweb/test/siweb.test.ts"
Task: "T026 write-test tests in packages/siweb/test/prueba-escritura.test.ts"
Task: "T027 reports tests in packages/reports/test/"
# then
Task: "T029 salidaOk in packages/siweb/src/prueba-escritura.ts"
Task: "T032 AUTO_RETIRADA in packages/domain/src/conciliacion-movimientos.ts"
Task: "T035 Baja columns in packages/reports/src/entradas.ts"
```

## Implementation Strategy

### MVP first

1. Phases 1–2.
2. Phase 3 (US1) with `SIWEB_STOCK_WRITE_MODE=off`: withdrawals are registered and printed; staff remove stock by
   hand. **Stop and validate** with quickstart scenarios 1–2.
3. Phase 4 (US2): registers, matching and the optional Siweb360 write. Turn on `entries_and_withdrawals` in production
   only after a write test with `salidaOk`.

### Incremental delivery

US1 → US2 (full P1) → US3 and US4 in any order. One PR per phase, Conventional Commits (`feat(retiradas): …`).

## Phase 8: Convergence

- [X] T052 [US1] Offer every existing supplier in the withdrawal form's supplier select, not only the suppliers known for the CN's lots: load `/api/recepciones/proveedores` in `apps/web/src/paginas/retiradas.tsx` (keep «Desconocido» as default for unknown lots), and in `RetiradasService.prepararLineas` (`apps/api/src/servicios/retiradas.ts`) map a typed supplier name that matches an existing `distribuidor` (case/accents ignored) to its `distribuidorId`; add an API test in `apps/api/test/retiradas.test.ts` per FR-005 / US1/AC3 (partial)
- [X] T053 [US2] After confirming, when `escrituraStock` is `desactivada` (or some ticked lines could not be queued), say explicitly in `apps/web/src/paginas/retiradas.tsx` that Siweb360 stock has not been updated, above the manual reminder list per US2/AC8 (partial)

## Phase 9: Convergence

- [X] T054 [US2] On cancelling a withdrawal, mark its still-`pending`, unlocked outbox rows (`lockedAt is null`) as `ESTADO_SUPERADO` in the same transaction in `RetiradasService.anular` (`apps/api/src/servicios/retiradas.ts`), and leave those lines out of the "dar la entrada a mano" reminders; add an API test in `apps/api/test/retiradas.test.ts` (confirm with the outflow queued, cancel, expect the row `superseded` and no reminder) per FR-009, FR-010a (contradicts)
- [X] T055 [US2] Build the app-outflow match key with `claveRetirada(retiradaId, numero)` instead of a hand-written template in `lineasRetiradaConciliables` (`packages/siweb/src/conciliacion-movimientos.ts`) per FR-011 (partial)
- [X] T056 [US2] Treat a line whose outbox row is still `pending` past `WITHDRAWAL_LINK_WINDOW_DAYS` as `pendiente` in `estadosLineasRetirada`, and in `lineasRetiradaPendientes` exclude only lines with a `sent`/`resolved_manually` row (`packages/db/src/retiradas.ts`); extend the real-PG test in `packages/db/test/postgres.int.test.ts` per FR-012 (partial)

## Phase 10: Convergence

- [X] T057 [US2] Refuse `reenviar` in `OutboxService.resolver` (`packages/siweb/src/outbox.ts`) for an `OPERACION_RETIRADA` row whose withdrawal has a `retirada_anulacion` row (`DomainError('CONFLICTO')`); add a test in `packages/siweb/test/siweb.test.ts` (failed outflow, cancel, resend is rejected and nothing is sent) per FR-009, FR-010a (contradicts)
- [X] T058 [US2] Stop telling staff to remove by hand units the app may still send: return an `enCola` flag for lines with a `pending` outbox row from `lineasRetiradaPendientes` (`packages/db/src/retiradas.ts`), and show them in `apps/web/src/paginas/pendientes.tsx` and section 5d of `packages/reports/src/semanal.ts` as queued («no la des a mano: falta la prueba de escritura»); cover both cases in `packages/db/test/postgres.int.test.ts` per SC-007, FR-010 (contradicts)
- [X] T059 [US2] In `lineasRetiradaConciliables` (`packages/siweb/src/conciliacion-movimientos.ts`) also offer lines whose outbox row is `failed` or `resolved_manually` for matching by CN, batch and units, keeping their `MMX-RET` key match; add a test (failed outflow, manual removal, movement linked as `AUTO_RETIRADA`, one single BAJA) per FR-014, SC-004 (contradicts)
- [X] T060 [US2] Let a manual removal made after the link window still link to its withdrawal line: in `conciliarMovimientos` (`packages/domain/src/conciliacion-movimientos.ts`) apply `ventanaDias` only to movements before the confirmation; first amend FR-011 in `spec.md` and R5 in `research.md`, which today limit both sides, and update the «8 días después» case in `packages/domain/test/conciliacion-movimientos.test.ts` per FR-012, SC-003 (partial)
- [X] T061 [US1] Fill in expiry and supplier from the entries register when the batch comes from a scan or was typed before the CN lookup ended: apply the `elegirLote` proposal when `buscar` resolves in `apps/web/src/paginas/retiradas.tsx`; extend `apps/web/e2e/retiradas.spec.ts` per FR-004, SC-002 (partial)
- [X] T062 [US1] Do not keep another batch's data while typing (`A1` on the way to `A12`): in `apps/web/src/paginas/retiradas.tsx` propose on leaving the batch field and replace or clear only the expiry and supplier that were filled automatically, never what the person chose; cover it together with T061 per FR-004, FR-005 (contradicts)
- [X] T063 [US1] In `RetiradasService.prepararLineas` (`apps/api/src/servicios/retiradas.ts`) map typed supplier names to their `distribuidorId` before calling `validarRetirada`, and compare names with `normalizeText` in `claveProveedor` (`packages/domain/src/retirada.ts`); add an API test (a return with the supplier picked on one line and typed on the other is accepted) and a domain case with accents per FR-007, FR-022 (contradicts)
- [X] T064 [US1] Accept a 7-digit national code (check digit) by keeping its first 6 digits in `LineaRetiradaBody` (`packages/shared/src/schemas/retirada.ts`) and in `GET /api/retiradas/lotes` (`apps/api/src/rutas/retiradas.ts`), as the rest of the app does; add an API test per US1/AC1, FR-003 (partial)
- [X] T065 [US4] Number imported withdrawals with the Europe/Madrid year of `confirmada_at`, not of `fecha`, in `RetiradasService.insertar` (`apps/api/src/servicios/retiradas.ts`), and update the `RET-2025-…` expectations in `apps/api/test/flujos.test.ts` per spec Assumptions (numbering), data-model `anio` (contradicts)
- [X] T066 [US3] Apply the motive, supplier, CN and batch filters of `RetiradasService.listar` (`apps/api/src/servicios/retiradas.ts`) in the query, before the 500-row limit, keeping the batch and supplier comparison case-insensitive; add a test where the match is older than the 500 newest withdrawals per FR-017, SC-005 (partial)
- [X] T067 [US4] Keep the «importado» mark of imported withdrawals in the psychotropics register: carry `origen` through `psicotropos()` (`packages/reports/src/datos.ts`) as `tablaBajas` does; add a test in `packages/reports/test` per FR-023 (partial)
- [X] T068 Merge `ultimaPruebaEscritura` and `ultimaPruebaSalida` (`packages/siweb/src/prueba-escritura.ts`) into one query with the `salidaOk` check as an option, without changing behaviour per plan: Maintainability (partial)

## Phase 11: Convergence

- [X] T069 [US2] Show failed and doubtful withdrawal outflows in the shared review tray: make `GET /api/outbox/revision` (`apps/api/src/rutas/operativa.ts`) also return `OPERACION_RETIRADA` rows of non-cancelled withdrawals, with CN, name, batch and units from `retirada_linea` and which operation it is, and word them as outflows in `EnviosSiwebEnRevision` (`apps/web/src/paginas/pendientes.tsx`: «Lo he dado de baja a mano en Siweb360», never «dado de alta»); today `lineasRetiradaPendientes` leaves these lines out because it assumes that tray shows them; add an API test in `apps/api/test/retiradas.test.ts` (failed outflow listed, closed as `resuelto_a_mano`) per US2/AC7, FR-012 (partial)
- [X] T070 [US2] Refuse `reenviar` in `OutboxService.resolver` (`packages/siweb/src/outbox.ts`) when the withdrawal line already has a current `AUTO_RETIRADA` link to a Siweb360 movement (by key or by CN, batch and units), since the units already left; extend the resend test in `packages/siweb/test/siweb.test.ts` per SC-007, FR-010 (contradicts)
- [X] T071 [US2] Keep the registers right when a withdrawal whose stock left Siweb360 is cancelled: first amend FR-011 in `spec.md` and R5 in `research.md`, then in `lineasRetiradaConciliables` (`packages/siweb/src/conciliacion-movimientos.ts`) and `conciliarMovimientos` (`packages/domain/src/conciliacion-movimientos.ts`) (a) link an app outflow by its `MMX-RET` key even if the withdrawal was cancelled before the nightly run, and (b) link once, to the cancelled line, the manual re-entry of the same CN, batch and units made after the cancellation, so that neither needs a motive that adds a second BAJA or an ALTA on top of the ANULACIÓN BAJA; add domain cases and a psychotropics balance test (5 received, 2 withdrawn, cancelled, 2 re-entered by hand: balance 5, today 7) per FR-011, FR-015, SC-004 (contradicts)

## Phase 12: Convergence

- [X] T072 [US2] Close a withdrawal outflow as `resolved_manually` for both `revisado` and `resuelto_a_mano` in `OutboxService.cerrar` (`packages/siweb/src/outbox.ts`), so that a manual removal still links by CN, batch and units and needs no motive that adds a second BAJA; entries keep `sent` for `revisado`; add a test (failed outflow, manual removal, closed as `revisado`, movement linked as `AUTO_RETIRADA`) per FR-014, SC-004 (contradicts)
- [X] T073 [US2] Leave withdrawal lines that already have a linked outflow (`lineasVinculadas`) out of `GET /api/outbox/revision` (`apps/api/src/rutas/operativa.ts`), so nobody removes the same units again; add an API test in `apps/api/test/retiradas.test.ts` per SC-007, FR-012 (contradicts)
- [X] T074 [US2] Give a queued withdrawal outflow a way out when sending is turned off: let `OutboxService.cerrar` (`packages/siweb/src/outbox.ts`) accept, only as `resuelto_a_mano`, a `pending` `OPERACION_RETIRADA` row that is not locked by the dispatcher; return its outbox id from `lineasRetiradaPendientes` (`packages/db/src/retiradas.ts`) and add the button with its note next to the «En cola» text in `apps/web/src/paginas/pendientes.tsx`; test that a closed row is never sent and a locked one is refused per FR-010, FR-012 (partial)
- [X] T075 [US2] Keep doubtful (`needs_reconciliation`) outflows of cancelled withdrawals in `GET /api/outbox/revision` (`apps/api/src/rutas/operativa.ts`) and hide only the `failed` ones, so staff check whether the units left before re-entering them; extend the API test in `apps/api/test/retiradas.test.ts` per US2/AC7, FR-010a (partial)
- [X] T076 [US1] Do not lose a pack when two are scanned before the first reply arrives: choose the target line inside the `setLineas` updater in `escanear` (`apps/web/src/paginas/retiradas.tsx`); add a case to `apps/web/e2e/retiradas.spec.ts` with two scans in flight per US1/AC1, FR-002 (partial)
- [X] T077 [US1] Ignore a late lookup error for a national code that has since changed: apply the `x.cn.trim() === cn` check in the `catch` of `buscar` (`apps/web/src/paginas/retiradas.tsx`) per US1/AC1, FR-003 (partial)
- [X] T078 [US1] Compare imported supplier names with `normalizeText` in `RetiradasService.lotesConocidos` (`apps/api/src/servicios/retiradas.ts`), so one supplier written with and without accents counts once and is filled in; add an API test per FR-004, SC-002 (partial)

## Phase 13: Convergence

- [X] T079 [US2] Keep reminding about a withdrawal line closed by hand (`resolved_manually`) until an outflow is linked to it: stop excluding that status in `lineasRetiradaPendientes` and report it as `pendiente` past `WITHDRAWAL_LINK_WINDOW_DAYS` (`en_plazo` before) instead of `enviada` in `estadosLineasRetirada` (`packages/db/src/retiradas.ts`), since «Sacar de la cola: la doy de baja a mano» closes the row before the units are removed; this replaces the `resolved_manually` exclusion of T056; extend `packages/db/test/postgres.int.test.ts` (closed by hand and unlinked: listed; linked: not listed) per FR-012, US2/AC3 (partial)
- [X] T080 [US2] Do not tell staff to remove stock for a cancelled withdrawal: in `RetiradasService.detalle` (`apps/api/src/servicios/retiradas.ts`) and the Siweb360 column of `apps/web/src/paginas/retirada-albaran.tsx`, never show a line of a cancelled withdrawal as `pendiente` or `en_plazo`, and keep `vinculada`/`enviada` when its outflow was given; add an API test in `apps/api/test/retiradas.test.ts` (cancelled before and after the window) per FR-009, FR-012 (contradicts)
- [X] T081 [US2] Make section «6 Discrepancias» of the weekly report (`packages/reports/src/semanal.ts`) list the same outbox rows as the review tray, using `enviosPorRevisar` (`packages/db/src/retiradas.ts`), so it leaves out withdrawal outflows already linked and failed ones of cancelled withdrawals; add a test per FR-012, SC-007 (partial)
- [X] T082 [US3] Show «COPIA» on any later opening of a withdrawal note, also when the page is reloaded or its link is reused: keep the original mark only for the opening right after confirming and remove `original=1` from the address (`apps/web/src/paginas/retirada-albaran.tsx`, `apps/web/src/paginas/retiradas.tsx`, `apps/web/src/main.tsx`); extend `apps/web/e2e/retiradas.spec.ts` with a reload per FR-017, US3/AC2 (partial)

## Phase 14: Convergence

- [X] T083 [US2] Let staff link a Siweb360 outflow to a withdrawal line by hand when batch or units do not match (3 withdrawn, removed as 2 + 1 or without batch): offer in `candidatosVinculo` (`packages/siweb/src/conciliacion-movimientos.ts`) the lines of current, non-imported withdrawals with the same national code whose outflow the app did not give and that still have units to link; accept a new `VINCULO_RETIRADA` body in `JustificarMovimientoBody` (`packages/shared/src/schemas/stock-siweb.ts`), validate it in the API and save it as `AUTO_RETIRADA` with `retiradaLineaId` and its actor (the 0024 CHECK already allows it, no migration); refuse a movement with more units than the line has left; count a line as `vinculada` only when its linked outflows add up to its units (`lineasVinculadas`, `packages/db/src/retiradas.ts`) and keep partly linked lines out of the automatic match by units; show the option in `apps/web/src/paginas/pendientes.tsx` and regenerate `apps/api/openapi.json`; test 2 + 1 (pending after the first, linked after the second, one single BAJA), an outflow without batch and too many units per FR-012, FR-014, SC-004 (partial)
- [X] T084 [US2] Make «Sí se aplicó» follow the same rule as closing by hand: in `OutboxService.resolver` (`packages/siweb/src/outbox.ts`) save `confirmar_aplicada` of an `OPERACION_RETIRADA` row as `resolved_manually` instead of `sent`, so an outflow given by hand can still be linked and the reminder stays until one is; add a test in `packages/siweb/test/siweb.test.ts` (withdrawal → `resolved_manually`, receipt still `sent`) per FR-011, FR-012 (contradicts)
- [X] T085 [US2] Do not claim the app removed units it may not have removed when a withdrawal is cancelled: in `RetiradasService.anular` (`apps/api/src/servicios/retiradas.ts`) also include the lines whose outflow given by hand is already linked, and change the message in `apps/web/src/paginas/retirada-albaran.tsx` to «Comprueba en Siweb360 si estas unidades se dieron de baja. Si es así y vuelven al stock, da la entrada a mano.»; extend `apps/api/test/retiradas.test.ts` (unticked line already linked: reminded; unticked and not linked: not reminded) per FR-010a (partial)
- [X] T086 [US2] Show a true reason for a queued outflow discarded by a cancellation: change the `superseded` text of `TEXTO_ENVIO` (`apps/web/src/paginas/admin.tsx`), which today talks about a newer cost, to «No enviado: ya no hace falta», valid for both cases per FR-009, FR-019 (partial)

## Phase 15: Convergence

- [X] T087 [US2] Let one Siweb360 outflow cover several withdrawal lines (5 units removed at once for lines of 3 and 2), so nobody has to explain it with a reason that adds a second BAJA: in `candidatosVinculo` and `justificarMovimiento` (`packages/siweb/src/conciliacion-movimientos.ts`) also offer lines with fewer units left than the movement, and accept in `VINCULO_RETIRADA` (`packages/shared/src/schemas/stock-siweb.ts`) a list of lines whose units left add up exactly to the movement (a single line may still have more units left); save one `AUTO_RETIRADA` row per line in one transaction, lock the lines in a fixed order, make a later replacement of the justification supersede all its rows, and count per line never more than its own units (`unidadesVinculadas`, `packages/db/src/retiradas.ts`); let staff pick several lines in `apps/web/src/paginas/pendientes.tsx` and regenerate `apps/api/openapi.json`; test 3 + 2 with one movement of 5 (both linked, no extra BAJA), a list that does not add up and a replacement per FR-014, SC-004 (partial)
- [X] T088 [US2] Let staff link by hand the stock entries given after cancelling a withdrawal when they do not match by themselves (3 units returned as 2 + 1, without batch, or only part of the line had left): in `candidatosVinculo` offer, for an entry that is not `purchase_receipt` or `return_customer` and is later than the cancellation, the lines of cancelled, non-imported withdrawals with linked outflow units not yet returned, and save it as `AUTO_RETIRADA`; keep partly returned lines out of the automatic match (`lineasRetiradaConciliables`); test with a psychotropic that 2 + 1 leaves the batch balance unchanged and that more units than left are refused per FR-011, FR-015 (partial)
- [X] T089 [US2] Show in the review tray only the units of a withdrawal line still to be removed: in `GET /api/outbox/revision` (`apps/api/src/rutas/operativa.ts`) subtract the units already linked (`unidadesVinculadas`), so staff do not remove them again; add an API test in `apps/api/test/retiradas.test.ts` (failed outflow of 3 with 2 linked shows 1) per FR-012 (partial)
- [X] T090 [US2] Update the withdrawals help (`packages/shared/src/ayuda/secciones.ts`): after cancelling, check in Siweb360 whether the units left before giving the entry; and a removal that did not match by itself is linked to its withdrawal from «Movimientos de Siweb360 sin justificar», not explained with a reason per FR-010a, FR-019 (partial)
