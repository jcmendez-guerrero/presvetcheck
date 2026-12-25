# Research: Informe anual de existencias

Decisiones de la Fase 0. No queda ninguna duda sin resolver. El código citado es el de `origin/main` a 2026-12-23.

## R1. Dónde se calcula

- **Decisión**: función pura `calcularInformeAnual()` en `packages/domain/src/informe-anual.ts`. Recibe movimientos ya leídos y
  el año, y devuelve cifras y avisos.
- **Motivo**: qué motivo va a cada línea es un criterio regulatorio y la constitución lo sitúa en el dominio.
- **Descartado**: `packages/reports`, como la trazabilidad, que solo presenta datos; sumar en SQL, porque los criterios quedarían
  repartidos y serían difíciles de probar.

## R2. De dónde salen los movimientos

- **Decisión**: `RegistrosService.movimientosInformeAnual(desde, hasta, filtro?)` reúne `entradas()`, `altas()`, `bajas()` y
  `salidasAnalisis()`. A `SalidaAnalisis` se le añaden lote, número de serie y cantidad en texto, y a `salidasAnalisis()`, el
  filtro por medicamento. A las bajas y altas se les añade el código del motivo, que hoy solo llega como texto.
- **Motivo**: son las consultas de los registros oficiales. `salidasAnalisis()` ya elige sus columnas sin datos del titular.
- **Anulaciones**: `bajas()` devuelve la retirada en su fecha y la anulación en la suya, como pide la spec. No se usa
  `bajasVigentes()`, que quita una retirada anulada más tarde y cambiaría un año cerrado. Una dispensación anulada no cuenta
  nunca, como en el registro de salidas.
- **Movimientos de Siweb360**: solo cuentan los que tienen un motivo. Los vinculados a una entrada, venta o retirada ya cuentan por
  ese registro.

## R3. Envases fraccionados

- **Decisión**: una entrega con `unidadesForma` es fraccionada. Las del mismo medicamento, lote y número de serie son una caja, que
  cuenta en la fecha de la primera entrega vigente, aunque sea de un año anterior. Sin número de serie, cada entrega es una caja y
  se avisa.
- **Consecuencia**: si una caja se abrió en diciembre y se entrega más en enero, enero suma 1 entrega y 0 cajas.
- **Varios formatos** (specs/031): una entrega con un blíster y comprimidos sueltos del mismo lote son varias filas del registro, pero
  una sola entrega y una caja.
- **Lectura**: para las series que aparecen en el año se consultan también sus entregas anteriores.

## R4. Cantidades importadas en texto

- **Decisión**: si la cantidad es un número, son envases, como en `specs/026`. Si es un texto, cuenta el número que va delante de
  «caja», «envase» y sus plurales. Si no lo hay, cuenta 1. Siempre se avisa
  de cuántas filas son texto.
- **Motivo**: la importación guarda la primera cifra: «10 comprimidos» quedaría como 10 envases. Sobres, viales, jeringas,
  tubos y frascos no se cuentan como envases: la app ya los trata como partes de una caja (`packages/domain/src/fraccion.ts`).
- **Límite**: no se cuentan como salidas fraccionadas, porque el texto no permite saberlo con certeza.

## R5. Devoluciones de cliente

- **Decisión**: al confirmar un movimiento con el motivo «Devolución de cliente», la persona declara que fue un error de
  dispensación y elige la dispensación. Si es anterior a la app, escribe la fecha. Se guarda en
  `movimiento_justificacion.dispensacion_id`, que ya existe, o en la columna nueva `dispensada_el`.
- **Cuenta**:

  | Dispensación                                  | Entradas | Salidas | Error de dispensación |
  | --------------------------------------------- | -------- | ------- | --------------------- |
  | Vigente, del mismo año                        | 0        | 0       | +1                    |
  | Anulada                                       | 0        | +1      | +1                    |
  | Vigente, de un año anterior                   | +1       | +1      | +1                    |
  | Sin indicar (confirmada antes de este cambio) | 0        | 0       | +1, con aviso         |

- **Retirada posterior del mismo envase**: la línea de retirada lleva la marca `devuelto_por_cliente` y no suma. La API solo la
  admite si hay unidades devueltas de ese medicamento y lote que no se hayan retirado ya.
- **Descartado**: deducirlo por lote, porque puede haber otras cajas del mismo lote y se ocultaría una retirada real.

## R6. Leer el inventario de Siweb360

- **Decisión**: `leerInventario()` en `packages/siweb`. Lista las variantes con `warehouse_id` del almacén Farmacia, se queda con las
  que tienen stock distinto de 0 y con las relacionadas con un medicamento, y pide el detalle de cada una (`stock_levels[]`). Suma
  las ubicaciones de un mismo lote y caducidad.
- **Unidades**: `on_hand`, no `available`: las reservadas también están en la farmacia.
- **Motivo de no usar `StockService`**: omite lotes a 0 o negativos y da por no disponible todo el medicamento si una fila no tiene
  lote. Es correcto para dispensar, pero aquí hay que enseñar esos casos.
- **Casos especiales**: sin relacionar, sin lote, sin caducidad, negativo o ilimitado salen como línea con su aviso. Un producto
  ilimitado solo se incluye si está relacionado con un medicamento: el resto del catálogo no pertenece a ningún almacén. Los
  ilimitados que se dejan fuera se cuentan y la pantalla dice cuántos son.
