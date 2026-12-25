# ADR-23 · Informe anual: copia completa de solo inserción por versión

- **Estado:** propuesta (pendiente de aprobación de JC)
- **Especificación:** `specs/030-annual-stock-report/`

## Contexto

El establecimiento firma cada año un informe de existencias. Los registros de los que sale pueden cambiar después: una
importación que se anula, un movimiento de Siweb360 que se confirma tarde o la purga a los 5 años. Lo que se firmó tiene que
poder volver a verse igual, y una corrección no puede borrar lo anterior.

## Decisión

- **Borrador y definitivo van aparte.** El borrador se calcula al abrirlo; su preparación (`informe_anual_preparacion`,
  `informe_anual_linea`) admite cambios. Al darlo por definitivo se inserta una fila en `informe_anual` con todo lo que
  imprime el documento en `jsonb`: establecimiento, cifras, explicación, avisos y confirmación por lote.
- **Solo inserción.** El trigger `mmx_append_only` y los permisos de `mmx_app` impiden cambiar, borrar o vaciar esa tabla.
- **Corregir es otra versión**, con el número siguiente y su motivo. La anterior se conserva.
- **Se firma lo que se vio.** La pantalla envía la huella de lo que muestra y la API rechaza el cierre si ya no coincide.
- **Cada versión guarda la versión de los criterios de cálculo**, para saber con qué reglas se hizo.
- **Se borra a los 5 años** del fin del año del informe, con su preparación y sus líneas, mediante
  `mmx_purgar_informes_anuales`. La copia lleva el NIF, que puede ser un DNI. El informe de 2026 se puede borrar desde el 1
  de enero de 2032; nunca antes, aunque se pida.

## Alternativas descartadas

- **Guardar solo las cifras y recalcular el resto**: el documento dejaría de coincidir con el firmado.
- **Guardar un PDF**: exige una dependencia pesada en el servidor y no permite comparar con los registros actuales.

## Consecuencias

- La confirmación por lote queda guardada dos veces, en la preparación y en la copia. Son pocos cientos de filas al año.
- `mmx_append_only` se vuelve a crear entera: quien la cambie después debe conservar las reglas de todas las tablas.
