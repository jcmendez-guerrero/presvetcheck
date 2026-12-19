# Implementation Plan: Non-medicine products in a receipt update stock and cost in Siweb360

**Branch**: `019-non-medicine-reception-sync` | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/019-non-medicine-reception-sync/spec.md`

## Summary

"Otro producto" lines in a goods receipt are dropped before anything is queued for Siweb360, are never linked to a
variant, and hide the SKU. The plan makes them follow the medicine path: link by EAN (exact match in Siweb360's
variant barcodes) or by a SKU typed by hand, store and show the SKU, and on finalize queue stock entry, supplier cost
and general cost with the same rules and safeguards. After a manual link, a missing EAN is added to the variant in
Siweb360 through the outbox (`SIWEB_PRODUCT_DATA_WRITE`, default on; manual task otherwise). VAT comes from the
document, then the variant's rate in Siweb360, then 21 %; because the Siweb360 API cannot change that rate, VAT
corrections are manual tasks (`TODO(decision D-19a)`). Details: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Node.js 22

**Primary Dependencies**: Fastify (API), React + TanStack Query (web), Drizzle ORM, zod, decimal.js — no new dependencies

**Storage**: PostgreSQL 16 — migration `0025_producto_siweb.sql` (additive; extends the finalized-line guard)

**Testing**: Vitest (`it.each` in domain), MSW + `fixtures/siweb`, Testcontainers (`pnpm test:int`); Playwright smoke unchanged

**Target Platform**: Azure Container Apps (API, worker), browser (web)

**Project Type**: pnpm monorepo web application (`apps/api`, `apps/web`, `apps/worker`, `packages/*`)

**Performance Goals**: EAN lookup on line add ≤ 1 Siweb360 request; one more request to read the product's VAT when the document has none; receipt detail makes no extra Siweb360 calls (SKU stored on the line)

**Constraints**: every Siweb360 write through the outbox and `SIWEB_STOCK_WRITE_MODE`; no automatic retry of writes after timeout; finalized lines only move `PENDIENTE_ALTA_SIWEB → linked`, with no VAT or cost recalculation; products of receipts finalized before this feature are never sent

**Scale/Scope**: one pharmacy; tens of lines per receipt; a few hundred non-medicine SKUs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | How |
|---|---|---|
| I. Pure domain, zod, typed errors, decimal.js | ✅ | VAT-choice rule (`elegirIvaProducto`) and "needs VAT task" decision in `packages/domain`, returning `{ decision, motivos, evidencias, reglaVersion }`; new zod DTOs next to the existing receipt ones in `apps/api/src/schemas.ts`; errors `SKU_NO_ENCONTRADO`, `EAN_DE_OTRA_VARIANTE`, `EAN_VARIAS_VARIANTES`, `SIWEB_EAN_DE_OTRA_VARIANTE`; money stays decimal.js |
| II. Testing discipline, no invented structures | ✅ with action | Barcode endpoints/fields are newer than `docs/ref` 1.3.0 → refresh `docs/ref/siweb360-openapi.json` and add sanitized fixtures first; `TaxRate` reading stays `it.todo` until a fixture exists; outbox error cases (409, 5xx, timeout) |
| III. Security / append-only | ✅ | No personal data involved (product catalogue only); finalized lines not updated except the existing pending-link transition (sync columns only); the database guard also protects `iva_origen` and `iva_revisar`; audit for every link, task and confirmation |
| IV. Maintainability | ✅ | `SIWEB_PRODUCT_DATA_WRITE` in `.env.example` + zod config; `TODO(decision D-19a)` (changing the VAT through the Siweb360 API) registered in `docs/dudas.md`/Jira; `precios.v2.yaml`; glossary: «Otro producto», «código de barras (EAN)» |
| V. Spanish product language | ✅ | All UI text and new comments in Spanish; identifiers in English |
| Regulatory: outbox + `SIWEB_STOCK_WRITE_MODE`, no outbound stock | ✅ | Stock entries are inbound `purchase_receipt` only; the EAN write is queued only when the mode is not `off` |
| ADR for lasting decisions | ✅ | ADR 0020 «Productos no medicamento en Siweb360» (EAN as link key, own write switch, VAT read from Siweb360, corrected by hand) |

Post-design re-check: ✅ no violations; no Complexity Tracking entries.

## Project Structure

### Documentation (this feature)

```text
specs/019-non-medicine-reception-sync/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/producto-siweb.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/domain/src/precio.ts              # calcularPrecioCoste (unchanged; receives the chosen rate)
packages/domain/src/iva-producto.ts        # elegirIvaProducto, necesitaTareaIva (new, pure)
packages/domain/test/iva-producto.test.ts
packages/shared/src/config.ts              # SIWEB_PRODUCT_DATA_WRITE
packages/shared/src/rules.ts               # iva_por_defecto_producto
apps/api/src/schemas.ts                    # LineaSkuDto, ivaOrigen, gtin
config/rules/precios.v2.yaml
packages/db/src/schema/entradas.ts         # siweb_sku, iva_origen, iva_revisar, recepcion.productos_siweb
packages/db/src/schema/config.ts           # siweb_tarea (cn nullable, variant_id)
packages/db/migrations/0025_producto_siweb.sql
packages/siweb/src/schemas.ts              # Variant.barcode / barcodes
packages/siweb/src/client.ts               # anadirCodigoBarras (POST …/barcodes)
packages/siweb/src/mapeo.ts                # buscarPorEan, buscarPorSku (exact match)
packages/siweb/src/outbox.ts               # all line types; siweb_anadir_codigo_barras; reencolarLinea
packages/siweb/src/tareas.ts               # tareas codigo_barras / iva
packages/siweb/test/                       # outbox, mapeo, conciliación cases
packages/extraction/src/albaran.ts         # LineaAlbaran.ivaPct from Items[].TaxRate
apps/api/src/servicios/recepciones.ts      # datosProducto (EAN), vincularSku, VAT order, detalle siwebSku
apps/api/src/rutas/operativa.ts            # PUT /api/recepciones/:id/lineas/:lineaId/sku
apps/api/src/rutas/admin.ts                # lista de productos sin SKU; texto del outbox
apps/api/test/recepciones-producto.test.ts
apps/web/src/paginas/recepciones.tsx       # SkuSiweb for producto, warnings, VAT origin
apps/web/src/paginas/ (Pendiente en Siweb360) # new task texts
.env.example · docs/glosario.md · docs/adr/0020-productos-no-medicamento-en-siweb.md
```

**Structure Decision**: existing monorepo layout; changes stay in the reception flow (`apps/api` servicios/rutas,
`apps/web` recepciones), the Siweb360 adapter (`packages/siweb`), pure rules (`packages/domain`) and schema
(`packages/db`). No new package.

## Implementation order (for /speckit-tasks)

1. Docs/fixtures: refresh `docs/ref/siweb360-openapi.json`, sanitized fixtures, ADR 0020, glossary, D-19a in dudas.
2. Schema + migration + config + rules v2 (foundational).
3. US1 — EAN lookup, manual SKU endpoint, `siweb_sku`, UI, add-EAN op + tasks (P1).
4. US2 — outbox for all line types, pending/relink, sync status (P1).
5. US3 — costs for products, VAT order, document VAT, VAT tasks (P2).
6. Polish: reconciliation test, quickstart run, `pnpm lint && pnpm typecheck && pnpm test && pnpm test:int`.

## Complexity Tracking

None.
