# Research: Dispensar fracciones cuando no queda el envase completo

Rutas y comportamiento comprobados leyendo el código de esta rama. Los productos de ejemplo se han consultado en
Siweb360 solo en lectura.

## R1. Por qué falla hoy

| Situación                                      | Qué ocurre                                                                                                  | Dónde                                               |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Solo la caja está relacionada                  | Se devuelve la relación guardada y nunca se buscan los demás productos del código nacional                  | `packages/siweb/src/mapeo.ts` (`resolver`)          |
| Nada está relacionado                          | Los tres coinciden por nombre: hay que elegir uno y, mientras tanto, no hay existencias que leer            | `mapeo.ts`, `apps/api/src/puertos/stock.ts`         |
| Los tres están relacionados                    | Se suman blísteres y comprimidos como cajas                                                                 | `packages/siweb/src/stock.ts`                       |
| Se quiere registrar la fracción                | Solo con decisión `DISPENSAR`, cajas disponibles y unidades en la receta                                    | `dispensaciones.ts` (bloque 2b), `dispensacion.tsx` |
| Una línea ya `DISPENSADA` recibe otra petición | No se comprueba el estado de la línea, solo el tope de cajas; una fracción no suma cajas y lo dejaría pasar | `dispensaciones.ts` (`dispensarConReceta`)          |

## R2. Cómo reconocer una fracción

**Decision**: una función pura en `packages/domain` propone el tipo de cada producto a partir de `attributes.variant`,
`name`, `sku` y `product_code`:

1. `fraccion`, si el atributo o el nombre contienen «Fraccionada» o «Fraccionado». El formato es el texto que sigue.
2. Desconocido, si no lo dicen pero el SKU es el de otro producto del mismo código nacional más `-Vn`.
3. `caja`, en los demás casos.

El contenido del formato («Blister 10 comprimidos» → 10; «Comprimido» → 1) se obtiene ampliando `parseFraccion`. Si no se
entiende, queda vacío y se puede escribir a mano. La extracción del código nacional del SKU admite además dos cifras tras
el punto y el sufijo: `CN591970.06-V1`.

**Rationale**: los cuatro productos de fracción que existen llevan «Fraccionada» en el atributo y en el nombre. El sufijo
`-Vn` por sí solo no sirve: otros artículos lo usan para tallas y tamaños. Uno de los cuatro tiene una errata
(«comprimdos»), por lo que el contenido no puede ser obligatorio.

**Alternatives considered**: exigir un cambio de SKU o de nombre en Siweb360 (contradice SC-006); decidir solo por
`-Vn` (falsos positivos).

## R3. Dónde guardar qué es caja y qué es fracción

**Decision**: tabla nueva `siweb_variante_formato`. `siweb_variant_map` pasa a significar «productos que son la caja», que
es como ya la leen todos sus usos.

- Una fracción solo está en la tabla nueva.
- Si una persona decide que un producto con apariencia de fracción es la caja, la tabla nueva guarda esa decisión con
  `tipo = 'caja'`, para que la detección no la deshaga.
- `VariantResolver.guardar` es la única entrada a `siweb_variant_map` y rechaza lo clasificado como fracción.
- Una fracción guardada antes como caja se mueve al detectarla, en una transacción y con su `audit_event`.

**Rationale**: `siweb_variant_map` se lee en unos quince sitios: entradas, retiradas, costes, conciliación, movimientos,
informes, asistente. Con una columna `tipo`, olvidar un filtro contaría fracciones como cajas sin que nada fallase; las
retiradas, además, exigen una única relación por código nacional y dejarían de encolarse. Con otra tabla, el olvido es
imposible y no se toca ninguno.

**Relaciones anteriores**: además de al evaluar, el trabajo nocturno de conciliación (`apps/worker/src/jobs/conciliacion.ts`)
revisa todos los códigos nacionales relacionados con el catálogo ya cargado. Así ninguna fracción guardada como caja
sigue contando en informes y retiradas hasta que alguien evalúe ese medicamento. Repetirlo no cambia nada.

**Alternatives considered**: columna `tipo` en `siweb_variant_map` (lo anterior); reconocerlas siempre al vuelo, sin
guardar nada (no permite corregir, FR-019).

## R4. Detectar las fracciones que falten

**Decision**: para el medicamento prescrito se consulta el índice del catálogo en memoria (`IndiceCatalogo.porCn`)
aunque la caja ya esté relacionada. Las fracciones claras se guardan solas; las dudosas se devuelven «por clasificar» y no
aportan existencias. Si el índice no está disponible se usan las guardadas y, si no hay ninguna, se informa de que no se
han podido comprobar.

