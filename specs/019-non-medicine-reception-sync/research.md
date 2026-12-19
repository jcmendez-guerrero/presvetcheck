# Research: Non-medicine products in a receipt update stock and cost in Siweb360

**Feature**: [spec.md](./spec.md) · **Date**: 2026-12-18

## R1 — Why "other product" lines never reach Siweb360 today

- `OutboxService.encolarRecepcion` (`packages/siweb/src/outbox.ts`) filters `lineas.filter((l) => l.tipo === 'medicamento')`:
  "producto" lines get no stock entry, no general cost, no supplier cost and keep `estado = 'OK'`.
- `RecepcionesService.datosProducto` only resolves a Siweb360 variant for `tipo === 'medicamento' && cn`, so "producto"
  lines always have `siweb_variant_id = null`.
- `detalle()` builds `siwebSku` from `siweb_variant_map` keyed by CN → no SKU for lines without CN.
- `SkuSiweb` in `apps/web/src/paginas/recepciones.tsx` returns `null` unless `tipo === 'medicamento' && cn`, and
  links through `PUT /api/admin/mapeo-siweb` (CN → SKU), which cannot work without a CN.

**Decision**: fix the gap at those four points; no change to medicine behaviour.

## R2 — Finding a Siweb360 variant by EAN

Checked against the live API (read-only, 2026-12-18), newer than the versioned `docs/ref/siweb360-openapi.json` (1.3.0):

- `GET inventory/variants` now returns `barcode` (primary) and `barcodes[]` on each variant.
- `search=<ean>` matches barcodes as well as SKU/name (an EAN different from the SKU returned exactly its variant).
- `GET inventory/variants/{id}/barcodes`, `POST inventory/variants/{id}/barcodes` (adds a code, keeps the others;
  `is_primary` optional) and `PUT inventory/variants/{id}/barcode` (replaces the primary) exist. Codes are unique per
  company: adding one that belongs to another variant returns **409** naming it.

**Decision**: lookup = `variants({ search: ean })` + **exact** client-side match on `barcodes[]`/`barcode` (search is a
partial text match). Exactly one match → link; zero → manual SKU; several → manual SKU with a warning.
Extend `VariantSchema` with `barcode` / `barcodes` (nullish, loose object keeps unknown fields).

**Alternatives rejected**: a local EAN → variant table only (Siweb360 already is the source of truth, and the user
asked to write the EAN there); `PUT .../barcode` (would replace an existing primary code).

**Constitution (II)**: external structures are not invented. Before implementing, refresh `docs/ref/siweb360-openapi.json`
to the current version and add sanitized fixtures (fictitious SKUs/EANs, no real catalogue data):
`fixtures/siweb/variants-busqueda-ean.json`, `barcode-anadido.json`, `barcode-409.json`.
Until a fixture exists, the test is an `it.todo` naming the file.

## R3 — Linking a SKU typed by hand to a "producto" line

- Resolve with `variants({ search: sku })` + exact match on `sku` (same rule as `PUT /api/admin/mapeo-siweb`).
- Not found → `DomainError('SKU_NO_ENCONTRADO')` (Spanish message in the UI). Siweb360 down → `SIWEB_NO_DISPONIBLE`,
  line stays unlinked.
- The link is per line (`recepcion_linea.siweb_variant_id`); no `siweb_variant_map` row (that table is CN-keyed).

**Decision**: new endpoint `PUT /api/recepciones/:id/lineas/:lineaId/sku` (see contracts). The existing
`PUT .../lineas/:lineaId { siwebVariantId }` stays for medicines.

## R4 — Adding the EAN to Siweb360 after a manual link

- **When**: at **finalize**, not at link time — while the receipt is open the SKU can still change, and a wrong
  barcode in Siweb360 would make the next scan link the wrong product.
- **How**: new outbox operation `siweb_anadir_codigo_barras` → `POST inventory/variants/{id}/barcodes`
  `{ barcode, code_type, is_primary: <variant had no barcode> }`. Idempotency key `MMX-EAN-{lineaId}`. Same dispatcher
  rules as other writes: no automatic retry after a timeout (`needs_reconciliation`), 409 → `failed` with
  "pertenece a otra variante" (never moved).
- **Pre-check at link time**: if `search=<ean>` finds the EAN on another variant, the line keeps the person's SKU,
  the response carries a warning and nothing is queued (spec edge case).
- **Switch**: new `SIWEB_PRODUCT_DATA_WRITE` (default `true`). Queued only when it is `true` **and**
  `SIWEB_STOCK_WRITE_MODE !== 'off'` (constitution: every Siweb360 write respects that mode and goes through the
  outbox). Otherwise a manual task in "Pendiente en Siweb360" (`siweb_tarea`, `tipo = 'codigo_barras'`).

