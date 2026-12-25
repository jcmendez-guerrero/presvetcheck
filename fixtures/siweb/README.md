# Fixtures de Siweb360 (API pública)

Fuente: `docs/ref/siweb360-openapi.json` (OpenAPI 3.0.3 "Siweb360 / Sygna Public API", generado de la
documentación pública de <https://app.siweb360.com/developers>, octubre 2026). La especificación define los
**esquemas** pero no trae valores de ejemplo: estas fixtures siguen exactamente esos esquemas con valores
de prueba.

| Fichero | Endpoint |
| --- | --- |
| `doc-products.json` | `GET inventory/products` (con `pagination {page, limit, total, pages}`) |
| `doc-variant.json` | `GET inventory/variants/{id}` (con `stock_levels[]`: almacén, ubicación, `batch_number`, `expiry_date`, `on_hand`, `reserved`, `allocated`, `available`) |
| `doc-stock.json` | `GET inventory/variants/{id}/stock` (`levels[]`, mismos campos) |
| `doc-lots.json` | `GET inventory/variants/{id}/lots` |
| `doc-warehouses.json`, `doc-low-stock.json` | almacenes y bajo mínimo |
| `doc-adjustment.json`, `doc-transfer.json` | `POST inventory/stock/adjustments` / `transfers` |
| `doc-contacts-proveedores.json` | `GET contacts?tipo=Proveedor` (mismos campos que el ejemplo de la especificación) |
| `doc-contact-detail.json` | `GET contacts/{id}` (es el único que devuelve `cif`; la lista no lo trae). Valores de prueba |
| `doc-contact-lista-completa.json`, `doc-contact-completo.json` | `GET contacts` y `GET contacts/{id}` con los campos **no documentados** comprobados en vivo el 22/12/2026 (`notas`, `direccion`, `codigo_postal`; el detalle añade `tipos_relacion` y `archived_at`). Valores inventados (specs/027) |
| `doc-contact-sin-notas.json` | El mismo detalle con solo los campos documentados: comprueba que «ausente» no se trata como «vacío» (specs/027) |
| `doc-contact-alta.json`, `doc-contact-actualizado.json` | `POST contacts` y `PUT contacts/{id}`: la app solo usa `data.id` (specs/027) |
| `doc-product-suppliers.json` | `GET inventory/products/{id}/suppliers` (proveedores del **producto**, con `supplier_cif` y `purchase_cost_cents`). Valores de prueba (specs/016) |
| `doc-supplier-update.json` | `PUT inventory/products/{id}/suppliers/{contact_id}` (coste de compra de un proveedor; specs/016) |
| `doc-movements.json` | `GET inventory/movements` (ejemplo literal de la especificación 1.3.0; `reference_id` es cadena y `created_at` no lleva zona horaria) |
| `movements-conciliacion.json` | **Derivado** de `doc-movements.json` (no es una respuesta real) para la conciliación de movimientos (specs/011): entrada con `MMX-REC-…`, venta del ticket 7001, rotura, entrada manual sin nota, variante no mapeada y movimiento anterior al corte (2026-11-01) |
| `variants-busqueda-ean.json` | `GET inventory/variants?search=` con `barcode` y `barcodes[]` (campos comprobados en vivo, solo lectura, el 19/12/2026; valores de prueba): una coincidencia exacta y otra solo por texto del SKU (specs/019) |
| `variant-iva.json` | `GET inventory/variants/{id}` con `price_tax_rate` y `cost_tax_rate` (este puede ser nulo). Valores de prueba (specs/019) |
| `barcode-anadido.json` | `POST inventory/variants/{id}/barcodes` (ejemplo de la documentación) |
| `barcode-409.json` | **Supuesto**: la documentación no publica el cuerpo del 409. La app solo mira el código de estado |
| `doc-tickets.json`, `doc-ticket-700x.json` | `GET tickets` y `GET tickets/{id}` (líneas con `nombre` y `cantidad`; sin variante ni lote) |
| `variants-fracciones.json` | `GET inventory/variants` con dos medicamentos **inventados** que tienen caja y productos de fracción. La forma del SKU, del nombre y de `attributes.variant` se comprobó en vivo, solo lectura. Incluye una errata («comprimdos») y un `-V1` sin «Fraccionada» (specs/031) |
| `farmacia-*.json` | Mismas estructuras con medicamentos para los flujos de la app |
| `demo-stock.json` | Stock **sintético** por CN para `pnpm demo` sin token (nunca en producción). `fracciones` trae los formatos de cada CN (specs/031) |

Consecuencias para la app:

- El lote, la caducidad y el disponible por lote salen de `stock_levels[]` (antes era una hipótesis).
- Los tickets no identifican variante ni lote: la conciliación saca el CN del **nombre** de la línea
  (`SIWEB_TICKET_CN_REGEX`) y concilia por CN + unidades, con el lote **sin verificar**
  (TODO(decision D-02b): confirmar con tickets reales que el nombre conserva el CN).
- No hay endpoints de alta/edición de productos: D-04b sigue en tareas manuales. El historial de movimientos
  (`GET inventory/movements`) sí existe y devuelve `notes`: con él se verifican los envíos dudosos y se
  concilian los movimientos de medicamentos (specs/011). En producción (13-12-2026) Siweb360 añade a la nota el
  token que hizo el ajuste (`MMX-SPIKE-20261213-ENTRADA — [API pública, token #71]`); `StockMovementSchema` lo quita.
- La app nunca usa `POST/DELETE tickets` ni `PUT tickets/{id}/status`.
