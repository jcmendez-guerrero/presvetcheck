# Data Model: Dispensar fracciones cuando no queda el envase completo

## `siweb_variante_formato` (tabla nueva)

Qué es cada producto de Siweb360 cuando un código nacional tiene varios. Es configuración: se puede corregir y cada
cambio deja un `audit_event`.

| Campo                             | Tipo              | Regla                                                                |
| --------------------------------- | ----------------- | -------------------------------------------------------------------- |
| `id`                              | uuid              | Clave                                                                |
| `cn`                              | text              | Seis cifras; índice                                                  |
| `variant_id`                      | integer           | Único: un producto tiene un solo tipo                                |
| `product_id`                      | integer, null     |                                                                      |
| `sku`, `nombre`                   | text, null        | `nombre` sirve para reconocer la línea del ticket                    |
| `tipo`                            | text              | `caja` o `fraccion`. `caja` solo si una persona corrige la propuesta |
| `formato`                         | text, null        | «comprimido», «blíster 10 comprimidos». Obligatorio si es fracción   |
| `contenido`                       | integer, null     | Unidades de dosificación por formato, mayor que 0; null = no se sabe |
| `metodo`                          | text              | `auto` o `manual`; `auto` nunca sobrescribe `manual`                 |
| `verificado_por`, `verificado_at` | text, timestamptz | Quién y cuándo; `sistema` si es automático                           |
| `created_at`, `updated_at`        | timestamptz       | Comunes                                                              |

**Invariante**: un `variant_id` con `tipo = 'fraccion'` no está en `siweb_variant_map`.

```text
sin clasificar ──nombre claro──────▶ fracción (auto) ◀──persona──▶ caja (manual)
      └─────────persona indica──────▶ fracción o caja (manual)
```

Los productos sin clasificar no se guardan: se devuelven al consultar y sus existencias no se usan.

## `siweb_variant_map` (sin cambios de estructura)

Contiene solo cajas. Las relaciones guardadas siguen valiendo.

## `dispensacion.fraccion` (columna nueva)

`jsonb`, null en envases completos y en las fracciones anteriores a este cambio. Esquema en `packages/shared`:

| Campo                | Tipo                          | Regla                                                     |
| -------------------- | ----------------------------- | --------------------------------------------------------- |
| `variantId`          | entero o null                 | Producto entregado; null si se tomó de una caja           |
| `sku`                | texto o null                  |                                                           |
| `formato`            | texto                         | Formato entregado                                         |
| `cantidad`           | entero > 0                    | En unidades del formato: 1 blíster                        |
| `contenido`          | entero > 0 o null             | Unidades por formato en ese momento                       |
| `motivo`             | `tratamiento` o `propietario` | Obligatorio                                               |
| `acuerdoPropietario` | `true`                        | Obligatorio; quién lo confirmó es `dispensacion.empleado` |
| `confirmaNoSupera`   | booleano                      | La persona confirmó que no supera lo recetado             |
| `fraccionAutorizada` | texto o null                  | Texto del Nomenclátor en ese momento                      |

Resto de campos de la fila en una fracción:

| Campo            | Valor                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| `unidades`       | 0                                                                                                            |
| `unidades_forma` | `cantidad × contenido`, o `cantidad` si no se conoce el contenido; en ese caso no se suma con otras unidades |
| `unidades_texto` | «10 comprimidos (fracción de caja…)», «1 blíster de 10 comprimidos (fracción de caja…)»                      |
| `avisos`         | Incluye los códigos de fracción que correspondan                                                             |

Una entrega con varios lotes o formatos crea una fila por cada uno en la misma transacción.

## Estados de `receta_linea`

| Suceso                                    | Estado                                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Se registra una fracción                  | `DISPENSADA`, sin pedido por el resto                                                                   |
| Otra entrega sobre una línea `DISPENSADA` | Rechazada                                                                                               |
| Se anula la única entrega                 | `PENDIENTE`                                                                                             |
| Se anula una de varias filas              | `PENDIENTE_ENTREGA`; lo que queda cuenta para el tope, o se pide confirmar si no se conoce su contenido |

La receta se calcula con sus líneas, como hoy.

## Evidencia del motor: `evidencias.fraccion`

Se guarda con la evaluación. Es opcional: las evaluaciones anteriores no la tienen.

| Campo           | Contenido                                                                                |
| --------------- | ---------------------------------------------------------------------------------------- |
| `autorizada`    | `true`, `false` o `null` (no consta)                                                     |
| `texto`         | Fracción autorizada según el Nomenclátor                                                 |
| `prescritas`    | Unidades recetadas, si se pueden saber                                                   |
| `unidadesCaja`  | Unidades de una caja, si se pueden saber                                                 |
| `formatos[]`    | `variantId`, `sku`, `formato`, `contenido`, `disponible` y lotes ordenados por caducidad |
| `porClasificar` | Número de productos sin clasificar                                                       |

## Códigos nuevos

| Código                         | Severidad inicial | Cuándo                                                                                                                                           |
| ------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `FRACCION_SIN_ENVASE_COMPLETO` | `AVISO`           | Se propone la fracción porque no quedan cajas                                                                                                    |
| `FRACCION_NO_AUTORIZADA`       | `AVISO`           | Hay productos de fracción, pero CIMAVet no lo autoriza                                                                                           |
| `FRACCION_AUTORIZACION_NO_CONSTA`| `AVISO`           | Hay productos de fracción, pero no consta si CIMAVet lo autoriza                                                                                 |
| `FRACCIONES_NO_COMPROBADAS`    | `AVISO`           | No se han podido leer las existencias de fracciones                                                                                              |
| `FRACCION_DISTINTA_AUTORIZADA` | `AVISO`           | La cantidad no coincide con el Nomenclátor, o se entregan unidades sueltas y lo autorizado es un blíster; pasa a revisión. `TODO(decision D-20)` |
| `FRACCION_RECETA_SIN_UNIDADES` | `AVISO`           | La receta solo indica cajas. `TODO(decision D-20)`                                                                                               |

`FRACCION_NO_AUTORIZADA` y `FRACCION_AUTORIZACION_NO_CONSTA` son informativos al evaluar. Al registrar, la falta de autorización es siempre un rechazo
`FRACCION_NO_VALIDA`, que no depende de esta severidad. La excepción es el alta manual: se registra con el aviso.
