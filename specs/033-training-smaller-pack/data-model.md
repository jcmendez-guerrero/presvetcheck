# Data Model: Entregar o registrar un envase más pequeño del mismo medicamento

Sin cambios en la base de datos.

## Entregado (entrada del dominio)

Entregas vigentes de una línea, agrupadas por código nacional.

| Campo           | Tipo               | Origen                                |
| --------------- | ------------------ | ------------------------------------- |
| `cn`            | texto              | `dispensacion.cn`                     |
| `medicamento`   | `MedicamentoInfo`  | CIMAVet, por `dispensacion.nregistro` |
| `presentacion`  | `PresentacionInfo` | CIMAVet, por `dispensacion.cn`        |
| `envases`       | entero ≥ 0         | suma de `dispensacion.unidades`       |
| `unidadesForma` | entero ≥ 0         | suma de `dispensacion.unidades_forma` |

Solo cuentan las que cumplen `dispensacionVigente`: ni anulaciones ni anuladas. Si CIMAVet ya no tiene el medicamento,
`medicamento` y `presentacion` son `null` y se aplica el paso 3 de [research R4](research.md#r4-máximo-de-envases).

## EntradaDecision (ampliada)

- `entregado?: Entregado[]` (por defecto, vacío).
- `prescrito.unidadesForma?: number | null` (por defecto, `null`): unidades que indica la receta.
- `entregaPasada?: boolean` (por defecto, `false`). Si es `true`, no se miran existencias para ofrecer presentaciones.

## PresentacionElegible (salida, en `evidencias.presentaciones`)

| Campo            | Tipo                                                            | Regla                                                  |
| ---------------- | --------------------------------------------------------------- | ------------------------------------------------------ |
| `cn`             | texto                                                           |                                                        |
| `nombre`         | texto                                                           |                                                        |
| `contenido`      | texto o `null`                                                  | cantidad y unidad del envase («14 Comprimido»)         |
| `tipo`           | `MISMA_PRESENTACION`, `CAMBIO_FORMATO` o `CAMBIO_CONCENTRACION` | de `evaluarAlternativaFormato`                         |
| `restantes`      | entero ≥ 0                                                      | R4                                                     |
| `disponible`     | entero o `null`                                                 | no caducados; `null` en una entrega pasada             |
| `motivos`        | `CodigoEquivalencia[]`                                          | por qué incumple la regla; vacío si la cumple          |
| `avisos`         | `CodigoIncidencia[]`                                            | cambios y dosis no ajustable                           |
| `nota`           | texto o `null`                                                  | nota para el tutor si cambia la concentración          |
| `lotes`          | `ResultadoFefo` o `null`                                        | `null` en una entrega pasada o sin existencias         |
| `admiteFraccion` | booleano                                                        | solo la prescrita: aún se puede entregar en fracciones |
| `porDefecto`     | booleano                                                        | una como máximo                                        |

De un psicótropo, `restantes` es como mucho 1 entre todos los tamaños.

**Orden**: la prescrita primero; después las que cumplen la regla, de mayor a menor contenido; al final, las que no.

**Por defecto**: el `cn` de la decisión si se puede elegir y tiene `restantes > 0` o `admiteFraccion`; si no, la primera que lo
cumpla; si no hay, ninguna.

**Se puede elegir** si `motivos` está vacío y, en vivo y para las distintas de la prescrita, `disponible > 0`. Con
`restantes = 0` la pantalla no la deja elegir, salvo en alta manual, donde el exceso es un aviso.

En alta manual se puede elegir cualquiera de la lista, también con `motivos`.

**Con `ALLOW_PACK_SIZE_CHANGE=false`**: solo aparece la prescrita, salvo en alta manual.

## Estados de la línea

| Desde                            | Entrega de envases enteros              | Hasta               |
| -------------------------------- | --------------------------------------- | ------------------- |
| `PENDIENTE`, `PENDIENTE_ENTREGA` | menos que los `restantes` de la elegida | `PENDIENTE_ENTREGA` |
| `PENDIENTE`, `PENDIENTE_ENTREGA` | igual o más que los `restantes`         | `DISPENSADA`        |

Con `cerrarResto`, una entrega menor que los `restantes` también lleva a `DISPENSADA`. Anularla devuelve la línea a pendiente.

Las fracciones completan la línea cuando cubren las unidades pendientes ([R5](research.md#r5-cuándo-queda-completa-la-línea)).