Al relacionar por primera vez se apartan antes las fracciones: si queda una sola caja, se relaciona sola, como hoy. Si no
hay producto de caja pero sí de fracción, las cajas son cero, no «sin relación».

**Rationale**: el índice no hace llamadas por consulta. Un producto recién creado aparece en un máximo de 15 minutos, su
periodo de recarga. Los equivalentes no se comprueban: fraccionarlos está fuera de alcance.

## R5. Leer las existencias

**Decision**: método nuevo `StockPort.fracciones(cn, medicamento)`, que devuelve lotes por formato. Usa
`StockService.lotesDeVariantes` con clave de caché propia (`{cn}:fraccion`). `lotes()` no cambia.

**Rationale**: `lotesDeVariantes` guarda por clave hasta 60 s; con la misma clave que la caja devolvería existencias
equivocadas. Con métodos separados ningún uso actual puede sumar fracciones.

Si no se leen las cajas, se mantiene `PENDIENTE_STOCK`. Si se leen las cajas pero no las fracciones, la evaluación sigue y
lleva el aviso `FRACCIONES_NO_COMPROBADAS`.

## R6. Decisión del motor

**Decision**: valor nuevo `DISPENSAR_FRACCION`, evaluado entre «hay cajas» y «cambio de formato». Se da si no hay cajas sin
caducar, CIMAVet autoriza fraccionar y algún formato tiene existencias sin caducar. `evidencias.fraccion` lleva siempre
los formatos, también cuando hay cajas o cuando no está autorizado, para poder ofrecerlos o explicar el motivo.

`decidirLinea` recibe `omitirFraccion`. Con él se salta ese paso y da el resultado de hoy. El rechazo se anota en la auditoría de la evaluación y de la sustitución. Hace falta porque el
propietario puede no querer la fracción: sin esa salida no se podría cambiar de formato, sustituir ni pedir.

**Rationale**: `DISPENSAR` haría creer que hay cajas. `DISPENSAR_CON_AVISO` significa cambio de formato en la API y en la
pantalla, que leen `alternativaFormato` sin comprobar si existe. Con un valor propio, los listados cerrados de decisiones
(`enums.ts`, `parcial.ts`, `textos.ts`, `estado.tsx`, `resultado.tsx`) son los puntos que hay que ampliar.

**Falta de dato**: `cimavet/repo.ts` convierte «no consta» en `false`. Se conserva la diferencia en
`PresentacionInfo.fraccionable` (`null` = no consta); ambos casos impiden fraccionar, con textos distintos.

## R7. Validar la cantidad

**Decision**: `validarFraccion`, pura, sustituye a `validarUnidadesFraccion`. La función antigua se retira al final, cuando nada la
usa, para que cada paso compile.

| Comprobación                                                                                                                         | Resultado                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| No autorizada o no consta                                                                                                            | Rechazo                                                                   |
| Supera lo recetado pendiente, si se puede comparar                                                                                   | Rechazo                                                                   |
| No se puede comparar, también si una entrega previa vigente no tiene contenido conocido                                              | Exige confirmar que no lo supera                                          |
| Parte tomada de una caja que llega a la caja completa                                                                                | Rechazo: es un envase completo                                            |
| Psicótropo por encima de un envase, o que no se puede comparar                                                                       | Bloqueo `PSICOTROPO_MAS_DE_UN_ENVASE`, que ya existe y no se puede forzar |
| No es múltiplo de la fracción del Nomenclátor, el texto no se entiende, o lo autorizado es un blíster y se entregan unidades sueltas | Aviso `FRACCION_DISTINTA_AUTORIZADA`                                      |
| La receta no indica unidades                                                                                                         | Aviso `FRACCION_RECETA_SIN_UNIDADES`                                      |

Cada parte se compara por separado con la fracción autorizada. Para distinguir «1 blíster de 10 comprimidos» de «10
comprimidos», `parseFraccion` conserva el envase de la fracción. Una parte tomada de una caja se entrega en blísteres
intactos, así que basta con que sea múltiplo.

**Alta manual**: la constitución (III) manda registrar los defectos como avisos. No autorizada, no consta, supera lo
recetado y psicótropos pasan a aviso con `comoAvisosAltaManual`; si no se puede comparar y no se confirma, se anota
`UNIDADES_SUPERAN_PRESCRITAS`. Que la parte de una caja llegue a la caja completa se sigue rechazando: es un error al
escribir, y se registra como caja.

