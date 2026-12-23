# Data Model: lote propuesto en modo formación

**Sin migraciones.** No hay tablas ni columnas nuevas.

## LoteVendido (calculado, no se guarda)

| Campo        | Tipo            | Regla                                                        |
| ------------ | --------------- | ------------------------------------------------------------ |
| `lote`       | texto           | Nunca vacío; sin espacios sobrantes                          |
| `caducidad`  | fecha o `null`  | `AAAA-MM-DD`; `null` si la venta no la trae. Nunca se deduce |
| `unidades`   | entero positivo | Suma de envases vendidos en el grupo                         |
| `documentos` | lista de textos | Números de documento distintos; puede estar vacía            |

- Solo cuentan movimientos `sale_shipment` con cantidad negativa.
- Se agrupa por lote (sin distinguir mayúsculas) **y** caducidad: el mismo lote con dos caducidades son dos opciones.
- Orden estable: por lote y después por caducidad, con `null` al final.

## ResultadoLotesVendidos (calculado)

| Campo             | Regla                                                                              |
| ----------------- | ---------------------------------------------------------------------------------- |
| `lotes`           | Todas las opciones                                                                 |
| `propuesto`       | La única opción, solo si `lotes` tiene una y `unidadesSinLote` es 0; si no, `null` |
| `unidadesSinLote` | Envases vendidos ese día sin lote informado                                        |

## MovimientoStockSimple (ampliado)

Campos opcionales nuevos: `lote`, `caducidad`, `documento`. Los usos actuales siguen siendo válidos.

## Dispensación (existente)

- `metodo_captura`: admite además `ventas_dia` (confirmado a partir de las ventas de la fecha original).
- `lote_fefo_recomendado` y `motivo_lote_distinto` siguen vacíos en modo formación: lo vendido no es un lote FEFO.

| Origen del envase                                            | `metodo_captura`       |
| ------------------------------------------------------------ | ---------------------- |
| Confirmado o elegido y sin cambios respecto a las ventas     | `ventas_dia`           |
| Confirmado y con lote o caducidad modificados                | `manual`               |
| Confirmado, envases por encima de los vendidos de ese lote   | `manual` (fila aparte) |
| Confirmado, completando la caducidad que faltaba en la venta | `ventas_dia`           |
| Escaneado                                                    | `scanner` / `camara`   |
| Escrito a mano                                               | `manual`               |

## Evidencia de movimientos retrospectivos (existente)

Cada elemento de `movimientos_consultados` incluye además `batch_number` y `expiry_date`, con `null` si faltan.