**Alternatives rejected**: reusing `SIWEB_CATALOG_WRITE` (clarification Q3: own switch, on by default).

## R5 — VAT of "other product" lines

Findings:

- `GET inventory/variants/{id}` returns `price_tax_rate` and `cost_tax_rate` (nullable); checked live, read-only, on
  2026-12-19 (an earlier version of this document wrongly said it did not). The variant list does not have them.
- No endpoint changes the rate: `PUT .../pricing` only takes `price_cents` / `cost_cents`.
- Document reading (`packages/extraction/src/albaran.ts`, `prebuilt-invoice`) does not read per-line VAT today.
  Document Intelligence `Items[].TaxRate` exists in the model but there is no fixture with it.
- `calcularPrecioCoste` falls back to `iva_por_defecto_medicamento: 10` (`config/rules/precios.v1.yaml`).

Decisions:

1. **Order** (FR-006a): document → rate of the linked variant in Siweb360 → 21 % → editable.
   `recepcion_linea.iva_origen ∈ { documento, siweb, defecto, manual }`.
2. **"Rate of the Siweb360 product"** = `cost_tax_rate ?? price_tax_rate`, read when the line is added or linked and
   again on finalize. No app-side copy (a `siweb_variant_iva` table was planned and dropped).
3. **Correcting the rate in Siweb360** (FR-006b): no API → always a manual task (`siweb_tarea`, `tipo = 'iva'`,
   "Cambiar el IVA de {sku} a 21 %"), created at finalize when the line's rate came from the document and differs from
   Siweb360's, or Siweb360's is unknown. One open task per variant (a newer rate replaces the pending one). It can be
   marked done only when Siweb360 does not show a different rate. `TODO(decision D-19a)`: send it through the outbox
   under `SIWEB_PRODUCT_DATA_WRITE` once an endpoint exists.
4. **Default for products**: new key `iva_por_defecto_producto: 21` in the price rules; bump to `precios.v2.yaml`
   so the cost of every line stays tied to the rule version in effect.
5. **Reading the VAT from the document**: add `ivaPct` to `LineaAlbaran` from `Items[].TaxRate`. Skeleton +
   `it.todo` until a fixture with `TaxRate` is added under `fixtures/albaranes/`. A rate outside the configured ones
   (4/10/21) is kept but flagged for review. `calcularPrecioCoste` throws for a rate with no surcharge configured, so
   the cost stays null until the person chooses a valid rate, required before finalizing when the line has a price.
6. **Finalized lines**: rate and costs are never recomputed on a late link (constitution III; the database trigger
   `mmx_recepcion_linea_guard` rejects it).

## R6 — Finalize and later linking

- `encolarRecepcion`: iterate all lines; "producto" lines follow exactly the medicine path (supplier cost, general
  cost under "Actualizar precio", stock entry under "Actualizar stock", `PENDIENTE_ALTA_SIWEB` when unlinked).
  `syncEstado` counts both types (`SIN_MEDICAMENTOS` kept as value for history, shown as "Nada que enviar").
- Linking an unlinked "producto" line **after** finalize: `reencolarPendientesAlta(cn, …)` is CN-keyed, so add
  `reencolarLinea(lineaId, variantId)` sharing its body (same rules, same idempotency keys). Setting
  `siweb_variant_id` on a `PENDIENTE_ALTA_SIWEB` line is the existing allowed transition, as for medicines.
- **Old receipts**: `enviarRecepcionDesactivada` re-runs `encolarRecepcion` on receipts finalized with writing off.
  Without a marker it would now send their "producto" lines, already entered by hand. `recepcion.productos_siweb` is set
  in `finalizar()` from this feature on, and "producto" lines are skipped when it is `false`.
- Pending-order matching (`pedido_pendiente` by CN) and CIMAVet checks stay medicine-only (FR-010).

## R7 — Reconciliation

`conciliacion-movimientos.ts` only considers medicine variants (`SIWEB_SKU_CN_REGEX`), so entries of non-medicine
products sent by the app are ignored. **Decision**: no change; add a test proving a non-medicine `MMX-REC-` movement
never reaches "Movimientos sin justificar".

## R8 — Numbering

Migration `0025_producto_siweb.sql` and ADR `0020-productos-no-medicamento-en-siweb.md` (0024 / ADR-0019 are taken by
specs/018 in another branch; renumber at merge if needed).

**Merge order**: 0024 must reach `main` and be deployed before 0025. The migrator skips, without an error, any migration
dated (`when`) before the last one applied. If 0025 goes first, give 0024 a later `when` in its own branch. State this in
the PR. On 2026-12-19 `main` ends at 0023.
