# Contrato de pantallas: fracciones

Textos en castellano claro y componentes existentes. Los controles tienen etiqueta visible y se manejan con teclado.

## Revisión de la receta

- Sin cajas y con fracciones: «Sin envases completos. En fracción: blíster 10 comprimidos, 2 · comprimido, 10».
- Con cajas, el texto actual no cambia.

## Resultado de la receta

Con `DISPENSAR_FRACCION`:

- Estado: «Dispensar en fracción». Texto: «No queda el envase completo».
- Una fila por formato: nombre, cantidad, lote que caduca antes y caducidad. Nunca un total conjunto.
- Botón principal: «Dispensar en fracción».
- Botón secundario: «El propietario no quiere la fracción». Vuelve a evaluar y muestra la siguiente opción.

Otros casos:

| Caso                                | Texto                                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------ |
| No autorizada                       | «Hay fracciones en Siweb360, pero CIMAVet no autoriza fraccionar este medicamento.»  |
| No consta                           | «No consta si CIMAVet autoriza fraccionar este medicamento. No se puede fraccionar.» |
| Existencias de fracciones no leídas | «No se han podido comprobar las fracciones en Siweb360.»                             |
| Productos sin clasificar            | «Hay productos por clasificar como caja o fracción», con acceso a la relación        |

## Dispensación

La casilla «Dispensación fraccionada» se muestra si CIMAVet lo autoriza y se dispensa el medicamento prescrito. Con
`DISPENSAR_FRACCION` ya está marcada y no se puede quitar. Al marcarla:

1. **Partes de la entrega**: formato, cantidad, lote y caducidad. Los lotes se proponen por caducidad y se pueden escribir
   a mano. «Añadir otro lote o formato» crea otra parte. «De una caja» solo aparece si hay cajas o es una entrega pasada.
2. **Motivo**: «Es lo que requiere el tratamiento» o «Lo pide el propietario». Sin valor inicial.
3. **Casilla** «El propietario está de acuerdo en llevarse una fracción». Sin marcar.
4. **Solo si no se puede comparar**: casilla «He comprobado que no supera lo recetado». En psicótropos no aparece: se indica
   que no se puede dispensar en ese formato.

Avisos antes de confirmar:

- «Al registrar la fracción, este medicamento queda cerrado: no se podrá entregar el resto con esta receta.»
- Cantidad distinta de la autorizada: «CIMAVet autoriza: {texto}. Puedes continuar; la entrega quedará marcada para que la
  revise la veterinaria responsable.»
- Cantidad mayor que las existencias: «En Siweb360 constan {n}. Compruébalo antes de seguir.»
- «Entrega un prospecto. La fracción debe mostrar el nombre, el lote y la caducidad.»
- Blíster: «Entrega el blíster intacto.»

En el alta manual, si CIMAVet no autoriza fraccionar o no consta, la casilla también se muestra, con el texto «CIMAVet no lo
autoriza o no consta. Puedes registrar la entrega, que quedará marcada para revisión».

Si falta algo, el botón de registrar indica qué falta. En entregas pasadas no se muestran existencias ni lote recomendado.

## Tras dispensar

El recordatorio de cobro nombra el producto que hay que pasar por caja: «Cobra: {formato}, {SKU}, {cantidad}».

## Relación con Siweb360

- Se listan juntos los productos del código nacional, cada uno con un selector «Caja completa» o «Fracción». Con fracción
  aparecen «Formato» y «Unidades por formato (si se conocen)».
- Lo propuesto viene seleccionado. Lo dudoso aparece sin seleccionar con «¿Es la caja o una fracción?».

## Administración: relaciones con Siweb360

La lista muestra de cada producto si es «Caja completa» o «Fracción» y, en este caso, su formato.
