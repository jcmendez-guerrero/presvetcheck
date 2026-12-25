# ADR-24 · Los productos de fracción de Siweb360 van en una tabla aparte

- **Estado:** propuesta (pendiente de aprobación de JC)
- **Especificación:** `specs/031-fractional-variant-dispensing/`

## Contexto

En Siweb360 un medicamento puede tener tres productos con el mismo código nacional: la caja, el comprimido suelto y el
blíster. `siweb_variant_map` relaciona el código nacional con sus productos y se lee en unos quince sitios (entradas,
retiradas, costes, conciliación, informes, asistente). Todos dan por hecho que cada producto es una caja.

## Decisión

- **Tabla nueva `siweb_variante_formato`** para las fracciones. `siweb_variant_map` significa «productos que son la caja».
- Si una persona decide que un producto con aspecto de fracción es la caja, la tabla nueva guarda esa decisión con
  `tipo = 'caja'`, para que la detección no la deshaga.
- A `siweb_variant_map` solo se entra por `VariantResolver`: `guardar` rechaza lo clasificado como fracción, e
  `indicarTipo` guarda lo que decide una persona y mueve el producto de una tabla a otra.
- Una fracción guardada antes como caja se mueve al detectarla, en una transacción y con su `audit_event`. La
  conciliación nocturna revisa todas las relaciones.
- El sufijo `-Vn` del SKU solo hace dudar: otros artículos lo usan para tallas. Un producto dudoso no se usa, y
  si se había relacionado solo, se retira esa relación.

## Alternativas

- **Columna `tipo` en `siweb_variant_map`**: olvidar un filtro contaría fracciones como cajas sin que nada fallase.
- **Reconocer las fracciones siempre al vuelo**: no permite corregir una clasificación.

## Consecuencias

- Ningún uso actual de `siweb_variant_map` cambia.
- Las líneas de ticket de una fracción se excluyen de la conciliación automática: esas salidas se comprueban a mano.
