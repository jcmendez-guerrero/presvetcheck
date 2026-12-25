# Data Model: Informe anual de existencias

Una migración nueva. Los motivos de cada decisión están en [research.md](research.md).

## Tablas nuevas

### `establecimiento` (una sola fila)

| Campo                                         | Tipo              | Regla                    |
| --------------------------------------------- | ----------------- | ------------------------ |
| `id`                                          | integer           | clave; `CHECK (id = 1)`  |
| `nombre`, `nif`, `direccion`, `poblacion`     | text              | obligatorios, sin vacíos |
| `actualizado_por`, `created_at`, `updated_at` | text, timestamptz | quién y cuándo           |

Sin fila, el informe queda en borrador. La migración no inserta ningún valor.

### `informe_anual_preparacion` (una por año, editable)

| Campo                           | Tipo              | Regla                                                             |
| ------------------------------- | ----------------- | ----------------------------------------------------------------- |
| `anio`                          | integer           | clave                                                             |
| `lista_estado`                  | text              | `sin_lista`, `leyendo`, `completa`, `error`                       |
| `lista_iniciada_at`             | timestamptz       | una lectura de más de 15 minutos se da por abandonada             |
| `lista_at`                      | timestamptz       | momento de la última lista completa                               |
| `lista_omitidos`                | integer ≥ 0       | productos ilimitados sin relacionar que se dejaron fuera          |
| `iniciales`, `iniciales_motivo` | integer ≥ 0, text | nulos = valor propuesto (R10); si hay valor, motivo obligatorio   |
| `explicacion`                   | text              | explicación de las diferencias, hasta 2.000 caracteres            |
| `explicacion_diferencia`        | integer           | la que veía la persona; si cambia, hay que revisar la explicación |
| `terminada_at`, `terminada_por` | timestamptz, text | nulos mientras la confirmación está abierta                       |
| `created_at`, `updated_at`      | timestamptz       |                                                                   |

### `informe_anual_linea` (confirmación por lote, editable)

| Campo                                             | Tipo                    | Regla                                                                  |
| ------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------- |
| `id`, `anio`                                      | uuid, integer           | `anio` → preparación                                                   |
| `clave`                                           | text                    | única por año; ver abajo                                               |
| `origen`                                          | text                    | `siweb`, `registro` (tiene saldo y no está en Siweb360) o `manual`     |
| `variant_id`                                      | bigint                  | producto de Siweb360; nulo si no viene de allí                         |
| `cn`, `nombre`                                    | text                    | `cn` nulo si el producto no está relacionado                           |
| `lote_siweb`, `caducidad_siweb`, `unidades_siweb` | text, date, integer     | lo leído; unidades nulas si no son válidas (stock ilimitado)           |
| `aviso`                                           | text                    | `SIN_RELACIONAR`, `SIN_LOTE`, `SIN_CADUCIDAD`, `ILIMITADO`, `NEGATIVO` |
| `saldo_registro`, `saldo_incompleto`              | integer, boolean        | referencia (FR-016)                                                    |
| `ajuste_lista`                                    | integer                 | ajuste al 31 de diciembre cuando se trajo la lista                     |
| `lote`, `caducidad`, `unidades`                   | text, date, integer ≥ 0 | lo que confirma la persona                                             |
| `no_es_medicamento`                               | boolean                 | si es cierto, no suma ni exige lote, caducidad o unidades              |
| `ajuste`, `unidades_cierre`                       | integer                 | ajuste al confirmar; `unidades + ajuste`                               |
| `referencia_confirmada`                           | integer                 | `unidades_siweb + ajuste_lista` al confirmar                           |
| `motivo`, `nota`                                  | text                    | motivo de `MOTIVOS_JUSTIFICACION`; `OTRO` exige nota                   |
| `confirmada_por`, `confirmada_at`                 | text, timestamptz       | nulos = sin confirmar                                                  |

- **`clave`**: medicamento (o producto si no está relacionado), `claveLote(lote)` y caducidad leídos. Un lote añadido a mano que
  después aparece en Siweb360 es la misma línea.
