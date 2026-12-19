# Quickstart: validate non-medicine products in a receipt

Everything runs locally against fixtures and MSW; Siweb360 is never called (constitution II).
Contracts: [contracts/producto-siweb.md](./contracts/producto-siweb.md) · Model: [data-model.md](./data-model.md).

## Prerequisites

```bash
pnpm i
pnpm db:migrate
```

Fixtures required before the tests stop being `it.todo` (see research R2, R5):
`fixtures/siweb/variants-busqueda-ean.json`, `barcode-anadido.json`, `barcode-409.json`,
and a `prebuilt-invoice` result with `Items[].TaxRate` under `fixtures/albaranes/`.

## Automated checks

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm test:int   # outbox + migration with Testcontainers
```

| Scenario (spec) | Where | Expected |
|---|---|---|
| EAN scanned on "Otro producto", one variant has it (US1-4) | `apps/api/test` recepciones | line linked, `siwebSku` shown |
| EAN matches several variants / none | same | not linked; `EAN_VARIAS_VARIANTES` warning / "Sin SKU de Siweb360" |
| Manual SKU, unknown EAN (US1-5) | same | linked; at finalize one `siweb_anadir_codigo_barras` op (switch on) or one `codigo_barras` task (switch off or stock mode `off`) |
| Manual SKU, EAN of another variant | same | linked, warning `EAN_DE_OTRA_VARIANTE`, nothing queued |
| SKU not found / Siweb360 down | same | `SKU_NO_ENCONTRADO` / `SIWEB_NO_DISPONIBLE`, line unchanged |
| Finalize mixed receipt (US2 independent test) | `packages/siweb/test` outbox | 2 stock entries (medicine + linked product), unlinked product `PENDIENTE_ALTA_SIWEB` |
| Link the pending product afterwards | same | `reencolarLinea` queues its entry once; repeat → no duplicate |
| "Actualizar stock" off / stock mode `off` | same | `SIN_ACTUALIZAR_STOCK` / nothing sent |
| Old receipt sent by hand (US2-6) | same | only medicine lines queued |
| Rename a linked product / change its EAN | `apps/api/test` recepciones | SKU kept / looked up again |
| Late link on a finalized receipt | same | linked; VAT and costs unchanged |
| Costs (US3-1..3) | same | supplier cost always; general cost only with "Actualizar precio"; none without price |
| VAT order (US3-5..7) | `packages/domain` `it.each` | document 21 → 21 + `iva` task when Siweb360's rate differs or is unknown; no document + 10 in Siweb360 → 10, no task; nothing → 21 |
| VAT outside 4/10/21 from document | same | kept, `ivaRevisar`, no cost; finalizing with a price asks for a valid rate; once chosen it counts as document |
| Add-EAN dispatch: 201 / 409 / 5xx / timeout | outbox dispatcher | `sent` / `failed` (no retry) / `needs_reconciliation` (no retry) |
| Double finalize | outbox | no duplicate ops (idempotency keys) |
| Non-medicine `MMX-REC-` movement in nightly reconciliation (R7) | `packages/siweb/test` conciliación | never in "Movimientos sin justificar" |

## Manual smoke (local, `EXTRACTOR=fake`, `SIWEB_STOCK_WRITE_MODE=off`)

```bash
pnpm dev
```

1. Recepciones → nueva → añadir línea «Otro producto» con nombre y código de barras de la fixture → aparece
   «SKU Siweb360: …».
2. Otra línea «Otro producto» sin código → «Sin SKU de Siweb360» → «Elegir SKU» con un SKU de la fixture → se muestra.
3. Finalizar → con la escritura apagada, la recepción indica «Escritura desactivada» y en «Pendiente en Siweb360»
   aparecen las tareas de código de barras / IVA que correspondan.
