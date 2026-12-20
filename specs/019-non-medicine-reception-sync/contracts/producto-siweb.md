# Contratos: productos no medicamento en Siweb360

## 1. Siweb360 (externo)

Versión verificada en vivo (solo lectura) el 2026-12-18; **antes de implementar** se actualiza
`docs/ref/siweb360-openapi.json` desde la documentación oficial y se añaden fixtures saneadas (SKU y EAN ficticios).

| Uso | Llamada | Notas |
|---|---|---|
| Buscar por EAN o SKU | `GET /api/public/inventory/variants?search={texto}&limit=50` | `data[]` con `barcode` (principal, nullable) y `barcodes[]`. `search` es parcial: la app exige coincidencia **exacta** en `barcodes[]`/`barcode` (EAN) o en `sku` (SKU). |
| Códigos de la variante | `GET /api/public/inventory/variants/{id}` | Trae `barcodes[]` e IVA; se lee al enlazar y al finalizar. |
| **Añadir EAN** | `POST /api/public/inventory/variants/{id}/barcodes` | Cuerpo: `{ barcode, code_type?, is_primary? }`. `is_primary = true` solo si la variante no tenía ningún código. Nunca `PUT …/barcode` (sustituye el principal). |
| Entrada de stock, coste general, coste de proveedor | Sin cambios (specs/011, specs/016) | Ahora también para líneas «Otro producto». |

Respuestas de «Añadir EAN»: 200/201 → `sent`; **409** (el código es de otra variante) → `failed` con
`SIWEB_EAN_DE_OTRA_VARIANTE`, sin reintento; 400/404 → `failed`; 5xx/timeout → `needs_reconciliation` (sin reintento
automático). Parseo tolerante (`z.looseObject`, campos opcionales).

**IVA**: se lee de `GET …/variants/{id}` (`cost_tax_rate`, y si es nulo `price_tax_rate`). La API no permite cambiarlo →
solo tarea manual (`TODO(decision D-19a)`).

## 2. API interna

### `PUT /api/recepciones/:id/lineas/:lineaId/sku`

Rol: el mismo que edita líneas de recepción. Con la recepción `ABIERTA`, o finalizada si la línea tiene
`esperaSku` (una sola vez): en `PENDIENTE_ALTA_SIWEB` enlaza y reencola; en `SIN_ACTUALIZAR_STOCK` sin SKU y con precio
enlaza y envía solo el coste del proveedor, nunca stock ni coste general (como los medicamentos, specs/016).

- Cuerpo (`LineaSkuDto`, `apps/api/src/schemas.ts`): `{ sku: string (1..64, trim) }`.
- Efecto: busca la variante con SKU exacto; guarda `siweb_variant_id`; si la línea tiene `gtin`:
  - EAN ya en esa variante → nada más;
  - EAN en **otra** variante → aviso `EAN_DE_OTRA_VARIANTE` (la línea queda enlazada; no se encola nada);
  - EAN desconocido → al finalizar se encola «Añadir EAN» o se crea la tarea manual (ver data-model).
  Con la recepción finalizada no se recalculan el IVA ni los costes.
  Auditoría `recepcion_linea_vincular_sku`. Con la recepción finalizada, `reencolarLinea`.
- Respuesta 200: `{ linea: LineaRecepcion, aviso: null | { code: 'EAN_DE_OTRA_VARIANTE', sku: string }, ivaEnConflicto:
  string[] }`. Si al enlazar tarde otra línea del mismo producto trae otro IVA, la tarea de IVA de esa recepción se descarta.
- Errores tipados: `SKU_NO_ENCONTRADO` (404), `SIWEB_NO_DISPONIBLE` (503), `RECEPCION_NO_EDITABLE` (422, como el resto de la recepción),
  `VALIDACION` (400; p. ej. línea de medicamento → usar el mapeo por código nacional).

### `POST /api/recepciones/:id/lineas` y `PUT /api/recepciones/:id/lineas/:lineaId` (existentes)

- Cuerpo ampliado: `gtin?: string | null`, `ivaOrigen?: 'documento' | 'manual'` (el resto de orígenes los decide el
  servidor).
- En `tipo = 'producto'` con `gtin`: búsqueda por EAN (coincidencia única → enlaza). Respuesta igual que hoy más
  `aviso?: { code: 'EAN_VARIAS_VARIANTES' | 'SIWEB_NO_DISPONIBLE' }`. La búsqueda espera como mucho 5 s: si Siweb360 no
  responde, la línea se guarda sin SKU y con el segundo aviso. Un `ivaPct` sin `ivaOrigen: 'documento'` solo admite los tipos
  configurados (`VALIDACION`).
- Cambiar el nombre conserva el SKU enlazado; cambiar `gtin` repite la búsqueda y sustituye el enlace por su resultado.
- Línea con `ivaRevisar`: enviar un `ivaPct` configurado quita la marca y conserva `ivaOrigen = 'documento'`. Finalizar con
  una línea marcada y con precio → `RECEPCION_INCOMPLETA` (falta el IVA).
- IVA de `producto`: documento → IVA de la variante en Siweb360 → `iva_por_defecto_producto` (21).

### `GET /api/recepciones/:id` (existente)

Cada línea añade `siwebSku` también para `producto` (de `recepcion_linea.siweb_sku`, guardado al enlazar), `ivaOrigen`,
`ivaRevisar` y `esperaSku` (finalizada, sin SKU y con algo por enviar).

### `POST /api/admin/mapeo-siweb/tareas/:id/hecha` (existente)

Para `codigo_barras` e `iva` vuelve a leer Siweb360 y responde `CONFLICTO` si el cambio aún no está hecho.

### `GET /api/admin/productos-sin-sku` (nuevo)

Líneas «Otro producto» con `esperaSku`: `{ id, nombre, unidades, recepcionId, albaran, fechaCompra }`.

### `POST /api/recepciones/:id/finalizar` (existente)

Añade `ivaEnConflicto: string[]`: SKU con IVA distintos en el documento (no se crea su tarea).

La recepción queda `SINCRONIZADA` cuando se han enviado todas sus entradas. Una línea con «Actualizar stock» desmarcado no
tiene entrada pendiente y cuenta como terminada, también en medicamentos: si no, la recepción no acabaría nunca.

## 3. Lectura de documentos

`LineaAlbaran` añade `ivaPct: string | null` (de `Items[].TaxRate` en `prebuilt-invoice`); la propuesta de líneas lo
traslada. Sin fixture con `TaxRate` → `it.todo` que nombra el fichero necesario en `fixtures/albaranes/`.

## 4. UI (textos en español)

- Línea «Otro producto»: «SKU Siweb360: {sku}» o «Sin SKU de Siweb360» + «Elegir SKU»/«Cambiar».
- Aviso: «Este código de barras ya es de otro producto en Siweb360 ; no se añadirá. Lo tiene {sku}.».
- Origen del IVA junto al campo: «del documento», «de Siweb360», «por defecto», «cambiado a mano».
- Bandeja «Pendiente en Siweb360»: «Añadir código de barras {ean} a {sku}», «Cambiar el IVA de {sku} a {iva} %».
- IVA por revisar: «El IVA leído ({iva} %) no es válido: elige el correcto».
- Envío del código de barras en revisión: «Comprueba en Siweb360 si {sku} ya tiene el código de barras {ean}» (sin texto
  de stock).
