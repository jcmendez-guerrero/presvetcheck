# Data Model: El modo formación no exige lotes ni existencias actuales

Sin migraciones ni campos nuevos.

## dispensacion (sin cambios de estructura)

| Campo | En modo formación tras el cambio |
|-------|----------------------------------|
| `modo` | `retrospectivo` (igual que hoy) |
| `fecha_original` | fecha indicada (igual que hoy); la conciliación la usa |
| `lote` | obligatorio: el del envase entregado |
| `caducidad` | la del envase entregado cuando la tiene (igual que en vivo) |
| `lote_fefo_recomendado` | `null` (antes: lote propuesto con el stock actual) |
| `motivo_lote_distinto` | `null` |

## evidencia_stock_retrospectiva (sin cambios)

Sigue guardando el resultado de la consulta de ventas del día original y si se forzó
`SIN_MOVIMIENTO_STOCK_RETROSPECTIVO`.

## Regla de validación

- `entregaPasada = origen manual || (modo retrospectivo && RETROSPECTIVE_DISPENSATION_MODE = enabled)`.
- En modo formación la fecha original está entre la emisión de la receta y hoy; si no, `FECHA_ORIGINAL_INVALIDA`.
- Con `entregaPasada`: no se consulta el stock actual, no hay lote recomendado y la caducidad se valora en la fecha
  original. Los `BLOQUEANTE_DURO` siguen sin poder forzarse.
