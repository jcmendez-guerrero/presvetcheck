# Data Model: Recetas a la espera de pedido

## `receta_linea` (cambia)

| Columna nueva          | Tipo               | Significado                                                                      |
| ---------------------- | ------------------ | -------------------------------------------------------------------------------- |
| `espera_desde`         | `timestamptz null` | Primera vez que el resultado fue `PEDIR` o se añadió a la lista de pedido        |
| `espera_descartada_at` | `timestamptz null` | Momento en que se marcó «Ya no se espera». Quién lo hizo consta en `audit_event` |

Migración `0029_receta_linea_espera.sql`: añade ambas (`IF NOT EXISTS`) y rellena `espera_desde` según
[R2](research.md#r2-recetas-anteriores-a-esta-feature).

## `pedido_pendiente` (sin cambios de estructura)

`receta_linea_id` pasa a rellenarse siempre que el pedido nace de una receta. «Abierto» significa `pendiente` o `recibido`.
Regla: como mucho un pedido abierto por línea para los pedidos nuevos. Si hay duplicados antiguos, se cierran todos juntos.

## Cuándo está una línea a la espera

Se cumplen todas:

1. `receta.origen` no es `manual`.
2. `estado` no es `DISPENSADA`.
3. `espera_descartada_at` es nula.
4. `espera_desde` no es nula, o `estado = PENDIENTE_ENTREGA`, o tiene un pedido abierto.

Una **receta a la espera** tiene al menos una línea así.

## Situación mostrada de cada medicamento

| Situación    | Condición                                     | Texto            |
| ------------ | --------------------------------------------- | ---------------- |
| `recibido`   | Algún pedido `recibido`                       | Ha llegado       |
| `pedido`     | Algún pedido `pendiente` y ninguno `recibido` | Pedido           |
| `sin_pedido` | Ningún pedido abierto                         | No consta pedido |

## Transiciones

| Suceso                                     | Línea                                                             | Pedido abierto                             |
| ------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------ |
| Evaluar con resultado `PEDIR`              | `espera_desde` = ahora si era nula; no toca el descarte           | —                                          |
| Añadir a lista de pedido                   | `espera_desde` = ahora si era nula; `espera_descartada_at` = nula | Se crea si no había                        |
| Entregar otra línea dejando esta pendiente | `PENDIENTE_ENTREGA`; descarte nulo                                | Se crea si no había                        |
| Finalizar recepción con su código nacional | —                                                                 | `pendiente` → `recibido` (como hoy)        |
| Entregar la línea completa                 | `DISPENSADA`; descarte nulo                                       | → `entregado`                              |
| Entregar una parte                         | `PENDIENTE_ENTREGA`; descarte nulo                                | → `pendiente`, con las unidades que faltan |
| Anular una entrega                         | Como hoy; vuelve a la lista si cumple la condición                | No se reabre                               |
| «Ya no se espera»                          | `espera_descartada_at` = ahora                                    | → `cancelado`                              |
| Cambiar el medicamento en la revisión      | Ambas fechas a nulo                                               | → `cancelado`                              |
| Quitar la línea en la revisión             | Se borra, como hoy                                                | → `cancelado`, y se desvincula             |

Ninguna transición modifica `dispensacion`. El descarte no cambia el estado de la línea ni el de la receta.

## Retención

Sin cambios: `retention-sweep` ya borra los pedidos vinculados antes que sus líneas.
