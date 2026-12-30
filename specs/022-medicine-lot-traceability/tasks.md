---
description: 'Task list for 022 — Trazabilidad de medicamentos por lote'
---

# Tasks: Trazabilidad de medicamentos por lote

**Input**: Design documents from `specs/022-medicine-lot-traceability/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/api.md](contracts/api.md), [contracts/ui.md](contracts/ui.md), [quickstart.md](quickstart.md)

**Tests**: included. The constitution (II. Testing discipline) and AGENTS.md require them. Write each test before its
implementation and see it fail. Test data is always invented.

**Organization**: tasks are grouped by user story. US1 and US2 are both P1. US2, US3 and US4 add to the page US1 creates.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1–US4 from spec.md
- Paths are repo-relative. R-numbers point to [research.md](research.md).

---

## Phase 1: Setup

**Purpose**: the base this feature builds on.

- [x] T001 Confirm specs/020 is merged into `main`, then merge `main` into this branch; check that `packages/reports/src/ficha.ts` and `packages/shared/src/schemas/registros.ts` exist. If 020 is not merged, stop and ask the user: do not copy its code (R3)
- [x] T002 [P] Add «trazabilidad», «recorrido de un lote» and «saldo según los registros» to `docs/glosario.md`

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: shared types, the per-medicine filter and the pure calculation. No story work starts before this phase ends.

- [x] T003 Move `claveLote` (trim + lowercase) to `packages/shared/src/text.ts`; delete the copies in `packages/domain/src/conciliacion-movimientos.ts` and `apps/api/src/servicios/retiradas.ts` and import the shared one; behaviour unchanged (R2)
- [x] T004 Create `packages/shared/src/schemas/trazabilidad.ts` with zod schemas and inferred types from [data-model.md](data-model.md): `MovimientoTraza` (extends `MovimientoFicha`), `Recorrido`, `AvisoTraza`, `ResultadoBusqueda`, the search body and lot query, and the Spanish warning texts (shared by page and report) of [contracts/api.md](contracts/api.md) and [contracts/ui.md](contracts/ui.md) (real calendar dates, `hasta >= desde`); export from `packages/shared/src/index.ts`
- [x] T005 Write failing integration tests in `packages/reports/test/registros.int.test.ts` for the optional `cns` filter on `entradas`, `salidas` and `bajas`: only that medicine is returned, 6- and 7-digit codes match, a code stored with surrounding spaces matches, an empty list returns nothing, and calling without the filter returns the same rows as before
- [x] T006 In `packages/reports/src/datos.ts` add the optional `cns?: string[]` filter, in SQL on the first six digits, to `entradas`, `salidas`, `bajas` and their private helpers (`salidasImportadas`, `retiradasComoBajas`, `justificadosConMotivo`); add a public `altas(desde, hasta, { cns })` over `justificadosConMotivo(…, 'entrada')`; make T005 pass without editing existing register tests (R1, R5)
- [x] T007 Fill the new optional fields in `packages/reports/src/datos.ts`: `Salida.recetaId`, `serie`, `fechaAnulacion` (declared in `packages/reports/src/salidas.ts`) and `Baja.retiradaId`, `empleado` (declared in `packages/reports/src/entradas.ts`); exported columns must not change, so `packages/reports/test/exportaciones.test.ts` passes untouched
- [x] T008 Write failing table-driven tests (`it.each`) in `packages/reports/test/trazabilidad.test.ts` for `trazarRecorrido`: balance 10 − 2 − 1 − 3 = 4; cancelled sale visible but not counted; cancelled withdrawal subtracts in its own group; `AB12` / `ab12` are one lot and `AB-12` is another; two suppliers give two origins; fractions flagged, not added; altas add to the balance but are not an origin; each warning (`SIN_ENTRADA`, `SALDO_NEGATIVO`, `CADUCIDADES_DISTINTAS`, `MOVIMIENTOS_SIN_LOTE` with its count) and two at once; serial number links a sale to an entry only when exactly one entry has it; same-day order puts entries first; imported and non-prescription movements have no `documento`; a substitution carries the prescribed medicine; `referencia` and `motivo` per movement type as in the data-model.md table (a withdrawal gives its `RET-` number, not the reason); every invariant in data-model.md
- [x] T009 Export `totalesDe` from `packages/reports/src/ficha.ts` and implement the pure `trazarRecorrido()` in `packages/reports/src/trazabilidad.ts` (no I/O, no clock); export it from `packages/reports/src/index.ts`; make T008 pass (R4, R5, R13)

**Checkpoint**: `pnpm typecheck && pnpm test` green; official registers and exports unchanged.

---

## Phase 3: User Story 1 - Buscar un lote y ver de dónde vino y a dónde fue (Priority: P1) 🎯 MVP

**Goal**: staff scan or type what they know and see where the lot came from and every place it went, as a list.

**Independent Test**: a lot with 10 units received, 2 sold with prescription, 1 without and 3 withdrawn shows its
supplier, delivery note, the three exits and a balance of 4 (quickstart 1–3, 7, 10, 11).

### Tests for User Story 1

- [x] T010 [P] [US1] Write failing integration tests in a new `packages/reports/test/trazabilidad.int.test.ts` for `buscarLotes` on PostgreSQL 16: one case per field and source in the R7 table (lot, code, name and supplier without accents, serial, delivery note, prescription, withdrawal); the same lot in two medicines gives two results; cancelled imports and open or discarded receptions are not found; rows without lot or code are returned with nulls; `%`, `_` and `\` are literal; searching an invented owner's name, phone or ID number finds nothing (FR-006); date filter edges in Europe/Madrid; 51 matches return 50 and `hayMas`
- [x] T011 [P] [US1] Write failing API tests in a new `apps/api/test/trazabilidad.test.ts`: search and lot endpoints return the shapes in contracts/api.md for the three roles and 401 without a user; totals equal the sums of `/api/registros/entradas`, `/todas-salidas` and `/bajas` for that lot (SC-004); 404 for an unknown lot; 400 for a short query or `hasta < desde`; no response contains owner data, checked against an invented owner linked to the sale; `registrosDesde` is the oldest stored movement; a lot containing `/` works

### Implementation for User Story 1

- [x] T012 [US1] Add `buscarLotes({ q, desde, hasta })` and `registrosDesde()` to `RegistrosService` in `packages/reports/src/datos.ts`: one `UNION ALL` over the six sources with the comparisons of R7, accents removed with `translate` (not `unaccent`), wildcards escaped, at most 50 pairs plus `hayMas`; make T010 pass
- [x] T013 [US1] Create `TrazabilidadService` in `apps/api/src/servicios/trazabilidad.ts`: `buscar()` (pairs from T012, then balance and first/last movement from the registers filtered by those codes and `trazarRecorrido`, newest first) and `recorrido(cn, lote)` (all kept history, catalogue name or last movement's name, `generado` from the injected clock and current user, `NO_ENCONTRADO` when empty)
- [x] T014 [US1] Create `apps/api/src/rutas/trazabilidad.ts` with `POST /api/trazabilidad/buscar` and `GET /api/trazabilidad/recorrido` (JSON only for now), roles `ROLES.lecturaRegistros`, `Cache-Control: no-store`; register it in `apps/api/src/app.ts`; make T011 pass
- [x] T015 [US1] Create `apps/web/src/paginas/trazabilidad.tsx`: search with `CampoEscaneo` following R8 (code and lot open the trace; a scan with only the medicine searches its code; typed text is searched as written), optional dates, results, and the empty, error and more-than-50 states with the texts of [contracts/ui.md](contracts/ui.md); the query text never goes into the URL
- [x] T016 [US1] In `apps/web/src/paginas/trazabilidad.tsx` add the trace for `?cn=&lote=`: header, warnings, and the movements table with links only to documents the role can open (R12); «No es el stock actual» next to the balance
- [x] T017 [US1] Add the `/trazabilidad` route with validated `cn` and `lote` to `apps/web/src/main.tsx`, and the «Trazabilidad» entry for the three roles to `apps/web/src/componentes/sidebar.tsx` («Registros y Consultas») and `apps/web/src/componentes/comando-buscar.tsx`
- [x] T018 [US1] Write `apps/web/e2e/trazabilidad.spec.ts`: search by lot, open the trace, check supplier, exits and balance, open the linked withdrawal, reload the URL, and the no-results text; include a mocked lot without entry that shows «No consta la entrada» and no supplier, and a run as administración that sees the withdrawal link but none to recipes or receptions (FR-013)

**Checkpoint**: US1 works on its own and can be demonstrated.

---

## Phase 4: User Story 2 - Informe de trazabilidad para entregar (Priority: P1)

**Goal**: print or download a report of the lot for an authority or supplier, without owner data.

**Independent Test**: the report of a lot with entries, exits and a cancellation matches the registers and contains no
owner data (quickstart 5, 6).

### Tests for User Story 2

- [x] T019 [P] [US2] Add failing cases to `packages/reports/test/trazabilidad.test.ts` for `tablasTrazabilidad()`: sheets Resumen, Entradas (with altas), Salidas and Bajas; generated by and when; registers kept since; warnings in Spanish; cancelled rows marked; a movement 4 years and 11 months old is included
- [x] T020 [P] [US2] Add failing cases to `apps/api/test/trazabilidad.test.ts` for `formato=xlsx`: opens with ExcelJS, totals equal the JSON, no owner name, phone, ID number or address in any cell, and a lot with quotes, `/` and line breaks gives a safe file name in `Content-Disposition`

### Implementation for User Story 2

- [x] T021 [US2] Implement `tablasTrazabilidad()` in `packages/reports/src/trazabilidad.ts` with the existing `Tabla` type and the warning texts of T004; make T019 pass
- [x] T022 [US2] Add `formato=xlsx` to `GET /api/trazabilidad/recorrido` in `apps/api/src/rutas/trazabilidad.ts` with `aXlsx` and `enviarFichero`; make T020 pass
- [x] T023 [US2] Add «Imprimir» and «Descargar Excel» to `apps/web/src/paginas/trazabilidad.tsx` and a print layout (no menu, search or buttons), as in `apps/web/src/paginas/retirada-albaran.tsx`; extend `apps/web/e2e/trazabilidad.spec.ts` with `page.emulateMedia({ media: 'print' })`

- [X] T042 [US1] Trace a whole medicine without a lot (FR-007b): `lote` optional in `trazarRecorrido()`, per-lot summary, `GET /api/trazabilidad/recorrido?cn=`, «Lotes» sheet, results grouped by medicine, tests first

**Checkpoint**: both P1 stories done. Run phase 7 for them (T035–T041) and open the **first PR**.

---

## Phase 5: User Story 3 - Ver el recorrido de forma gráfica (Priority: P2)

**Goal**: an origin → lot → destinations map whose groups filter the list.

**Independent Test**: map units equal the list, and pressing «Con receta» shows only those movements (quickstart 4, 12).

- [ ] T024 [P] [US3] Write failing tests in a new `apps/web/src/componentes/mapa-lote.test.tsx`: units on every card; «No consta la entrada» as text; negative balance not shown as remaining stock; more than 6 entries grouped by supplier with the right sum; destinations are buttons with `aria-pressed`
- [ ] T025 [US3] Create `apps/web/src/componentes/mapa-lote.tsx` in HTML and CSS with no new dependency (R9): three columns with connectors, stacked on narrow screens, nothing conveyed by colour alone; make T024 pass
- [ ] T026 [US3] Place the map above the movements in `apps/web/src/paginas/trazabilidad.tsx`: pressing a destination filters the table, pressing again clears it, «N de M movimientos» is announced, and printing always shows every row
- [ ] T027 [US3] Extend `apps/web/e2e/trazabilidad.spec.ts`: filter by keyboard only, print with a filter on and see all rows, and no horizontal page scroll at 375 px

**Checkpoint**: the map and the list show the same totals.

---

## Phase 6: User Story 4 - Localizar a quién se entregó un lote afectado (Priority: P2)

> T028–T034 **no se harán**: specs/036 sustituye esta historia.

**Goal**: with a reason, staff get name and phone of the owners who received the lot, and every request is audited.

**Independent Test**: three deliveries, two with contact: both appear, the third says «Sin datos de contacto», and the
audit holds the request without personal data (quickstart 8, 9).

### Tests for User Story 4

- [ ] T028 [P] [US4] Add failing API tests to `apps/api/test/trazabilidad.test.ts` for `POST /api/trazabilidad/contactos`: allowed for the three roles and 401 without a user; 400 without a reason or with one off the list; owner read from both the sale and the prescription holder; imported sales included; cancelled sales left out; `sinContacto` counts deliveries and units; no ID number or address anywhere, not even masked; one audit event per call (JSON and XLSX) with reason and count and no name or phone; if the audit write fails, no contacts are returned; unknown lot gives 404 and no audit event; captured logs contain no personal data

### Implementation for User Story 4

- [ ] T029 [US4] Add `MOTIVOS_CONTACTO` with Spanish labels, the request body, `Contacto` and the response to `packages/shared/src/schemas/trazabilidad.ts`
- [ ] T030 [US4] Implement `contactos()` in `apps/api/src/servicios/trazabilidad.ts`: deliveries with `incluirPropietario: true, dniCompleto: false`, keep only name and phone, write `appendAudit` (action `trazabilidad_contactos`) in a transaction before returning (R11)
- [ ] T031 [US4] Add `POST /api/trazabilidad/contactos` (JSON and XLSX, `no-store`) to `apps/api/src/rutas/trazabilidad.ts`; make T028 pass
- [ ] T032 [US4] Let `descargar` in `apps/web/src/lib/api.ts` take an optional body and then use POST; existing GET callers unchanged
- [ ] T033 [US4] Add the contacts section to `apps/web/src/paginas/trazabilidad.tsx`: reason first, the notice that the request is recorded, the table with «Sin datos de contacto», and «Descargar lista»; keep contacts in component state (not the query cache), clear them when the lot changes or the page closes, and mark the section `print:hidden`
- [ ] T034 [US4] Extend `apps/web/e2e/trazabilidad.spec.ts`: no contacts without a reason, contacts shown with one, hidden in print, and gone after opening another lot

**Checkpoint**: all four stories work. Repeat phase 7 for the map and contacts and open the **second PR**.

---

## Phase 7: Polish & cross-cutting concerns

**Purpose**: done once per PR, for the stories that PR includes. Tick each task when it is complete for both.

**Estado**: T035–T040 hechas para la primera PR (US1 y US2; p95: búsqueda 202 ms, recorrido 45 ms). Quedan sin marcar porque se
repiten con la segunda.

- [ ] T035 [P] Add a «Trazabilidad» section to `packages/shared/src/ayuda/secciones.ts`: searching, reading the map and warnings, the report, and who may see contacts and that it is recorded
- [ ] T036 [P] Regenerate `apps/api/openapi.json` with `pnpm --filter @mmx/api openapi`; the diff must only add traceability endpoints (two in the first PR, the third in the second)
- [ ] T037 [P] Add the page to the checks in `apps/web/e2e/contraste-wcag.spec.ts` and `apps/web/e2e/foco-visible.spec.ts`
- [ ] T038 [P] Update `SPEC.md` for the stories included: endpoints (§7), the «Trazabilidad» screen (§8) and which roles can use it and see contacts (§9.1)
- [ ] T039 Add the performance check to `packages/reports/test/trazabilidad.int.test.ts` (50,000 invented movements, 5 years, 500 medicines, 20 searches and 20 traces, p95 of each under 3 s); run it with nothing else heavy running. If it fails, narrow the cancellation and discrepancy lookups in `salidas()` first, then consider indexes (R7)
- [ ] T040 Run `pnpm lint && pnpm typecheck && pnpm test`, `pnpm test:int` and `pnpm test:e2e`, then the manual walkthrough in [quickstart.md](quickstart.md); fix what fails
- [ ] T041 Remind the user of the two steps outside the code, listed in [plan.md](plan.md) and [quickstart.md](quickstart.md): check that the data-protection record covers the contact list before using it with real data, and run the staff test (SC-001, SC-002, SC-007)

---

## Dependencies & Execution Order

- **Setup** → **Foundational** → **US1** → **US2** → **Polish** (first PR) → **US3** and **US4** in any order →
  **Polish** (second PR).
- T001 blocks everything except T002.
- Foundational: T003 → T004; T005 → T006 → T007 (same file); T008 needs the types of T004 and T007; T009 needs T008.
- US1: T012 needs T010; T013 needs T012; T014 needs T011 and T013; T015 → T016 → T017 → T018.
- US2, US3 and US4 do not depend on each other, but they all edit `trazabilidad.tsx` and `trazabilidad.spec.ts`, so
  one person should do those tasks one after another.
- US4: T029 before T030; T032 before T033.

## Parallel Opportunities

- T002 alongside T001.
- US1: T010 and T011 together. With the contract fixed, the page (T015–T017) can go alongside the API (T012–T014).
- US2: T019 and T020 together.
- US3's T024–T025 alongside US2's or US4's API tasks.
- Polish: T035–T038 together. T039 always alone: anything else running would distort the timings.

## Implementation Strategy

1. **MVP**: phases 1–3. Staff can already answer «¿de dónde vino y a dónde fue?» without crossing registers by hand.
2. **First release**: add phase 4, so an inspection can be answered with a document. Run phase 7 for what is included. **First PR.**
3. **Then** the map (phase 5) and the contacts (phase 6), each a usable step. **Second PR.** Check the data-protection record before the contacts go live.

Two PRs, as in plan.md, with a commit per phase.

## Phase 8: Convergence

T043–T047 and T049 belong to the first PR; T048 goes with US3 in the second.

- [X] T043 Add the entry a pack came from (delivery note or date, and supplier), when `entradaId` is set, to the exits sheet of `tablasTrazabilidad()` in `packages/reports/src/trazabilidad.ts`, as the page already shows it; failing case first in `packages/reports/test/trazabilidad.test.ts` per FR-011, FR-017 (partial)
- [X] T044 Show «y envases fraccionados» in the SALIDAS column of the «Lotes» sheet in `packages/reports/src/trazabilidad.ts` when `conFracciones` is true, as in Resumen and on the page; failing case first per FR-007b, edge case «Dispensación fraccionada» (partial)
- [X] T045 Place each cancelled withdrawal, write-off or stock addition directly before its cancellation in `trazarRecorrido()`, keeping the real date of both, so they stay together when the cancellation came later; test with another movement in between, and update the order in `data-model.md` per FR-010 (partial)
- [X] T046 Measure whole-medicine traces (`lote: null`) in `packages/reports/test/trazabilidad.int.test.ts` with one medicine that has thousands of movements, and the time the page takes to show them in `apps/web/e2e/trazabilidad.spec.ts`; if either exceeds 3 s, fix it without leaving rows out of the printout or the Excel file per SC-003 (partial)
- [X] T047 Add an end-to-end case to `apps/web/e2e/trazabilidad.spec.ts`: a reader scan with a national code and no lot opens the whole medicine, and the same code typed by hand is searched as written per FR-007b (partial)
- [ ] T048 [US3] Make the map of T024–T026 work for a whole medicine as well: middle card «Todos los lotes», same totals as the list, and its filter also applies to movements without a lot per FR-014, contracts/ui.md (missing)
- [X] T049 Bring the design documents in line with FR-007b: scan without a lot in `research.md` R8, the «Lotes» sheet and a walkthrough step without a lot in `quickstart.md`, and the «Otra búsqueda» button in `contracts/ui.md` per plan: design documents (partial)

## Phase 9: Convergence

T050 belongs to the first PR.

- [X] T050 Mark movements with `altaManual` as «registrada después de la entrega» in the exits sheet of `tablasTrazabilidad()` in `packages/reports/src/trazabilidad.ts`, with the same words as the page; failing case first in `packages/reports/test/trazabilidad.test.ts` per FR-017, edge case «Altas manuales y entregas registradas con posterioridad» (partial)
