# Contract: API

## POST /api/trazabilidad/destinatarios (nueva)

Roles: `empleado`, `veterinaria_responsable`, `admin` (`ROLES.lecturaRegistros`). `Cache-Control: no-store`.

```text
cuerpo { cn: string (6 o 7 cifras); lote: string (1 a 100); uso?: 'pantalla' | 'lista' | 'informe' | 'impreso' }
```

`uso` por defecto: `pantalla`. `lote` es obligatorio: no hay destinatarios de un medicamento completo (FR-006).

```text
200 json (pantalla, impreso)
{
  destinatarios: Record<idMovimiento, { nombre, telefono, direccion, rega: string | null; borrable: boolean }>
  localizables:  { entregas: number; unidades: number; conFracciones: boolean }
  sinLocalizar:  { entregas: number; unidades: number; conFracciones: boolean }
}
200 xlsx (lista)    avisar-{cn}-{lote}.xlsx
200 xlsx (informe)  trazabilidad-{cn}-{lote}-destinatarios.xlsx
```

| Estado  | Cuándo                                                    | Apunte |
| ------- | --------------------------------------------------------- | ------ |
| 400     | Cuerpo no válido o sin lote                               | No     |
| 401/403 | Sin sesión o sin rol                                      | No     |
| 404     | No constan movimientos de ese lote                        | No     |
| 500     | No se pudo guardar el apunte; la respuesta no lleva datos | No     |

El apunte se confirma antes de responder. `destinatarios` incluye las entregas anuladas, que el recorrido sigue
mostrando; los recuentos y la lista, no.

**Lista**: `FECHA | UNIDADES | REFERENCIA | MOVIMIENTO | NOMBRE | TELÉFONO | DIRECCIÓN | CÓDIGO REGA | CONTACTO` (`Sí` o
`Sin datos de contacto`).

**Informe**: `tablasTrazabilidad` con las columnas `DESTINATARIO`, `CONTACTO` y `CÓDIGO REGA` al final de «Salidas» y la
fila `Aviso: Contiene datos personales` en «Resumen».

## GET /api/trazabilidad/destinatarios/consultas (nueva)

Roles: `veterinaria_responsable`, `admin`. `no-store`. Consulta: `desde` y `hasta` (fechas de Madrid, obligatorias).

```text
200 { consultas: { at, nombre, accion: 'pantalla' | 'lista' | 'informe' | 'impreso' | 'borrado',
                   cn, lote: string | null, entregas: number }[] }    // de la más reciente a la más antigua
```

## DELETE /api/dispensaciones/:id/contacto (nueva)

Roles: `veterinaria_responsable`, `admin`. Borra el contacto de una venta propia, sin receta y presencial.

| Estado | Cuándo                                                         |
| ------ | -------------------------------------------------------------- |
| 204    | Borrado, con su apunte en la misma transacción                 |
| 400    | La salida es con receta u online: su contacto no es voluntario |
| 403    | Otro rol                                                       |
| 404    | No existe, es importada o ya no tiene contacto                 |

## GET /api/registros/todas-salidas y /movimientos

Con `incluirPropietario=1`, las columnas del propietario van vacías en las ventas sin receta en la tienda (FR-025).

## GET /api/trazabilidad/recorrido y POST /api/trazabilidad/buscar

Sin cambios: nunca llevan datos de la persona destinataria.

## POST /api/dispensaciones (sin receta, `canal: 'presencial'`)

`propietario` nulo o con `nombre` y `movil`. Con uno solo, o con `direccion` o `dni`: `400 VALIDACION`, sin repetir los
datos en el error. La venta online y la dispensación con receta no cambian.