- **Estado de la línea** (se calcula): _sin confirmar_ si falta `confirmada_at`; _por revisar_ si `unidades_siweb + ajuste_lista`
  ya no es `referencia_confirmada`; si no, _confirmada_. Lo marcado como «No es un medicamento», que solo se admite sin relacionar,
  pasa a _por revisar_ si después se relaciona con uno.
- **Motivo obligatorio** (FR-018): en líneas `manual`; cuando `unidades + ajuste ≠ unidades_siweb + ajuste_lista`; cuando se
  corrige el lote o la caducidad leídos; y cuando `unidades_siweb` es nulo.

**Al actualizar la lista**: se insertan las líneas nuevas; en las existentes solo cambian los datos leídos, el saldo y
`ajuste_lista`; las que ya no están en Siweb360 pasan a 0 unidades leídas. Se quitan las que no tienen confirmación, stock ni saldo.
Lo confirmado nunca se toca.

### `informe_anual` (versiones definitivas, solo inserción)

| Campo                     | Tipo              | Regla                                                                  |
| ------------------------- | ----------------- | ---------------------------------------------------------------------- |
| `id`                      | uuid              | clave                                                                  |
| `anio`, `version`         | integer           | únicos juntos; `version` empieza en 1 y no deja huecos                 |
| `motivo_correccion`       | text              | nulo en la versión 1; obligatorio en las siguientes                    |
| `criterios`               | integer           | versión de los criterios de cálculo                                    |
| `existencias`             | integer           | confirmadas a 31 de diciembre; las iniciales del año siguiente         |
| `datos`                   | jsonb             | copia completa: establecimiento, cálculo, explicación, avisos y líneas |
| `creado_por`, `creado_at` | text, timestamptz |                                                                        |

El trigger `mmx_append_only` impide cambiar, borrar o vaciar la tabla. `mmx_app` solo puede leer e insertar.

**Borrado a los 5 años** (FR-030): la función `mmx_purgar_informes_anuales(limite)`, que ejecuta `retention-sweep`, borra las
versiones, la preparación y las líneas de los años terminados hace más de 5. Nunca antes, aunque se pida. Es la única excepción del
trigger. `establecimiento` se conserva porque son los datos en uso.

## Columnas nuevas en tablas actuales

| Tabla                      | Columna                        | Regla                                                                                   |
| -------------------------- | ------------------------------ | --------------------------------------------------------------------------------------- |
| `movimiento_justificacion` | `dispensada_el` date           | solo con motivo `DEVOLUCION_CLIENTE` y sin `dispensacion_id`                            |
| `retirada_linea`           | `devuelto_por_cliente` boolean | por defecto `false`, también en las filas actuales; si es cierto, no suma en el informe |

En una devolución de cliente nueva, la API exige una de las dos: `dispensacion_id` (existente y del mismo código nacional) o
`dispensada_el`. Las unidades devueltas de una dispensación no pueden superar las entregadas (1 si fue fraccionada).

## Cálculo (`packages/domain`)

### Entrada: `MovimientoInforme`

| Campo                | Contenido                                                                  |
| -------------------- | -------------------------------------------------------------------------- |
| `fecha`              | día en Madrid, según el registro de origen                                 |
| `cn`, `lote`         | medicamento a 6 cifras y lote; nulos si no constan                         |
| `tipo`               | `entrada`, `salida`, `baja`, `anulacion_baja`, `alta`, `anulacion_alta`    |
| `unidades`           | envases                                                                    |
| `unidadesTexto`      | solo en salidas importadas con la cantidad en texto                        |
| `fraccion`           | nulo, o `{ serie }` con la serie nula si no consta                         |
| `motivo`             | código del motivo en bajas y altas                                         |
| `devueltoPorCliente` | en una retirada, si no debe sumar                                          |
| `dispensacion`       | en una devolución de cliente: `{ fecha, anulada }`, o nulo si no se indicó |

### Reglas

