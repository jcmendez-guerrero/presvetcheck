# Data Model: Trazabilidad de medicamentos por lote (022)

**Sin tablas, columnas ni migraciones nuevas.** Todo se calcula al consultar; lo único que se escribe es el
`audit_event` de la lista de contactos. Esquemas zod en `packages/shared/src/schemas/trazabilidad.ts`, con los tipos
inferidos de ellos.

## Fuentes

| Fuente                                               | Aporta                              | Cuenta si                                   |
| ---------------------------------------------------- | ----------------------------------- | ------------------------------------------- |
| `recepcion` + `recepcion_linea`                      | entrada, proveedor, albarán, series | recepción finalizada y línea de medicamento |
| `entrada_importada`                                  | entrada, proveedor, albarán         | importación no anulada                      |
| `dispensacion`                                       | salida con o sin receta, serie      | no anulada (si lo está, se ve y no suma)    |
| `salida_importada`                                   | salida                              | importación no anulada                      |
| `retirada` + `retirada_linea` + `retirada_anulacion` | baja y su anulación                 | siempre; la anulación resta                 |
| `siweb_movimiento` + `movimiento_justificacion`      | otras bajas y altas                 | justificación de tipo `MOTIVO`              |

Estos criterios son los de `RegistrosService` y no se repiten en código nuevo (research R1).

## Campos que se añaden a tipos existentes

Opcionales, para no cambiar las exportaciones:

| Tipo (`packages/reports`) | Campo                                 | Uso                                                         |
| ------------------------- | ------------------------------------- | ----------------------------------------------------------- |
| `Salida`                  | `recetaId`, `serie`, `fechaAnulacion` | enlace, atribución por serie, anulación junto a su original |
| `Baja`                    | `retiradaId`, `empleado`              | enlace y persona que la registró                            |

## LoteTrazado (identidad)

`cn` (seis dígitos) + `claveLote(lote)`. Dos códigos nacionales con el mismo lote son dos lotes trazados.

## MovimientoTraza

Amplía `MovimientoFicha` de 020 (`fecha`, `tipo`, `unidades`, `unidadesTexto`, `referencia`, `importado`, `anulado`):

| Campo            | Tipo                                                         | Notas                                                                                                  |
| ---------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `id`             | texto                                                        | único dentro de la respuesta                                                                           |
| `grupo`          | enum                                                         | `entrada`, `alta`, `con_receta`, `sin_receta_presencial`, `sin_receta_online`, `retirada`, `otra_baja` |
| `lote`           | texto                                                        | tal como se escribió; nulo si no consta                                                                |
| `proveedor`      | texto o nulo                                                 | en entradas, y en retiradas que lo indiquen                                                            |
| `motivo`         | texto o nulo                                                 | en bajas y altas                                                                                       |
| `empleado`       | texto o nulo                                                 | quien lo registró                                                                                      |
| `fechaAnulacion` | fecha o nulo                                                 |                                                                                                        |
| `altaManual`     | sí/no                                                        | receta registrada con posterioridad                                                                    |
| `prescrito`      | texto o nulo                                                 | medicamento prescrito, si hubo sustitución                                                             |
| `documento`      | `{ tipo: 'receta' \| 'recepcion' \| 'retirada', id }` o nulo | nulo en importados y ventas sin receta                                                                 |
| `entradaId`      | texto o nulo                                                 | entrada de la que salió, solo por número de serie (R13)                                                |

`referencia` no significa lo mismo que en la ficha de 020, donde las bajas llevan ahí el motivo:

| Movimiento                         | `referencia`                     | `motivo`               |
| ---------------------------------- | -------------------------------- | ---------------------- |
| Entrada                            | nº de albarán                    | nulo                   |
| Salida con receta                  | nº de receta                     | nulo                   |
| Salida sin receta                  | nulo                             | nulo                   |
| Retirada y su anulación            | nº de retirada (`RET-AAAA-NNNN`) | el de la línea         |
| Otra baja o alta y sus anulaciones | nulo                             | el de la justificación |

Nunca lleva datos del propietario ni las notas libres.

## Recorrido

| Campo                  | Contenido                                                                        |
| ---------------------- | -------------------------------------------------------------------------------- |
| `cn`, `lote`, `nombre` | el nombre es el del catálogo o, si no está, el del último movimiento             |
| `lote`                 | nulo en el recorrido de todo el medicamento                                      |
| `lotes`                | solo sin lote: por cada uno, lote (nulo: sin lote), caducidades, totales y saldo |
| `escrituras`           | formas distintas en que aparece el lote; vacío sin lote                          |
| `caducidades`          | caducidades distintas encontradas                                                |
| `origenes`             | por entrada: proveedor, albarán, fecha, unidades                                 |
| `destinos`             | por grupo con movimientos: unidades, número de movimientos y si hay fracciones   |
| `totales`              | `TotalesFicha` de 020                                                            |
| `saldo`                | entradas + altas − salidas − bajas                                               |
| `avisos`               | ver abajo                                                                        |
| `movimientos`          | `MovimientoTraza[]` por fecha; el mismo día, primero las entradas. Ver «Orden»   |
| `registrosDesde`       | fecha del movimiento más antiguo conservado en la app, o nulo                    |
| `generado`             | `{ at, por }`                                                                    |

**Orden**: la anulación de una retirada, de otra baja o de un alta va justo detrás de su original, en el sitio de este,
aunque sea de otra fecha; cada fila conserva la suya (FR-010). Por eso la última fila no siempre es la más reciente.

**Invariantes** (se comprueban en los tests):

- La suma de `origenes` es `totales.entradas`.
- La suma de los destinos de venta es `totales.salidas`; la de `retirada` y `otra_baja`, `totales.bajas`.
- La suma de `lotes` es `totales` y `saldo`.
- Una anulación de baja resta en el grupo de su original.

## Avisos

| Código                  | Cuándo                                                     |
| ----------------------- | ---------------------------------------------------------- |
| `SIN_ENTRADA`           | hay movimientos y ninguna entrada                          |
| `SALDO_NEGATIVO`        | `saldo < 0`                                                |
| `CADUCIDADES_DISTINTAS` | más de una caducidad                                       |
| `MOVIMIENTOS_SIN_LOTE`  | el medicamento tiene movimientos sin lote; lleva el número |

La web traduce cada código a texto. `SIN_ENTRADA` y `SALDO_NEGATIVO` pueden darse a la vez y se muestran ambos.

## ResultadoBusqueda

`cn` y `lote` (nulos si el movimiento no los tiene), `nombre`, `caducidades`, `primerMovimiento`, `ultimoMovimiento` y
`saldo`. Si falta `cn` o `lote`, `saldo` es nulo; sin `lote` se abre el recorrido del medicamento, y sin
`cn`, ninguno.

## Contacto

Una fila por entrega no anulada del lote: `fecha`, `unidades`, `unidadesTexto`, `tipo`, `nombre` y `telefono` (ambos
nulos si no constan). La respuesta añade `sinContacto`: número de entregas sin nombre ni teléfono, y sus envases.

## Auditoría

| Campo       | Valor                                                 |
| ----------- | ----------------------------------------------------- |
| `accion`    | `trazabilidad_contactos`                              |
| `entidad`   | `lote`                                                |
| `entidadId` | `{cn}/{claveLote}`                                    |
| `despues`   | `{ motivo, formato, entregas }`, sin datos personales |
