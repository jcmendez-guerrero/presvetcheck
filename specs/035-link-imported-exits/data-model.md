# Data Model: Vincular los movimientos de Siweb360 a las salidas importadas

## `movimiento_justificacion` (migración 0034)

| Cambio                                  | Detalle                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| Columna `salida_importada_id uuid` nula | Sin clave foránea ([R2](./research.md#r2-sin-clave-foránea)), con índice       |
| `movimiento_justificacion_tipo_check`   | Las reglas de 0024 más: `VINCULO_SALIDA_IMPORTADA` exige `salida_importada_id` |

La nota mínima de 5 caracteres ya la exige `movimiento_justificacion_nota_check`. Permisos y triggers no cambian. No hay
datos que migrar.

## Reglas

**Candidata** para un movimiento de salida con código nacional:

- `importacion.anulada_at` es nulo;
- mismos 6 primeros dígitos del código nacional;
- `salida_importada.fecha` es el día del movimiento en Madrid;
- quedan unidades ([R5](./research.md#r5-unidades)).

**Unidades vinculadas** de una salida importada: suma de `abs(quantity)` de los movimientos con una justificación
`VINCULO_SALIDA_IMPORTADA` que apunta a ella y que ninguna otra sustituye.

## Estado de un movimiento

| Situación                                                        | Estado         |
| ---------------------------------------------------------------- | -------------- |
| Sin justificaciones                                              | Sin justificar |
| Última justificación: vínculo a una importación vigente          | Justificado    |
| Última justificación: vínculo a una importación anulada          | Sin justificar |
| Última justificación: vínculo a una salida borrada por retención | Justificado    |
| Cualquier otra última justificación                              | Justificado    |

Desde «Sin justificar» por anulación, la justificación siguiente lleva `sustituye_a` con el vínculo anulado.