| Movimiento                    | Entradas | Salidas     | No conforme                                      |
| ----------------------------- | -------- | ----------- | ------------------------------------------------ |
| Entrada                       | +n       |             |                                                  |
| Salida de envases             |          | +n          |                                                  |
| Salida fraccionada            |          | +1 por caja |                                                  |
| Baja `CADUCADO`               |          | +n          | Caducados                                        |
| Baja `ROTURA`                 |          | +n          | Rotos/deteriorados                               |
| Baja `ALERTA_SANITARIA`       |          | +n          | Retirados del mercado                            |
| Baja `DEVOLUCION_PROVEEDOR`   |          | +n          | Devoluciones a proveedor                         |
| Baja `ROBO_PERDIDA`, `OTRO`   |          | +n          | ninguno; se muestran aparte en pantalla          |
| Alta `OTRO`                   | +n       |             |                                                  |
| Alta `DEVOLUCION_CLIENTE`     | según R5 | según R5    | Error de dispensación                            |
| Baja o alta `REVISION_*`      |          |             | ninguno; se muestran aparte                      |
| Baja con `devueltoPorCliente` |          |             | ninguno                                          |
| Anulación de baja o de alta   |          |             | lo mismo que su original, con el signo contrario |

Las fracciones se agrupan según R3 y los textos, según R4.

### Salida: `CalculoInformeAnual`

- `balance`: `iniciales`, `entradas`, `salidas`, `total` = iniciales + entradas − salidas.
- `noConformes`: `caducados`, `rotos`, `retiradosMercado`, `devolucionesProveedor`, `errorDispensacion` y `total`, su suma.
- `otrasSalidas`: `roboPerdida`, `otros`. Solo en pantalla.
- `revisiones`: entradas y salidas confirmadas como revisión. Solo en pantalla.
- `fraccionadas`: `entregas` y `cajas`.
- `avisos`: lista de `{ codigo, cantidad?, fecha? }`.

El **saldo de un lote** es entradas − salidas de todos sus movimientos. Es incompleto si queda negativo o si el lote no tiene
ninguna entrada. Su **ajuste** es salidas − entradas desde el 1 de enero siguiente.

### Avisos

| Código                          | Cuándo                                                              |
| ------------------------------- | ------------------------------------------------------------------- |
| `REGISTROS_INCOMPLETOS`         | el primer movimiento conservado es posterior al 1 de enero          |
| `FRACCIONES_SIN_SERIE`          | hay entregas fraccionadas sin número de serie                       |
| `FRACCIONES_CON_RETIRADA`       | un lote con fracciones tiene también bajas en el año                |
| `CANTIDADES_EN_TEXTO`           | hay salidas importadas con la cantidad en texto                     |
| `MOVIMIENTOS_SIN_CONFIRMAR`     | hay movimientos de Siweb360 del año sin confirmar                   |
| `MOVIMIENTOS_NO_LEIDOS`         | la app no lee los movimientos de Siweb360 desde el 1 de enero (R14) |
| `DEVOLUCIONES_SIN_DISPENSACION` | hay devoluciones de cliente sin dispensación indicada               |
| `CIFRA_NEGATIVA`                | alguna cifra del informe es negativa                                |
| `ANIO_ANTERIOR_SIN_CERRAR`      | el año anterior tiene una preparación sin versión definitiva        |

Informan; ninguno impide continuar (FR-025).

## Estados

```text
Preparación:  abierta ──terminar──▶ terminada ──dar por definitivo──▶ versión 1
                 ▲                      │  │
                 └───────reabrir────────┘  └──corregir (con motivo)──▶ versión 2, 3…
```

- **Terminar**: el año ha acabado, la lista está completa y es posterior al 31 de diciembre, y todas las líneas están confirmadas.
- **Con la preparación terminada**, ni la lista ni las líneas cambian. Las existencias iniciales y la explicación sí.
- **Dar por definitivo**: preparación terminada, establecimiento completo, existencias iniciales conocidas y, si hay diferencias,
  explicación. Se calcula dentro de la transacción, con un bloqueo por año.
- **Diferencia** = existencias confirmadas − total. 0 → «NO EXISTEN DIFERENCIAS»; otro valor → «EXISTEN DIFERENCIAS».