Lo recetado, en unidades, es lo que indique la receta o, si solo dice cajas, cajas × unidades por caja. Para ZENRELIA 15 mg
el contenido del Nomenclátor viene en mg, así que las unidades salen de «3 fracciones de 10 comprimidos»: 30.

**Rationale**: los dos avisos corresponden a los puntos que debe confirmar la veterinaria responsable. Su severidad va en
`config/rules/receta-campos.v1.yaml` con `TODO(decision D-20)`: si responde que no, se cambia `AVISO` por
`BLOQUEANTE_DURO` sin tocar código. No hace falta otra variable de entorno.

## R8. Registrar la salida

**Decision**: una columna nueva `dispensacion.fraccion` (jsonb, validada con zod) con producto, formato, cantidad,
contenido, motivo y acuerdo. Una fila por lote y formato. Se mantienen `unidades = 0`, `unidadesForma` como marca de
fracción y `unidadesTexto` para el registro.

Si se conoce el contenido, `unidadesForma` es cantidad × contenido. Si no, es la cantidad del formato, y
`fraccion.contenido = null` lo indica. Esa suma no son unidades de dosificación: si una salida vigente de la línea está en ese
caso, el total entregado se trata como no comparable (R7).

**Rationale**: informes, registro y conciliación ya distinguen las fracciones por `unidadesForma` no nulo y no hay que
modificarlos. Son datos de constancia que no se consultan por separado, como `consentimientoTutor`. La tabla es de solo
inserción; la columna nueva es opcional y las filas antiguas no cambian. La anulación copia la fila completa.

**Cierre**: con fracción la línea queda siempre `DISPENSADA`. Se añade el rechazo de cualquier entrega sobre una línea
`DISPENSADA`, dentro de la transacción y con la fila bloqueada. Al anular, la línea se reabre como hoy.

## R9. Entregas pasadas

**Decision**: la consulta de ventas del día admite `variantId` y se hace una por producto entregado. Al registrar, el
servidor agrupa las partes por producto, compara cada grupo en unidades de su formato y guarda en cada salida la evidencia
del suyo.

Una parte tomada de una caja se busca entre las ventas de la caja y de todas sus fracciones, porque no se sabe con qué
producto se cobró. Basta con que haya alguna venta; las cantidades no se comparan. Si no hay ninguna, se aplica el bloqueo
forzable con motivo que ya existe. El alta manual no consulta ventas, como hoy.

## R10. Conciliación de tickets

**Decision**: la línea de ticket se descarta como caja si su nombre indica «Fraccionada» o coincide con el nombre guardado
de una fracción. Se aplica en los dos lectores: `packages/siweb/src/ventas.ts` y la conciliación de un ticket con varias
recetas (`apps/api/src/servicios/conciliacion.ts`). Las salidas en fracción siguen en Pendientes para comprobarlas a mano.

**Riesgo abierto**: las líneas de ticket solo traen nombre y cantidad, y todavía no hay ninguna venta de estas fracciones
en Siweb360. No se sabe si el ticket lleva el nombre completo de la variante. Antes de publicar hay que
verlo en el ticket de una venta de prueba. Hasta entonces, la prueba con el nombre real queda como `it.todo`. Si no lo lleva, se identifica por el movimiento de venta, que sí trae el producto y el documento
(`siweb_movimiento.variant_id` y `reference_id`).

**Movimientos de existencias**: los de las fracciones no llevan código nacional relacionado, igual que hoy, y no entran en la
revisión de movimientos sin justificar. Queda fuera de alcance. El movimiento que baja la caja al abrirla sí sigue
entrando, porque la caja está relacionada.

## R11. Informes

- **Registro de salidas**: usa `unidadesTexto`. Sin cambios.
- **Análisis**: una fracción suma cero cajas (`packages/reports/src/datos.ts`). Sin cambios.
- **Reporte semanal**: hoja nueva «4d Fracciones para revisar», con las entregas que lleven
  `FRACCION_DISTINTA_AUTORIZADA`.
- **Informe anual (specs/030, otra rama)**: cuenta una caja por entrega fraccionada si no consta el número de serie. Una
  entrega con dos lotes o formatos son dos filas y contaría dos cajas; esa spec ya prevé avisar de las fracciones sin
  serie. No se cambia aquí, pero conviene revisarlo al integrar ambas ramas.

## R12. Migración

**Decision**: una migración, solo con añadidos: la tabla y la columna. Lleva el siguiente número libre al integrar.
En esta rama sería la `0029`, pero otra rama ya usa ese número.
