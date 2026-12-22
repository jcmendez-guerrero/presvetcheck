# Research: lote propuesto en modo formación

Investigación sobre el código de la rama con `specs/017` ya incorporada. No queda ningún NEEDS CLARIFICATION.

## R1. Origen de los lotes

- **Decisión**: reutilizar la consulta de ventas que ya existe (`revisarRetrospectivo`, en
  `apps/api/src/servicios/dispensaciones.ts`) y conservar `batch_number` y `expiry_date`, que hoy se descartan.
- **Motivo**: `StockMovementSchema` (`packages/siweb/src/schemas.ts`) ya lee ambos campos y la consulta ya filtra por
  variante, fecha y `sale_shipment`. No hacen falta más llamadas ni otro cliente.
- **Alternativas**: los tickets (no traen lote, `fixtures/siweb/README.md`); la copia local de movimientos (no garantiza
  tener el día pedido); las existencias actuales (prohibido por FR-007).

## R2. Dónde se calcula la propuesta

- **Decisión**: función pura `lotesVendidos` en `packages/domain/src/conciliacion.ts`, junto a
  `evaluarMovimientosRetrospectivos`. La pantalla solo pinta el resultado.
- **Motivo**: agrupar y decidir cuándo se puede proponer afecta a la trazabilidad; debe ser determinista y probarse con
  tablas de casos.
- **Regla**: se propone un lote solo si hay **una** opción y ninguna venta del día viene sin lote. Si otra venta no
  informa el lote, no se sabe que sea el único: se muestra la opción, pero no como propuesta.

## R3. Cómo llega a la pantalla

- **Decisión**: ampliar la respuesta de `POST /api/inventario/movimientos/retrospectivo`, que hoy no usa ninguna pantalla.
  Los campos nuevos se suman a los actuales.
- **Alternativa**: incluirlo en `/evaluar`. Descartada: una caída de Siweb360 haría fallar toda la evaluación, y FR-008
  exige poder seguir a mano.

## R4. Confirmación expresa (FR-004)

- **Decisión**: la propuesta se muestra en una tarjeta aparte y **no entra en la lista de envases** hasta pulsar
  «Confirmar este lote» (o «Elegir» si hay varios). El botón de registrar ya está desactivado sin envases; se añade un
  texto que explica qué falta.
- **Motivo**: no hay un estado «sin confirmar» que se pueda enviar por error.

## R5. Constancia del origen (FR-009)

- **Decisión**: nuevo valor `ventas_dia` de `MetodoCaptura`. El servidor lo comprueba contra las ventas que él mismo
  consulta al guardar: el lote tiene que estar entre los vendidos y la caducidad coincidir si la venta la trae. Si no, o
  fuera del modo formación (también en alta manual), rechaza con `VALIDACION`.
- **Motivo**: `metodo_captura` es `text` sin restricción en base de datos, así que **no hay migración**. Los informes
  escriben el valor tal cual.
- **Edición posterior**: al enviar, si lote o caducidad ya no coinciden con una opción, la pantalla lo manda como
  `manual`. Se decide al enviar y no en cada tecla, porque un campo de fecha emite valores intermedios.
- **Exceso de envases**: solo se admiten como `ventas_dia` los envases vendidos de cada opción. La pantalla separa el resto
  como `manual` al enviar, para no bloquear el registro; el servidor rechaza el exceso si le llega como `ventas_dia`.
- **Evidencia**: los lotes consultados quedan en `evidencia_stock_retrospectiva.movimientos_consultados` (`jsonb`). Las
  filas antiguas no los tienen y no se tocan.

## R6. Lote que no está entre los vendidos (FR-006)

- **Decisión**: aviso en pantalla, sin código de incidencia nuevo. La discrepancia se puede reconstruir con la evidencia.
- **Comparación**: sin espacios sobrantes y sin distinguir mayúsculas. Se guarda el texto original.

## R7. Causas de «sin propuesta» (FR-008)

| Situación                               | Respuesta                          |
| --------------------------------------- | ---------------------------------- |
| Sin ventas ese día                      | `SIN_VENTAS`                       |
| Hubo ventas, ninguna con lote           | `VENTAS_SIN_LOTE`                  |
| Código nacional sin relación con el TPV | `PRODUCTO_SIN_RELACION`            |
| Siweb360 sin configurar                 | `CONSULTA_NO_DISPONIBLE`           |
| Siweb360 falla                          | error actual `SIWEB_NO_DISPONIBLE` |

Hoy los casos tercero y cuarto se ven como «sin movimientos». Solo se distinguen en la consulta; el bloqueo forzable al
guardar no cambia.

## R8. Venta sin receta

- **Hallazgo**: `venta.tsx` **no ofrece el modo formación**; solo lo admite la API.
- **Decisión**: la API da la propuesta y valida `ventas_dia` también en ventas sin receta. Añadir el modo a esa pantalla
  queda fuera; se ha ajustado la US4 de la especificación.

- **Cambios de formato**: tampoco se dan en modo formación. `decidirLinea` solo los propone cuando falta existencia del
  prescrito, y en una entrega pasada las existencias no cuentan. Se prueba la sustitución, que sí se puede registrar.

## R9. Frecuencia del lote en ventas reales (comprobado el 2026-12-19)

Consulta de solo lectura, autorizada, de todas las ventas del TPV entre junio y diciembre de 2026. Se cuentan como
medicamentos los productos con código nacional en el SKU o en el nombre.

- **Desde el 1 de septiembre de 2026**: el 100 % de las ventas de medicamentos trae lote y el 99 % también caducidad.
- **Antes de esa fecha**: ninguna trae lote (`VENTAS_SIN_LOTE`); se mantiene la entrada manual.
- **Varios lotes**: cada medicamento vendido un mismo día salió de un único lote. El caso de varios se mantiene por
  seguridad.
- **Almacenes**: el 98 % salió de Farmacia y ningún medicamento se vendió el mismo día desde dos almacenes.
- **Quién elige el lote**: el empleado, a mano, en el TPV (`SPEC.md`, D-02). Puede equivocarse: alguna venta consta con un
  lote ya caducado, lo que refuerza la confirmación expresa (FR-004).

## R10. Pruebas de la pantalla

- **Hallazgo**: las pruebas web pintan HTML estático, y la aplicación local sin token de Siweb360 no tiene cliente, así que
  la consulta solo devolvería `CONSULTA_NO_DISPONIBLE`.
- **Decisión**: Playwright intercepta con `page.route` la consulta de ventas y el registro, y comprueba lo que envía la
  pantalla. Las comprobaciones del servidor se prueban en la API con cliente simulado.
- **Alternativa**: un servidor local que imite Siweb360. Descartada: tendría que imitar también catálogo, almacenes y
  existencias.
