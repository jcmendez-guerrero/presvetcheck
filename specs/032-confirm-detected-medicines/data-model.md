# Data Model: Confirmar o quitar los medicamentos detectados en una receta

Sin migraciones. Motivos en [research.md](research.md).

## Línea de la confirmación (`receta.confirmacion.lineas[]`)

| Campo      | Tipo              | Por defecto | Significado                                                        |
| ---------- | ----------------- | ----------- | ------------------------------------------------------------------ |
| `enReceta` | `boolean \| null` | `null`      | `true`: está en la receta. `false`: no está. `null`: sin responder |

Funciones puras junto al esquema, en `packages/shared/src/schemas/receta.ts`:

- `lineasRecetadas(lineas)`: las que tienen `enReceta !== false`.
- `lineasSinRespuesta(detectadas, lineas)`: órdenes detectados sin respuesta o ausentes de `lineas`. Vacío si se detectó
  una o ninguna.

## Estado de la línea (`receta_linea.estado`)

| Valor nuevo    | Significado                                                                          |
| -------------- | ------------------------------------------------------------------------------------ |
| `NO_EN_RECETA` | Leído por error. No cuenta para nada; la fila se conserva                            |
| `NO_QUERIDA`   | Recetado, pero el propietario no quiere el medicamento o lo que faltaba por entregar |

### Transiciones

| Desde                                          | Acción                                       | Hasta                                                                         | Condición                                            |
| ---------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| `PENDIENTE`, `PENDIENTE_ENTREGA`, `NO_QUERIDA` | No está en la receta, u omitida al confirmar | `NO_EN_RECETA`                                                                | Sin entregas vigentes de la línea; receta sin cerrar |
| `NO_EN_RECETA`                                 | Está en la receta (o sin responder)          | `PENDIENTE_ENTREGA` si hay entregas vigentes en la receta; si no, `PENDIENTE` | Receta sin cerrar                                    |
| `PENDIENTE`, `PENDIENTE_ENTREGA`               | El propietario no lo quiere                  | `NO_QUERIDA`                                                                  | Receta confirmada y sin cerrar                       |
| `NO_QUERIDA`                                   | Deshacer                                     | `PENDIENTE_ENTREGA` si hay entregas vigentes en la receta; si no, `PENDIENTE` | Receta sin cerrar                                    |
| `NO_QUERIDA`                                   | Anular una entrega de esa línea              | `PENDIENTE_ENTREGA` o `PENDIENTE`, como hoy                                   | Ninguna                                              |
| `DISPENSADA`                                   | Quitar o marcar                              | Rechazado                                                                     | Siempre                                              |

«Cerrada» es `receta.estado = 'DISPENSADA'`.

Las transiciones de la revisión («No está» / «Está en la receta») solo se aplican al confirmar
(`comprobadoConOriginal: true`). Un borrador guarda la respuesta en `receta.confirmacion` y no cambia líneas, pedidos ni
estado de la receta. Una línea guardada que no llega en la confirmación, y que no exige respuesta (por ejemplo, en un alta
manual), se trata como «No está en la receta»; en un borrador se deja como está.

## Estado de la receta

`estadoRecetaSegunLineas(estados, hayEntrega)`. `hayEntrega`: existe alguna dispensación vigente de la receta. Son
**abiertas** las líneas que no están en `DISPENSADA`, `NO_QUERIDA` ni `NO_EN_RECETA`.

| Líneas abiertas                 | `hayEntrega` | Resultado                       |
| ------------------------------- | ------------ | ------------------------------- |
| Ninguna                         | sí           | `DISPENSADA`                    |
| Alguna                          | sí           | `DISPENSADA_PARCIAL`            |
| Alguna distinta de `PENDIENTE`  | no           | `DISPENSADA_PARCIAL` (como hoy) |
| Ninguna, o todas en `PENDIENTE` | no           | `EVALUADA`                      |

Al confirmar o marcar solo se recalcula si la receta ya estaba entregada en parte. Si no, conserva el estado que tenga.

## Pedido pendiente

Al pasar una línea a `NO_EN_RECETA` (nunca desde un borrador) o `NO_QUERIDA`, sus pedidos en `pendiente` o `recibido` pasan a `cancelado`.

## Trazabilidad

| Hecho                   | Dónde                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| Lectura original        | `receta.extraccion`, sin cambios                                                         |
| Respuesta y sus cambios | `receta.correcciones` (`lineas[i].enReceta`, persona y hora) y evento `receta_confirmar` |
| Marca / deshacer        | `audit_event`: `linea_no_querida` / `linea_no_querida_deshacer`, entidad `receta_linea`  |

El evento guarda receta, orden, estado anterior y nuevo, y pedidos cancelados. Ningún dato del propietario.