- **Productos de fracción** (specs/031): no salen en la lista. Su caja ya contó entera al abrirla y sus unidades no son envases. Los
  dudosos, sin clasificar, sí salen para que alguien los revise.
- **Sin comprobar con datos reales**: que `warehouse_id` limite los totales, como dice `docs/ref/siweb360-openapi.json`. El detalle se
  filtra igualmente por almacén.
- **Demo**: sin token se usa `fixtures/siweb/demo-stock.json`, como en el resto de la app.

## R7. Lectura larga

- **Decisión**: `POST …/lista` responde 202 y la API lee en segundo plano, como la comparación de contactos de `specs/027`. El estado
  se guarda en la preparación y la pantalla lo consulta cada 2 s. Las líneas se escriben en una sola transacción al final.
- **Motivo**: puede tardar minutos. Si falla, queda la lista anterior y no se puede terminar con una incompleta.
- **Descartado**: una tarea del worker, porque la persona está esperando.

## R8. Ajuste al 31 de diciembre y líneas que cambian

- **Decisión**: al confirmar, el ajuste de un lote es salidas − entradas con fecha posterior al 31 de diciembre registradas hasta ese
  momento, con la función de R1. Se guarda con la línea. Antes de fin de año es 0.
- **Comparación**: se comparan existencias a 31 de diciembre, no las del momento: lo contado más su ajuste, con lo de Siweb360 más el
  ajuste que había al traer la lista. Si difieren, hace falta un motivo.
- **Revisar de nuevo**: tras actualizar la lista, una línea se marca si cambia esa cifra de Siweb360 a 31 de diciembre. Una venta de
  enero baja el stock y sube el ajuste, así que no obliga a repetir. Es la lectura que se hace de «líneas que hayan cambiado»
  (FR-022).
- **Terminar**: exige una lista completa traída después del 31 de diciembre, sin líneas pendientes ni por revisar.

## R9. Borrador y definitivo

- **Decisión**: la preparación y sus líneas admiten cambios. Al dar el informe por definitivo se inserta una fila en `informe_anual`
  con la copia completa en `jsonb`: establecimiento, cifras, explicación, avisos y líneas. Trigger y permisos impiden cambiarla o
  borrarla.
- **Corrección**: es otra fila, con `version` + 1 y motivo. Para cambiar la confirmación, antes se reabre la preparación.
- **Lo que se firma es lo que se vio**: la pantalla envía la huella de las cifras y la API rechaza si han cambiado.
- **Cambios posteriores** (FR-028): al abrir un año definitivo se recalcula y se compara. No se compara cuando la purga de 5 años ya
  puede haber borrado registros de ese año, es decir, desde el 1 de enero del quinto año siguiente.
- **Conservación**: 5 años desde el fin del año del informe. Desde el 1 de enero del sexto año siguiente (el de 2026, el 1 de
  enero de 2032), `retention-sweep` borra sus versiones, la preparación y las líneas. La copia incluye el NIF, que puede ser un
  DNI, y la constitución obliga a borrar los datos personales de más de 5 años. La función `mmx_purgar_informes_anuales` sigue el
  patrón de `mmx_purgar_retiradas` (migración 0027). El papel firmado no depende de la app.
- **ADR**: se escribe antes que la migración, porque la tabla de solo inserción ya nace en el primer PR.

## R10. Existencias iniciales

- **Decisión**: las confirmadas en la última versión definitiva del año anterior. Si no hay ningún definitivo anterior, 0. Si hay
  alguno más antiguo pero falta el del año anterior, no se propone cifra y hay que escribirla con su motivo.
- **Aviso**: si el año anterior tiene una preparación sin terminar, se avisa antes de partir de 0.

## R11. PDF

- **Decisión**: documento HTML con estilos de impresión y `window.print()`, como `retirada-albaran.tsx`.
- **Descartado**: generar PDF en el servidor, que exige una dependencia pesada para un documento al año.
- **Volver a descargarlo**: la vista de una versión definitiva solo usa su copia guardada.

## R12. Datos del establecimiento

- **Decisión**: tabla `establecimiento` de una sola fila, editable desde el propio informe por los dos roles que lo ven. Cada versión
  definitiva guarda su copia.
- **Motivo**: son datos que cambia la persona. Como variables de entorno harían falta un despliegue y ficheros locales.
- **Privacidad**: el NIF puede ser el DNI de un autónomo. La auditoría anota qué campos cambian, no sus valores, y no va a logs.

## R13. Permisos

- **Decisión**: `ROLES.analisis` ya agrupa a la veterinaria responsable y administración, pero es de otra funcionalidad. Se añade
  `ROLES.informeAnual` con los mismos roles, comprobado en todos los endpoints.
- **Movimientos y retiradas**: siguen con sus permisos actuales. La API ya deja a administración confirmar movimientos, pero no
  abrir «Pendientes», que incluye otras tareas. El apartado de movimientos de esa pantalla pasa a un componente propio y se muestra
  también en el informe, así que los dos roles los confirman desde ahí (FR-019).

## R14. Movimientos de Siweb360 sin confirmar

- **Decisión**: `listarMovimientos(estado: 'sin_justificar')`, limitado al año y agrupado por lote en la pantalla.
- **Límite**: solo se conocen desde `ENTRY_CUTOVER_DATE` y hasta la última lectura nocturna. Si esa fecha falta o es posterior al 1 de
  enero, se avisa.
