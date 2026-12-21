# Tasks: Non-medicine products in a receipt update stock and cost in Siweb360

**Input**: Design documents from `/specs/019-non-medicine-reception-sync/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/producto-siweb.md](./contracts/producto-siweb.md), [quickstart.md](./quickstart.md)

**Tests**: included. Constitution II requires domain case tables and explicit outbox error cases. Siweb360 is never called from tests (MSW + fixtures).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: user story the task belongs to

## Notes found while checking the code

- The scanner returns the EAN as **GTIN-14** (EAN-13 with a leading 0, `packages/gs1/src/index.ts`), while Siweb360 stores EAN-13. Both sides must be normalized before comparing, and EAN-13 is what gets sent.
- `POST /api/admin/mapeo-siweb/tareas/:id/hecha` calls `reencolarPendientesAlta(t.cn, …)`, so the new task types need their own branch.
- `SIN_MEDICAMENTOS` is already displayed as «nada que enviar»: no text change needed.

---

## Phase 1: Setup (references and decisions)

- [X] T001 Refresh `docs/ref/siweb360-openapi.json` from the official Siweb360 documentation to the version with `inventory/variants/{id}/barcodes`; confirm the response and 409 shapes there and note the version in `docs/ref/README.md`. The official site publishes no file: the two paths are transcribed from its documentation, with nothing inferred beyond the published examples
- [X] T002 Add sanitized fixtures (fictitious SKUs and EANs) derived from T001: `fixtures/siweb/variants-busqueda-ean.json`, `fixtures/siweb/variant-barcodes.json`, `fixtures/siweb/barcode-anadido.json`, `fixtures/siweb/barcode-409.json`; list them in `fixtures/siweb/README.md`
- [X] T003 [P] Write `docs/adr/0020-productos-no-medicamento-en-siweb.md` (EAN as link key, own write switch, VAT kept in the app). Record why FR-006b is always a manual task (the Siweb360 API reads the VAT but cannot change it) and why products of older receipts are never sent
- [X] T004 [P] Register the open decision "change product VAT through the Siweb360 API" (D-19a) in `SPEC.md` §13 and `docs/dudas.md`, and add «Otro producto» and «código de barras (EAN)» to `docs/glosario.md`

---

## Phase 2: Foundational (blocks all stories)

- [X] T005 Extend the Drizzle schema per data-model.md: `siweb_sku`, `iva_origen`, `iva_revisar` in `packages/db/src/schema/entradas.ts`; in `packages/db/src/schema/config.ts`, `siweb_tarea.cn` nullable, `siweb_tarea.variant_id`, partial unique index on (`tipo`, `variant_id`) for pending `codigo_barras`/`iva` tasks, and `recepcion.productos_siweb` (boolean, default `false`) in `packages/db/src/schema/entradas.ts`
- [X] T006 Add the additive migration `packages/db/migrations/0026_producto_siweb.sql` and its entry in `packages/db/migrations/meta/_journal.json`, using the next free number on `main` when implementing (0024 is taken by specs/018 in another branch). In the same file, redefine `mmx_recepcion_linea_guard()` from its last version in `packages/db/migrations/0004_purga_retencion.sql`, keeping everything and adding `iva_origen` and `iva_revisar` to the protected columns. Test in `packages/db/test/postgres.int.test.ts`: on a finalized line, changing either one is rejected, and setting `siweb_variant_id`, `siweb_sku` and `estado` is allowed
- [X] T007 Fix the code that assumes `siweb_tarea.cn` is never null: `packages/siweb/src/tareas.ts`, `apps/api/src/rutas/admin.ts` and `apps/web/src/paginas/admin.tsx`
- [X] T008 [P] Add `SIWEB_PRODUCT_DATA_WRITE` (boolean, default `true`) to `packages/shared/src/config.ts` and document it in `.env.example`
- [X] T009 [P] Add the stable codes `SKU_NO_ENCONTRADO`, `EAN_DE_OTRA_VARIANTE`, `EAN_VARIAS_VARIANTES` and `SIWEB_EAN_DE_OTRA_VARIANTE` to `packages/shared/src/errors.ts`, with Spanish messages in `packages/shared/src/i18n/errores.es.json`
- [X] T010 Add `barcode` and `barcodes` (nullish) to `VariantSchema` in `packages/siweb/src/schemas.ts`

**Checkpoint**: `pnpm typecheck && pnpm test` green with no behaviour change.

---

## Phase 3: User Story 1 - Link a line to its SKU and see it (P1) 🎯 MVP

**Goal**: "Otro producto" lines are linked by EAN or by a typed SKU, show the SKU, and a missing EAN reaches Siweb360.

**Independent Test**: add an "Otro producto" line, choose an existing SKU and reload: the SKU is still shown. An unknown SKU leaves the line unlinked with a clear message.

### Tests

- [X] T011 [P] [US1] Lookup tests in `packages/siweb/test/producto.test.ts`: GTIN-14 vs EAN-13, one match, none, several, a partial text match that must be rejected, missing `barcodes`, exact SKU, unknown SKU
- [X] T012 [P] [US1] API tests in `apps/api/test/recepciones-producto.test.ts`: link by EAN, link by SKU, SKU kept after reload, `SKU_NO_ENCONTRADO`, Siweb360 down leaves the line unlinked, EAN of another variant gives a warning, medicine line rejected, finalized receipt rejected, renaming keeps the SKU, changing the EAN looks it up again, audit event written
- [X] T013 [P] [US1] Add-EAN tests in `packages/siweb/test/producto.test.ts`: 201 → `sent`, 409 → `failed` without retry, 5xx and timeout → `needs_reconciliation`, switch off or mode `off` → one manual task, double finalize → no duplicate

### Implementation

- [X] T014 [US1] Add `buscarPorEan(gtin)` and `buscarPorSku(sku)` to `packages/siweb/src/mapeo.ts`, with exact client-side match and GTIN-14/EAN-13 normalization; make `mapearPorSku` reuse `buscarPorSku` without changing its error
- [X] T015 [US1] In `apps/api/src/servicios/recepciones.ts`, make `datosProducto` and its callers (`anadirLinea`, `editarLinea`) look up the EAN for `tipo = 'producto'` and save `siweb_variant_id` + `siweb_sku` on a single match; if Siweb360 fails, the line is still added, unlinked. In `editarLinea`, a name change keeps the existing link (today `cambiaProducto` would erase it); only a `gtin` change repeats the lookup. Accept `gtin` in `EditarLineaEntradaDto` in `apps/api/src/schemas.ts`
- [X] T016 [US1] Add `vincularSku(id, lineaId, sku, ctx)` to `apps/api/src/servicios/recepciones.ts` (open receipt, `producto` only, EAN-of-another-variant warning, audit `recepcion_linea_vincular_sku`)
- [X] T017 [US1] Add `LineaSkuDto` to `apps/api/src/schemas.ts` and the route `PUT /api/recepciones/:id/lineas/:lineaId/sku` to `apps/api/src/rutas/operativa.ts`, per the contract
- [X] T018 [US1] Return `siwebSku` from `siweb_sku` for `producto` lines in `detalle()` in `apps/api/src/servicios/recepciones.ts`; medicines keep using `siweb_variant_map`
- [X] T019 [US1] Show `SkuSiweb` for `producto` lines in `apps/web/src/paginas/recepciones.tsx`: new endpoint, «Sin SKU de Siweb360», «Elegir SKU»/«Cambiar», and the EAN warnings; read-only once finalized. The medicine path stays as it is
- [X] T020 [US1] Add `anadirCodigoBarras(variantId, body)` (`POST …/barcodes`, no automatic retry) to `packages/siweb/src/client.ts` and its schemas to `packages/siweb/src/schemas.ts`
- [X] T021 [US1] Support `tipo = 'codigo_barras'` tasks (`variant_id`, `propuesta: { sku, ean }`) in `packages/siweb/src/tareas.ts`; completing one must not reserve a SKU or call `reencolarPendientesAlta` (branch in `apps/api/src/rutas/admin.ts`)
- [X] T022 [US1] Add the operation `siweb_anadir_codigo_barras` to `packages/siweb/src/outbox.ts` (key `MMX-EAN-{lineaId}`, `is_primary` only if the variant had no code) with its branch in `enviar()`; on finalize, for a linked `producto` line whose EAN Siweb360 does not have, queue it, or create the manual task when the switch or the stock mode is off. The task must also be created on the early return of mode `off`. Check the EAN before the finalize transaction, and never let a Siweb360 failure block finalizing. Audit `siweb_codigo_barras_encolado` or the task creation
- [X] T023 [US1] In `apps/web/src/paginas/admin.tsx`, show «Añadir código de barras {ean} a {sku}» in the task tray, and give `siweb_anadir_codigo_barras` its own text in the review tray (today it would show the stock text). Check that its actions (`resolver`, `cerrar`) and the automatic recheck in `packages/siweb/src/outbox.ts` do not treat it as a stock entry

**Checkpoint**: US1 works and can be shown on its own.

---

## Phase 4: User Story 2 - Stock entry on finalizing (P1)

**Goal**: linked "Otro producto" lines send their stock entry; unlinked ones wait without blocking the receipt.

**Independent Test**: finalize a receipt with a medicine, a linked product and an unlinked product: two entries are queued and one line is pending. Linking it afterwards queues its entry once.

### Tests

- [X] T024 [P] [US2] Outbox tests in `packages/siweb/test/producto.test.ts`: mixed receipt, "Actualizar stock" off, mode `off`, entry without batch or expiry, products-only receipt ends as `ENCOLADA`, double finalize, late link queued once, and an old receipt (`productos_siweb = false`) sent with `enviarRecepcionDesactivada` queues only its medicine lines
- [X] T025 [P] [US2] Test in `packages/siweb/test/conciliacion-movimientos.test.ts` that a non-medicine `MMX-REC-` movement never reaches «Movimientos sin justificar»
- [X] T026 [P] [US2] API test in `apps/api/test/recepciones-producto.test.ts`: a pending line of a finalized receipt can be linked by SKU with its VAT and costs unchanged; a line in any other finalized state cannot

### Implementation

- [X] T027 [US2] Remove the `tipo === 'medicamento'` filter from `encolarRecepcion` in `packages/siweb/src/outbox.ts` so every line follows the same path, including `syncEstado`; skip `producto` lines when `recepcion.productos_siweb` is `false` (FR-004a), and set it to `true` in `finalizar()` in `apps/api/src/servicios/recepciones.ts` before queuing, also when writing is off. The manual resend (`enviarRecepcionDesactivada`) must not set it
- [X] T028 [US2] Extract the per-line body of `reencolarPendientesAlta` in `packages/siweb/src/outbox.ts` and add `reencolarLinea(lineaId, variantId, sku)` on top of it, with the same idempotency keys
- [X] T029 [US2] Let `vincularSku` in `apps/api/src/servicios/recepciones.ts` accept a `PENDIENTE_ALTA_SIWEB` line of a finalized receipt and call `reencolarLinea`; also handle its missing EAN (T022). Only `siweb_variant_id`, `siweb_sku` and `estado` change: never recalculate VAT or costs on a finalized line
- [X] T030 [US2] In `apps/web/src/paginas/recepciones.tsx`, allow «Elegir SKU» on pending `producto` lines of a finalized receipt, and check that the pending notice does not mention a código nacional for them
- [X] T031 [US2] List pending `producto` lines (name, receipt, link to it) in the pending-registration list: query in `apps/api/src/rutas/admin.ts`, view in `apps/web/src/paginas/admin.tsx`

**Checkpoint**: US1 + US2 cover stock from receipt to Siweb360. Removing the filter also starts sending costs, and until US3 is done a product with no VAT entered is costed at 10 %, so **do not deploy US2 without T035, T036 and T037**.

---

## Phase 5: User Story 3 - Costs and VAT (P2)

**Goal**: products send their costs under the medicine rules, with the right VAT.

**Independent Test**: finalize a linked product with a price and "Actualizar precio" ticked: supplier and general cost are queued using the line's VAT. With the tick off, only the supplier cost is queued.

### Tests

- [X] T032 [P] [US3] `it.each` table in `packages/domain/test/iva-producto.test.ts`: document > known rate > 21; manual edit; rate outside 4/10/21 flagged; flagged rate corrected counts as document; VAT task needed (different or unknown rate) or not (same rate, manual, flagged, conflicting lines)
- [X] T033 [P] [US3] Cost tests in `packages/siweb/test/producto.test.ts`: both costs, supplier cost only, no price, costs sent on late link
- [X] T034 [P] [US3] VAT task tests in `apps/api/test/recepciones-producto.test.ts`: task created on finalize, only one open per variant, none when two lines disagree, a flagged line with a price blocks finalizing until a valid rate is chosen, completing it is refused while Siweb360 shows another rate

### Implementation

- [X] T035 [US3] Add `config/rules/precios.v2.yaml` (v1 + `iva_por_defecto_producto: 21`), keep v1 for history, and update `PreciosRulesSchema` and the active file in `packages/shared/src/rules.ts`, plus the references in `packages/siweb/src/outbox.ts` and `SPEC.md`
- [X] T036 [US3] Create `packages/domain/src/iva-producto.ts` with the pure functions `elegirIvaProducto` and `necesitaTareaIva`, returning `{ decision, motivos, evidencias, reglaVersion }`, and export them from `packages/domain/src/index.ts`
- [X] T037 [US3] Apply `elegirIvaProducto` to `producto` lines in `importes()` and its callers in `apps/api/src/servicios/recepciones.ts` (add, edit, link a SKU, change `regimen`), **only while the receipt is open**, saving `iva_origen` and `iva_revisar`; linking must not overwrite a document or manual rate. A flagged rate has no surcharge and `calcularPrecioCoste` would throw, so leave `re_pct` and `precio_coste` null; choosing a valid rate clears the flag and keeps `iva_origen = 'documento'`. A flagged line with a price makes `finalizar()` fail with `RECEPCION_INCOMPLETA`. Medicines keep the 10 % default
- [X] T038 [US3] Accept `ivaOrigen: 'documento' | 'manual'` in the line DTOs in `apps/api/src/schemas.ts`
- [X] T039 [P] [US3] Add `ivaPct` to `LineaAlbaran` from `Items[].TaxRate` in `packages/extraction/src/albaran.ts`; with no real sample, leave an `it.todo` in `packages/extraction/test/albaran.test.ts` naming the file needed in `fixtures/albaranes/`
- [X] T040 [US3] Carry `ivaPct` through `proponerLineas` in `apps/api/src/servicios/recepciones.ts` and into the line form in `apps/web/src/paginas/recepciones.tsx`, sending `ivaOrigen: 'documento'` unless the person edits it
- [X] T041 [US3] Support `tipo = 'iva'` tasks in `packages/siweb/src/tareas.ts` with `TODO(decision D-19a)`; completing one re-reads Siweb360 and leaves its audit event
- [X] T042 [US3] Create VAT tasks in `finalizar()` in `apps/api/src/servicios/recepciones.ts` using `necesitaTareaIva`, warning when two lines of the same product disagree; this never blocks the receipt
- [X] T043 [US3] Show the VAT origin in `apps/web/src/paginas/recepciones.tsx`, with «El IVA leído ({iva} %) no es válido: elige el correcto» and a choice of valid rates on flagged lines, and «Cambiar el IVA de {sku} a {iva} %» in `apps/web/src/paginas/admin.tsx`

**Checkpoint**: all stories work.

---

## Phase 6: Polish

- [X] T044 [P] Update `SPEC.md` (§4.9, §5, §6) and the staff help in `packages/shared/src/ayuda/secciones.ts` and `apps/web/src/lib/ayudas.ts`
- [X] T045 Regenerate `apps/api/openapi.json` with the `openapi` script in `apps/api/package.json`
- [X] T046 Run the manual smoke in `specs/019-non-medicine-reception-sync/quickstart.md` with `SIWEB_STOCK_WRITE_MODE=off`
- [X] T047 Run `pnpm lint && pnpm typecheck && pnpm test`, then `pnpm test:int` (covers the migration in `packages/db/test/postgres.int.test.ts`)

---

## Dependencies & Execution Order

- **Setup**: T001 → T002. T003 and T004 are independent.
- **Foundational**: T005 → T006 and T007. T008, T009 and T010 are independent. All of Phase 2 blocks the stories.
- **US1**: T014 → T015, T016 → T017 → T019. T020 and T021 → T022 → T023. Fixtures (T002) are needed by T011 and T013.
- **US2**: needs US1 (T014 to T018, and T022 for T029). T027 → T028 → T029 → T030.
- **US3**: needs T027 for the costs to be sent. T035 → T036 → T037 → T042. T039 → T040. T041 → T042.
- **Polish**: after the stories that will be delivered.

If T001 is blocked, T020, T022 and T013 wait; the rest can go ahead, with the `barcodes` tests left as `it.todo`.

## Parallel Examples

- **Setup and foundational**: T003 + T004; T008 + T009 + T010
- **US1**: T011 + T012 + T013, then T020 alongside T015 (different files)
- **US2**: T024 + T025 + T026
- **US3**: T032 + T033 + T034; T039 alongside T035 and T036

Tasks that touch `apps/api/src/servicios/recepciones.ts`, `packages/siweb/src/outbox.ts` or `apps/web/src/paginas/recepciones.tsx` go one at a time.

## Implementation Strategy

1. **MVP (US1)**: Phases 1 to 3. Staff see and choose the SKU; nothing new moves stock.
2. **Main value (US2)**: add Phase 4 plus T035 to T037, so stock and the costs that go with it are right.
3. **Complete (US3)**: the rest of Phase 5 (document VAT and VAT tasks), then Phase 6.

## Phase 7: Convergence

- [X] T048 Audit every automatic link of a `producto` line by EAN in `apps/api/src/servicios/recepciones.ts`: when `anadirLinea` links it, and when `editarLinea` replaces or removes the link after an EAN change (line, previous SKU, new SKU, origin `ean`, warning), in the same transaction as the write; restore the `ean` origin in the audit section of `data-model.md` and test it in `apps/api/test/recepciones-producto.test.ts` per FR-009 (partial)
- [X] T049 In `vincularSku` in `apps/api/src/servicios/recepciones.ts`, when a pending line of a finalized receipt is linked, decide the VAT task with every line of that receipt linked to the same variant, not only the new one: if their document rates differ, do not create or overwrite the task, resolve with an audit event any pending one this receipt created, and return `ivaEnConflicto` so `apps/web/src/paginas/recepciones.tsx` warns the person; test it per FR-006b and the edge case "same product on two lines with different document VAT" (partial)
- [X] T050 Keep the `reglaVersion` returned by `elegirIvaProducto` and `necesitaTareaIva` in the audit events of the line (add, edit, link) and of the VAT task, instead of discarding it in `apps/api/src/servicios/recepciones.ts`, per Constitution: regulatory compliance and traceability, and plan: rules v2 (partial)
- [X] T051 Add to `packages/siweb/test/producto.test.ts` the missing case of T024 through `enviarRecepcionDesactivada`: an old receipt (`productos_siweb = false`) queues only its medicine lines, and one finalized with writing off after this feature also queues its products, per US2/AC6 (partial)
- [X] T052 Review that `actualizarRecepcion` in `packages/siweb/src/outbox.ts` now counts `SIN_ACTUALIZAR_STOCK` lines as finished, which also changes the sync status of medicine receipts: justify it with a test and a note in `contracts/producto-siweb.md`, or limit it to receipts with products, per FR-008 and FR-010 (unrequested)

## Phase 8: Convergence

- [X] T053 In `revisarProductos` in `apps/api/src/servicios/recepciones.ts`, treat Siweb360 as down only when it does not answer (network, timeout, 5xx), not when it answers 404 for one product, so the other products of the receipt are still checked and get no false `codigo_barras` or `iva` tasks; test it in `apps/api/test/recepciones-producto.test.ts` with more than four products and one deleted (the reads run four at a time) per FR-003a and FR-006b (contradicts)
- [X] T054 Before merging, check that migration `0024_retiradas` (specs/018, another branch, `when` 1794800000000) is already on `main`: the migrator skips any migration dated before the last one applied, so deploying `0025_producto_siweb` first would leave 0024 unapplied with no error. If 0025 has to go first, 0024 needs a later `when` in `packages/db/migrations/meta/_journal.json` of its own branch; leave the merge order written in the PR per plan: research R8 and T006 (partial)
- [X] T055 Let a finalized `producto` line without SKU and with "Actualizar stock" unticked (`SIN_ACTUALIZAR_STOCK`) be linked once, to send only the supplier cost and never stock, as `reencolarPendientesAlta` does for medicines. First amend FR-002, US1/AC7 and `contracts/producto-siweb.md`, which today allow it only for pending lines. Then change `vincularSku` in `apps/api/src/servicios/recepciones.ts`, `reencolarLinea` in `packages/siweb/src/outbox.ts`, the list `GET /api/admin/productos-sin-sku` in `apps/api/src/rutas/admin.ts` (only lines with a price, from receipts with `productos_siweb` and `coste_proveedor`), its text in `apps/web/src/paginas/admin.tsx` and `SkuSiweb` in `apps/web/src/paginas/recepciones.tsx`; test that no stock entry is queued per FR-006 and US3/AC4 (partial)
- [X] T056 Limit the EAN lookup of `enlacePorEan` in `apps/api/src/servicios/recepciones.ts` to about 5 seconds (today up to 3 tries of 10 seconds each) and, when Siweb360 does not answer, still save the line but return a `SIWEB_NO_DISPONIBLE` warning that `apps/web/src/paginas/recepciones.tsx` shows when adding and editing; update `contracts/producto-siweb.md` and test it per Edge Case "Siweb360 is unreachable while linking" (partial)
- [X] T057 Replace the repeated barcode messages in `textoAvisoEan` (`apps/web/src/paginas/recepciones.tsx`) and `TEXTO_ERROR_ENVIO` (`apps/web/src/paginas/admin.tsx`) with `textoError` from `@mmx/shared`, keeping only the part that names the other SKU per T009 and Constitution V (partial)
- [X] T058 Delete the unused `fixtures/siweb/variant-barcodes.json` with its line in `fixtures/siweb/README.md`, and the `datosProducto` setting in `apps/worker/src/contexto.ts`, which only the API uses per T002 and T008 (unrequested)
