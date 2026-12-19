# ADR-20 · Los «otros productos» de una recepción también actualizan Siweb360

- **Estado:** propuesta (pendiente de aprobación de JC)
- **Especificación:** `specs/019-non-medicine-reception-sync/`

## Contexto

Una recepción admite medicamentos y «otros productos» (collares, piensos…). Solo los medicamentos se enlazaban con
Siweb360: los demás se quedaban sin SKU y sin entrada de stock ni costes, y el personal los repetía a mano. No tienen
código nacional, así que el mapeo existente (`siweb_variant_map`) no sirve para ellos.

## Decisión

- **El código de barras (EAN) es la clave.** Se busca en Siweb360 y se exige coincidencia exacta con un solo producto.
  Si no aparece, la persona escribe el SKU y, al finalizar, se añade el EAN a ese producto: la siguiente vez se enlaza
  solo. El enlace se guarda en la línea; no hay otro mapa en la app.
- **Nunca se mueve un EAN.** Si ya es de otro producto, se avisa y no se añade. Se usa `POST …/barcodes`, no
  `PUT …/barcode`, que sustituye el principal.
- **Interruptor propio.** `SIWEB_PRODUCT_DATA_WRITE` (encendido por defecto) solo permite completar productos que ya
  existen, y además exige que la escritura esté activada. Apagado, queda una tarea manual. Crear productos sigue tras
  `SIWEB_CATALOG_WRITE` (apagado).
- **IVA.** Manda el del documento; si no, el del producto en Siweb360; si no, el 21 %. La API deja leer el IVA pero no
  cambiarlo, así que corregirlo en Siweb360 es siempre una tarea manual (D-19a).
- **Las recepciones anteriores no se envían.** Sus otros productos ya se dieron de alta a mano: solo se envían los de
  recepciones finalizadas con `productos_siweb = true`, aunque se reenvíe una antigua.

## Consecuencias

- El personal ya no necesita repetir esas entradas en Siweb360. Quien prefiera dar una a mano desmarca «Actualizar
  stock» en esa línea y la app no la envía.
- Añadir y finalizar hace algunas lecturas más a Siweb360. Si no responde, la línea queda sin enlazar o la comprobación
  queda como tarea; nunca bloquea la recepción.
- La conciliación nocturna sigue limitada a medicamentos.
