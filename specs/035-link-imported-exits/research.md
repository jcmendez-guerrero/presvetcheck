# Research: Vincular los movimientos de Siweb360 a las salidas importadas

## R1. Tipo de vínculo propio

**Decision**: tipo nuevo `VINCULO_SALIDA_IMPORTADA` con la columna `salida_importada_id`.

**Rationale**: `dispensacion_id` se cruza con `dispensacion` en informes y devoluciones; guardar ahí el id de otra tabla
daría cruces vacíos. Los informes solo cuentan como baja el tipo `MOTIVO`, así que un vínculo nuevo no añade ninguna.

**Alternatives considered**: convertir las salidas importadas en dispensaciones (duplica el registro); reutilizar
`dispensacion_id` (ambiguo).

## R2. Sin clave foránea

**Decision**: `salida_importada_id` es un `uuid` indexado sin clave foránea, como `recepcion_linea_id` y
`dispensacion_id`.

**Rationale**: la retención borra las salidas importadas a los 5 años y la app no puede borrar justificaciones. Una clave
foránea haría fallar el borrado (FR-011). La existencia se comprueba al guardar.

**Alternatives considered**: clave foránea y ampliar la purga con otra función `SECURITY DEFINER`: más código y permisos
sin beneficio.

## R3. Volver a pendiente al anular la importación

**Decision**: la vigencia se calcula al leer. `justificacionesVigentes` descarta el vínculo cuya importación tiene
`anulada_at`. Si la salida ya no existe por la retención, el vínculo sigue contando.

**Rationale**: no se escribe nada al anular, vale para cualquier vía de anulación y cubre un vínculo guardado a la vez
que se anula. La lista, el informe semanal, el estado de administración y el informe anual leen de ahí.

**Alternatives considered**: insertar una fila «desvinculado» por movimiento al anular: otro tipo sin explicación, y una
carrera entre anular y vincular.

## R4. La cadena de sustituciones no se rompe

**Decision**: separar «última fila de la cadena» de «vigente». Al justificar, `sustituye_a` apunta a la última fila
aunque su importación esté anulada. El trabajo nocturno hace lo mismo.

**Rationale**: hoy el trabajo nocturno inserta sin `sustituye_a` porque solo trata movimientos sin filas. Con R3 puede
tratar uno que ya tiene un vínculo anulado; sin enlazarlo quedarían dos últimas filas y no se sabría cuál cuenta.

## R5. Unidades

**Decision**: una salida importada se ofrece si `envases - vinculadas >= unidades del movimiento`, sin contar el vínculo
del propio movimiento. `envases` sale de `envasesImportados`, que pasa de `packages/reports` a `packages/db`. Si es nulo
(cantidad en texto o vacía), se ofrece mientras no tenga ningún vínculo vigente.

**Rationale**: `unidades` guarda la primera cifra del texto («10 comprimidos» → 10), que no son envases. La expresión ya
resuelve eso en el panel; `packages/siweb` no depende de `packages/reports` y sí de `packages/db`.

**Alternatives considered**: comparar con `unidades` sin más (admitiría 10 movimientos en una caja).

## R6. Concurrencia

**Decision**: `pg_advisory_xact_lock` sobre el id de la salida importada antes de leer las candidatas, como en las
retiradas.

**Rationale**: `FOR UPDATE` exige permiso de `UPDATE`, que la app no tiene (specs/029). El orden es siempre movimiento y
después salida, sin interbloqueos.

## R7. Día de una dispensación

**Decision**: `coalesce(fecha_original, día de fecha_venta en Madrid)`, para filtrar y para mostrar.

**Rationale**: es la fecha del registro, de `dispensacionesDevolucion` y de la conciliación con tickets. La candidata de
una entrega registrada a posteriori devuelve `fechaOriginal`; el resto, `fechaVenta`, como ahora.

## R8. Código nacional

**Decision**: comparar los 6 primeros dígitos en salidas importadas y dispensaciones.

**Rationale**: el séptimo es de control y los registros ya comparan así. Recepciones y retiradas no cambian.

## Límite conocido

El cierre diario de ventas puede abrir la discrepancia «ticket sin dispensación» para el ticket de una salida importada.
Es otra tarjeta de Pendientes, con su propio cierre. Este vínculo no la cierra; queda fuera de alcance en la especificación.
