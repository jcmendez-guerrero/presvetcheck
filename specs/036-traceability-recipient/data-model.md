# Data Model: Persona destinataria en la trazabilidad por lote

Sin tablas, columnas ni migraciones nuevas. Los tipos de respuesta son esquemas zod en
`packages/shared/src/schemas/trazabilidad.ts`.

## Destinatario (calculado, no se guarda)

| Campo       | Tipo         | Origen                                                 |
| ----------- | ------------ | ------------------------------------------------------ |
| `nombre`    | texto o nulo | Venta; si no, titular de la receta; o salida importada |
| `telefono`  | texto o nulo | Igual                                                  |
| `direccion` | texto o nulo | Igual, **solo si no hay teléfono legible** (FR-002)    |
| `rega`      | texto o nulo | `receta.rega`                                          |
| `borrable`  | sí o no      | Venta propia, sin receta y presencial (FR-024)         |

Sin ninguno de los cuatro primeros, la entrega no aparece en el mapa y la página escribe «Persona no identificada». El DNI, también
enmascarado, no forma parte del tipo (FR-007). Un dato dañado vale `no se puede leer`.

## Resumen de localización

| Campo          | Contenido                                                                        |
| -------------- | -------------------------------------------------------------------------------- |
| `localizables` | `{ entregas, unidades, conFracciones }` de las vigentes con teléfono o dirección |
| `sinLocalizar` | Lo mismo de las demás vigentes                                                   |

Invariante (SC-003): `localizables.entregas + sinLocalizar.entregas` = dispensaciones y ventas vigentes del lote. No
cuentan las anuladas, las retiradas ni las bajas.

## Apunte de auditoría (`audit_event`, solo inserción)

| Campo       | Valor                                                                           |
| ----------- | ------------------------------------------------------------------------------- |
| `accion`    | `trazabilidad_destinatarios`                                                    |
| `entidad`   | `lote`                                                                          |
| `entidadId` | nulo                                                                            |
| `despues`   | `{ cn, lote, uso, entregas }`; `uso`: `pantalla`, `lista`, `informe`, `impreso` |

El borrado de un contacto usa la acción `contacto_voluntario_borrar`, entidad `dispensacion`, con `{ cn, dispensaciones }`
en `despues` y nada en `antes`. El nombre de quien accede o borra se guarda en `usuario` (specs/023), que la purga elimina a
los 5 años de su última actividad.

## Contacto voluntario (tabla `propietario` existente)

Venta sin receta en la tienda: `nombreEnc` y `movilEnc`, los dos o ninguno; `dniEnc`, `dniHash` y `direccionEnc` nulos. Sin
datos no se crea fila, como hoy. Borrarlo vacía las cinco columnas y conserva la fila. La conservación de 5 años ya cubre la tabla.
