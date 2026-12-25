# Contratos: lotes vendidos en la fecha original

## Consulta: `POST /api/inventario/movimientos/retrospectivo`

Petición sin cambios (`cn`, `fechaOriginal`, `unidadesRequeridas`). La respuesta conserva sus campos y añade:

```json
{
  "lotes": [{ "lote": "B2026", "caducidad": "2027-06-30", "unidades": 1, "documentos": ["T-2026-000101"] }],
  "propuesto": { "lote": "B2026", "caducidad": "2027-06-30", "unidades": 1, "documentos": ["T-2026-000101"] },
  "unidadesSinLote": 0,
  "motivoSinLotes": null
}
```

- `motivoSinLotes`: `SIN_VENTAS`, `VENTAS_SIN_LOTE`, `PRODUCTO_SIN_RELACION`, `CONSULTA_NO_DISPONIBLE` o `null`. Es
  `null` si y solo si `lotes` no está vacío.
- Cada elemento de `movimientos` añade `batch_number` y `expiry_date`.
- Errores sin cambios: `MODO_RETROSPECTIVO_DESHABILITADO` (403) y `SIWEB_NO_DISPONIBLE`.

## Registro: `POST /api/dispensaciones`

`envases[].metodoCaptura` admite `ventas_dia`. El servidor vuelve a consultar las ventas y exige:

| Caso con `ventas_dia`                                                   | Resultado    |
| ----------------------------------------------------------------------- | ------------ |
| Modo formación, lote vendido ese día y caducidad coincidente            | Se registra  |
| Modo formación, lote vendido sin caducidad en la venta                  | Se registra  |
| Modo formación, lote no vendido ese día o caducidad distinta            | `VALIDACION` |
| Modo formación, más envases `ventas_dia` de una opción que los vendidos | `VALIDACION` |
| En vivo o alta manual                                                   | `VALIDACION` |

Los envases `ventas_dia` de una misma opción se suman entre filas. La pantalla no llega a ese rechazo: al enviar, separa el
exceso en otra fila `manual`. Los demás métodos no cambian. Ningún bloqueo existente se relaja.

## Pantalla de dispensación (solo modo formación con fecha)

| Estado                  | Qué se ve                                                                        |
| ----------------------- | -------------------------------------------------------------------------------- |
| Consultando             | Indicador de carga; el escaneo y la entrada manual siguen disponibles            |
| `propuesto`             | «Lote vendido el DD/MM/AAAA», lote, caducidad, documento y «Confirmar este lote» |
| Varias opciones         | Lista con «Elegir» en cada una; ninguna marcada                                  |
| `unidadesSinLote` > 0   | Además, aviso de que hay envases vendidos sin lote informado                     |
| Opción sin caducidad    | «La venta no indica la caducidad: complétala»                                    |
| `motivoSinLotes`        | Texto de la causa y entrada manual                                               |
| `SIWEB_NO_DISPONIBLE`   | «No se han podido consultar las ventas» y «Reintentar»                           |
| Lote no vendido ese día | Aviso no bloqueante junto a los envases; no pide motivo                          |

Confirmar añade una fila con el menor valor entre los envases que faltan y los vendidos de ese lote (mínimo 1). Un lote
ya añadido no se puede confirmar dos veces. Al cambiar la fecha, el producto o desactivar el modo se quitan las filas
`ventas_dia`; las escaneadas o escritas se conservan. Al escanear, añadir un envase a mano o elegir otro lote vendido, si el total supera los envases
pedidos (1 si no se conocen), se descuentan envases de las filas `ventas_dia`, empezando por la última, hasta ajustar el
total; las filas escaneadas o escritas nunca se tocan. En alta manual la tarjeta no aparece.
