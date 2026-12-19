# Data Model: Tabla de registros navegable

Sin tablas ni migraciones nuevas. Todo son vistas de solo lectura o estado de pantalla.

## Tabla de registro (existente)

`{ nombre, columnas: string[], filas: (string | number | null)[][] }`, de `@mmx/reports`. No cambia.

La web la guarda junto con el periodo con el que se cargó: `{ tabla, desde, hasta }`.

La columna `CÓDIGO NACIONAL` existe en todos los registros y enlaza la fila con la ficha. Una celda sin 6 o 7 cifras no
ofrece «Ver medicamento».

## Estado de la tabla (solo en pantalla)

| Campo | Tipo | Inicial | Regla |
|---|---|---|---|
| `general` | texto | vacío | Coincide en cualquier columna |
| `porColumna` | texto por índice de columna | vacío | Todos a la vez, y además `general` |
| `orden` | `{ columna, sentido }` o nada | nada | Sin orden: el de la API |
| `pagina` | número | 1 | Vuelve a 1 al filtrar u ordenar |

Se reinicia al cargar otro registro. No se guarda en la dirección.

## Ficha del medicamento

Esquema zod `FichaMedicamento` en `packages/shared`; contrato en
[api-ficha-medicamento.md](./contracts/api-ficha-medicamento.md).

| Campo | Origen |
|---|---|
| `cn`, `desde`, `hasta` | La petición |
| `nombre` | Catálogo; si falta, el del movimiento más reciente |
| `catalogo` | Caché de CIMAVet, o `null` si ya no figura |
| `lotes[]` | Movimientos agrupados por lote |
| `totales` | Suma de los lotes |

### Lote del periodo

| Campo | Regla |
|---|---|
| `lote` | Texto exacto sin espacios en los extremos; `''` = sin lote, al final |
| `caducidades` | Distintas, en orden. Más de una es una discrepancia y se enseña. Las bajas no la traen |
| `totales` | Ver reglas |
| `movimientos` | Por fecha |

### Movimiento

| Campo | Entrada | Salida | Baja | Alta (solo psicótropos) |
|---|---|---|---|---|
| `fecha` | Recepción o, si falta, compra | La del registro | La del movimiento | La del movimiento |
| `tipo` | `entrada` | `salida_con_receta`, `salida_presencial`, `salida_online` | `baja`, `anulacion_baja` | `alta`, `anulacion_alta` |
| `unidades` | Envases | Envases completos | Envases | Envases |
| `unidadesTexto` | — | Texto si lo hay | — | — |
| `referencia` | Nº de albarán | Nº de receta | Motivo | Identificador |
| `importado` | `origenDatos = importado` | `metodoCaptura = importado` | no | no |
| `anulado` | no | `anulada` | no (tiene su propia línea) | no (tiene su propia línea) |

Las fechas se devuelven como día (`AAAA-MM-DD`) en Europe/Madrid.

### Reglas de los totales

- `entradas`: suma de `entrada`.
- `salidas`: suma de las tres salidas no anuladas.
- `bajas`: suma de `baja` menos `anulacion_baja`.
- `altas`: suma de `alta` menos `anulacion_alta`.
- `conFracciones`: verdadero si hay una salida no anulada con 0 envases completos y texto de unidades.
- No hay saldo: el periodo no empieza en cero y se confundiría con el stock (FR-017).
