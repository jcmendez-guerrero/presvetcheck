# Contract: `/api/informe-anual`

**Acceso**: `ROLES.informeAnual` (`veterinaria_responsable`, `admin`) en todos los endpoints. Otros roles: 403 `PROHIBIDO`.
Respuestas con `Cache-Control: no-store`. Campos y reglas en [data-model.md](../data-model.md).

`:anio` es un año de 4 cifras, no posterior al actual en Madrid; si no, 400 `VALIDACION`.

## Endpoints

| Método y ruta                      | Cuerpo                                                                                                                                 | Respuesta                    |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `GET /:anio`                       |                                                                                                                                        | `InformeAnual`               |
| `GET /:anio/versiones/:version`    |                                                                                                                                        | `VersionInformeAnual`        |
| `PATCH /:anio`                     | `iniciales` + `inicialesMotivo` (o ambos nulos), `explicacion` + `explicacionDiferencia` (la que se veía al escribirla); lo que cambie | `InformeAnual`               |
| `PUT /establecimiento`             | `nombre`, `nif`, `direccion`, `poblacion`                                                                                              | 204                          |
| `POST /:anio/lista`                |                                                                                                                                        | 202 `{ listaEstado }`        |
| `GET /:anio/lineas`                |                                                                                                                                        | `{ lineas: LineaInforme[] }` |
| `POST /:anio/lineas`               | `cn`, `lote`, `caducidad`, `unidades`, `motivo`, `nota?`                                                                               | 201 `LineaInforme`           |
| `POST /:anio/lineas/:id/confirmar` | `cn?`, `lote`, `caducidad`, `unidades`, `motivo?`, `nota?`, o `noEsMedicamento: true`                                                  | `LineaInforme`               |
| `DELETE /:anio/lineas/:id`         |                                                                                                                                        | 204; solo líneas `manual`    |
| `POST /:anio/terminar`             |                                                                                                                                        | `InformeAnual`               |
| `POST /:anio/reabrir`              | `motivo`                                                                                                                               | `InformeAnual`               |
| `POST /:anio/definitivo`           | `huella`, `motivoCorreccion?`                                                                                                          | 201 `{ version }`            |

`GET /:anio` no crea nada: sin preparación devuelve el cálculo y `listaEstado: "sin_lista"`.

## `InformeAnual`

| Campo                     | Contenido                                                                                           |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| `anio`, `anioTerminado`   |                                                                                                     |
| `establecimiento`         | sus cuatro datos, o nulo                                                                            |
| `calculo`                 | `CalculoInformeAnual`                                                                               |
| `iniciales`               | `{ valor, origen, motivo }`; origen `primer_informe`, `anio_anterior`, `manual` o `falta`           |
| `confirmacion`            | `{ listaEstado, listaAt, listaOmitidos, total, confirmadas, porRevisar, terminadaAt, existencias }` |
| `diferencia`              | número, o nulo si la confirmación no está terminada                                                 |
| `explicacion`             | la escrita, y `explicacionPropuesta` a partir de los motivos por lote                               |
| `movimientosSinConfirmar` | `{ id, fecha, nombre, cn, lote, unidades }[]`                                                       |
| `faltaParaDefinitivo`     | códigos de lo que falta; vacío si se puede dar por definitivo                                       |
| `huella`                  | de todo lo que se copiaría en la versión definitiva                                                 |
| `versiones`               | `{ version, creadoAt, creadoPor, motivoCorreccion }[]`                                              |
| `cambiosDesdeDefinitivo`  | cifras que ya no coinciden: `{ cifra, guardada, actual }[]`; nulo si no se puede comparar           |
| `siguienteDefinitivo`     | si el año siguiente ya es definitivo                                                                |

`VersionInformeAnual` devuelve solo la copia guardada, sin recalcular nada.

## Errores

| Código                                | HTTP | Cuándo                                                              |
| ------------------------------------- | ---- | ------------------------------------------------------------------- |
| `INFORME_ANIO_SIN_TERMINAR`           | 409  | terminar o dar por definitivo antes de que acabe el año             |
| `INFORME_LISTA_SIN_ACTUALIZAR`        | 409  | terminar sin una lista completa posterior al 31 de diciembre        |
| `INFORME_LINEAS_SIN_CONFIRMAR`        | 409  | terminar con líneas pendientes o por revisar; `details` las indica  |
| `INFORME_JUSTIFICACION_OBLIGATORIA`   | 422  | falta el motivo de una línea, o la nota si es «Otro»                |
| `INFORME_CONFIRMACION_TERMINADA`      | 409  | cambiar líneas o lista sin reabrir                                  |
| `INFORME_INCOMPLETO`                  | 409  | dar por definitivo cuando falta algo; `details` lo indica           |
| `INFORME_CIFRAS_CAMBIADAS`            | 409  | la huella ya no coincide: hay que volver a revisar                  |
| `INFORME_MOTIVO_CORRECCION`           | 422  | segunda versión o posterior sin motivo                              |
| `DEVOLUCION_CLIENTE_SIN_DISPENSACION` | 422  | devolución de cliente sin dispensación ni fecha                     |
| `DEVOLUCION_CLIENTE_NO_ENCONTRADA`    | 409  | retirada marcada como devuelta sin unidades devueltas que la cubran |

`POST /:anio/lista` con una lectura en curso devuelve 202 sin empezar otra. Un fallo de Siweb360 deja `listaEstado: "error"` y
conserva la lista anterior.

## Auditoría

| Acción                                            | Datos                                                |
| ------------------------------------------------- | ---------------------------------------------------- |
| `informe_anual_terminar`, `informe_anual_reabrir` | año, líneas, existencias o motivo                    |
| `informe_anual_definitivo`                        | año, versión, cifras y motivo de corrección          |
| `informe_anual_iniciales`                         | valor anterior, nuevo y motivo                       |
| `establecimiento_modificar`                       | nombres de los campos que cambian, nunca sus valores |

## Cambios en endpoints actuales

- **`POST /api/movimientos-siweb/:id/justificar`**, con motivo `DEVOLUCION_CLIENTE`: exige `errorDispensacion: true` y
  `dispensacionId` o `dispensadaEl`.
- **`GET /api/movimientos-siweb/:id/dispensaciones`** (nuevo, mismo acceso que `justificar`): dispensaciones vigentes o anuladas de ese
  medicamento, y del lote si consta, anteriores a la devolución. Fecha, lote y unidades; sin datos del titular ni de la receta.
- **`POST /api/retiradas`**: cada línea admite `devueltoPorCliente` (por defecto `false`).
