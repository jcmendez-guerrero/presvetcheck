# Data Model: Non-medicine products in a receipt update stock and cost in Siweb360

Migration: `packages/db/migrations/0025_producto_siweb.sql` (additive; no change to finalized rows).

The migration also redefines `mmx_recepcion_linea_guard()` (last version in `0004_purga_retencion.sql`) to add
`iva_origen` and `iva_revisar` to the columns that cannot change once the receipt is finalized. `siweb_variant_id`,
`siweb_sku` and `estado` stay out of the guard: they are sync data, set when a pending line is linked.

## recepcion (existing, extended)

| Column | Change | Notes |
|---|---|---|
| `productos_siweb` | **new** `boolean not null default false` | Set to `true` by `finalizar()` from this feature on. `encolarRecepcion` skips "producto" lines when it is `false`, so old receipts sent by hand never duplicate stock (FR-004a). Same pattern as `coste_proveedor`. |

## recepcion_linea (existing, extended)

| Column | Change | Notes |
|---|---|---|
| `gtin` | existing | Scanned EAN of a "producto" line (already stored for medicines). Used for the Siweb360 lookup and for adding the EAN. |
| `siweb_variant_id` | existing | Now also set for `tipo = 'producto'` (EAN match or manual SKU). |
| `siweb_sku` | **new** `text null` | SKU saved when a "producto" line is linked (shown without calling Siweb360). Medicines keep reading it from `siweb_variant_map`. |
| `iva_pct` | existing | Chosen by FR-006a order. |
| `iva_origen` | **new** `text null` | `documento` \| `siweb` (`cost_tax_rate ?? price_tax_rate` of the variant) \| `defecto` \| `manual`. `null` for lines created before this migration. |
| `iva_revisar` | **new** `boolean not null default false` | Document rate outside the configured rates, waiting for the person to choose a valid one. |

State (`estado`) transitions — unchanged values, now applied to both types:

```text
OK ──finalize──► ENCOLADA ──dispatch──► SINCRONIZADA | ERROR
OK ──finalize, no variant──► PENDIENTE_ALTA_SIWEB ──link (reencolarLinea)──► ENCOLADA
OK ──finalize, "Actualizar stock" off──► SIN_ACTUALIZAR_STOCK (no SKU, priced: may be linked once; sends supplier cost only)
```

Validation:

- `tipo = 'producto'` never gets CIMAVet fields (`nregistro`, `principio_activo_txt`, `forma_txt` stay null).
- `tipo` cannot change. Changing the name keeps the link; changing `gtin` looks the product up again and replaces
  `siweb_variant_id` and `siweb_sku` with the result (null when there is no single match).
- `iva_*`, `re_pct` and `precio_coste` are only computed while the receipt is open, never on a late link.
- `iva_revisar = true` leaves `re_pct` and `precio_coste` null and, if the line has a price, blocks finalizing until a
  configured rate is chosen; that edit keeps `iva_origen = 'documento'` and clears the flag.
- `iva_origen = 'documento'` only when the value comes from the document reading proposal.

## siweb_tarea (existing, extended)

| Column | Change | Notes |
|---|---|---|
| `tipo` | values extended | `crear` \| `renombrar` \| **`codigo_barras`** \| **`iva`** |
| `cn` | **nullable** | Products have no CN. Existing rows unaffected. |
| `variant_id` | **new** `integer null` | Target variant for `codigo_barras` / `iva`. |
| `propuesta` | existing jsonb | `codigo_barras`: `{ sku, ean }`; `iva`: `{ sku, ivaPct, ivaSiweb }`. |

Rules:

- At most one `pendiente` task per (`tipo`, `variant_id`, `ean`) for `codigo_barras` / `iva` (partial unique index): a
  product can miss two barcodes at once. A newer `iva` rate replaces the pending one.
- Marking a task `hecha` reads Siweb360 again and is refused (`CONFLICTO`) if the barcode is still missing or the rate
  is still different.

## outbox (existing)

New `operation = 'siweb_anadir_codigo_barras'`, `entidad = 'recepcion_linea'`, idempotency key `MMX-EAN-{lineaId}`,
payload `{ variant_id, sku, barcode, code_type, is_primary }`. Same status lifecycle as other operations.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `SIWEB_PRODUCT_DATA_WRITE` | `true` | Add missing EANs to existing Siweb360 variants through the outbox (still requires `SIWEB_STOCK_WRITE_MODE ≠ off`); when `false`, manual task. |

Rules file: `config/rules/precios.v2.yaml` = v1 + `iva_por_defecto_producto: 21`.

## Audit events (`audit_event`, append-only)

`recepcion_linea_vincular_sku` (line, previous and new sku, origen: `ean` \| `manual`, aviso), `siweb_codigo_barras_encolado`,
`siweb_tarea_crear` and `siweb_tarea_hecha` (existing actions, new `tipo`s), `siweb_tarea_actualizar` (newer rate) and
`siweb_tarea_descartar` (lines disagree). `recepcion_linea_anadir` ("producto" only), `recepcion_linea_editar`, the link
and the VAT task carry the `reglaVersion` that chose the rate.
