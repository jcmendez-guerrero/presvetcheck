# Contract: `/api/movimientos-siweb`

Sin endpoints nuevos. Acceso, códigos y campos no citados, como hasta ahora.

## `GET /:id/candidatos`

Una salida puede devolver además:

| Campo           | Contenido                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------ |
| `tipo`          | `VINCULO_SALIDA_IMPORTADA`                                                                 |
| `id`            | id de la salida importada                                                                  |
| `fecha`         | `AAAA-MM-DD`                                                                               |
| `nombre`        | nombre del medicamento                                                                     |
| `lote`          | lote, o nulo                                                                               |
| `unidades`      | envases por vincular, o nulo si la cantidad del fichero falta o no es un número de envases |
| `unidadesTexto` | cantidad tal como venía en el fichero, o nulo si venía vacía; solo si `unidades` es nulo   |

Ningún dato del propietario ni de la receta.

En `VINCULO_DISPENSACION`, `fecha` es el día de entrega (`AAAA-MM-DD`) si se registró a posteriori.

## `POST /:id/justificar`

```json
{ "tipo": "VINCULO_SALIDA_IMPORTADA", "salidaImportadaId": "<uuid>", "nota": "<5 caracteres o más>" }
```

| Respuesta        | Cuándo                                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| 200              | Vínculo guardado                                                                                 |
| 400 `VALIDACION` | Falta el id o la nota es corta                                                                   |
| 404              | El movimiento no existe                                                                          |
| 409 `CONFLICTO`  | La salida no es del mismo medicamento y día, su importación está anulada o no le quedan unidades |

## Pantalla

Las salidas importadas van en el desplegable «Venta», con «· importado» al final. La cantidad se muestra como
`N ud.` o, si `unidades` es nulo, con `unidadesTexto`. Si los dos son nulos, «cantidad sin indicar».
