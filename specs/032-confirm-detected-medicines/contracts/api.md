# Contrato de la API

Permisos: los de las rutas actuales de recetas. Las recetas de alta manual exigen además el permiso de alta manual.

## `PUT /api/recetas/:id/confirmacion` (ampliado)

Cada elemento de `lineas` admite `enReceta: true | false | null`. Omitirlo equivale a `null`.

Con `comprobadoConOriginal: true`, si se detectó más de un medicamento y la receta no es de alta manual:

| Situación                                       | Respuesta                                                     |
| ----------------------------------------------- | ------------------------------------------------------------- |
| Alguna línea detectada sin respuesta, u omitida | 422 `MEDICAMENTOS_SIN_CONFIRMAR`, `detalles: { lineas: [2] }` |
| Todas con `enReceta: false`                     | 422 `RECETA_SIN_MEDICAMENTOS`                                 |

Siempre, también en borrador:

| Situación                                                                                                              | Respuesta                                                |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `enReceta: false` en una línea con entrega vigente (al confirmar, también si se omite y no la cubre la tabla anterior) | 409 `MEDICAMENTO_YA_ENTREGADO`, `detalles: { linea: 1 }` |

Si falla, no se guarda nada.

Con `comprobadoConOriginal: false` (borrador) solo se guardan las respuestas: no cambian los estados de línea, los pedidos
ni el estado de la receta. Con `true` se aplican. Entonces, una línea guardada que se omite y no exige respuesta, como en
un alta manual, pasa a `NO_EN_RECETA`.

## `GET /api/recetas/:id` (ampliado)

- Cada línea añade `entregada`: si tiene alguna entrega vigente.
- Cada corrección añade `porNombre`: el nombre de la persona o, si aún no se conoce, su código (`por`).

## `PUT /api/recetas/:id/lineas/:orden/no-querida` (nuevo)

Cuerpo: `{ "noQuerida": true }` para marcar, `{ "noQuerida": false }` para deshacer. Repetir la misma petición no cambia
nada ni añade eventos.

Respuesta 200:

```json
{ "estadoLinea": "NO_QUERIDA", "estadoReceta": "DISPENSADA", "pedidosCancelados": 1 }
```

| Situación                                     | Respuesta                        |
| --------------------------------------------- | -------------------------------- |
| La receta o la línea no existen               | 404 `NO_ENCONTRADO`              |
| La línea no está en la receta                 | 409 `MEDICAMENTO_NO_DISPENSABLE` |
| La línea ya se entregó completa               | 409 `MEDICAMENTO_YA_ENTREGADO`   |
| La receta no se ha confirmado, o está cerrada | 409 `CONFLICTO`                  |

## `POST /api/recetas/:id/evaluar` (ampliado)

- No devuelve las líneas con `enReceta: false`.
- Cada línea añade `estado` (el guardado, o `null`) y `noQuerida: { por, porNombre, at } | null`.
- `resumen` no tiene en cuenta las líneas no queridas, salvo que lo sean todas.

## `POST /api/recetas/:id/comprobar` y `/validez` (ampliados)

Ignoran las líneas con `enReceta: false`. `comprobar` omite además las incidencias propias de las no queridas; `validez`
sí las tiene en cuenta.

## Dispensar y sustituir (ampliados)

`POST /api/dispensaciones`, `POST /api/sustituciones` y `POST /api/recetas/:id/lineas/:orden/sustituir-manual` responden
409 `MEDICAMENTO_NO_DISPENSABLE` si la línea no está en la receta o no se quiere. Al dispensar otra línea, las no queridas
o quitadas que vengan en `pendientes.lineas` se ignoran: ni pedido ni resguardo.

## Mensajes

| Código                       | Mensaje                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| `MEDICAMENTOS_SIN_CONFIRMAR` | Indica, para cada medicamento detectado, si está en la receta.                             |
| `RECETA_SIN_MEDICAMENTOS`    | La receta debe tener al menos un medicamento. Revisa los que has quitado.                  |
| `MEDICAMENTO_YA_ENTREGADO`   | Este medicamento ya se ha entregado. Si es un error, anula primero la entrega.             |
| `MEDICAMENTO_NO_DISPENSABLE` | Este medicamento no se puede entregar: no está en la receta o el propietario no lo quiere. |
