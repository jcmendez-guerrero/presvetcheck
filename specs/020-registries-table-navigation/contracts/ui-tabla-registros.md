# Contract: tabla de Registros y ficha

## Tabla

- **Título**: nombre del registro y «N de M filas», anunciado a lectores de pantalla (`role="status"`).
- **Buscador general**: «Buscar en toda la tabla».
- **Cabeceras**: botón para ordenar (ascendente y, al repetir, descendente) con `aria-sort`.
- **Filtros**: un campo por columna bajo la cabecera, con nombre accesible «Filtrar por {columna}».
- **«Quitar filtros»**: visible si hay alguno. Conserva el orden.
- **Sin resultados**: «No hay filas con estos filtros.» y «Quitar filtros»; los campos siguen visibles.
- **Páginas**: 100 filas, con «Anterior» y «Siguiente» si hace falta.
- **Acciones de fila**: primera columna, fija al desplazar en horizontal. «Copiar fila» siempre y «Ver medicamento» si
  hay código nacional. El nombre accesible incluye el medicamento.

## Diálogo «Copiar fila»

| Opción | Resultado |
|---|---|
| Para hoja de cálculo | Valores separados por tabulador |
| Para hoja de cálculo con cabecera | Dos líneas: columnas y valores |
| Como texto | «Columna: valor», una línea por columna; vacío → «—» |

- Entre comillas si la celda tiene tabulador, salto de línea o comillas. Protección frente a fórmulas según
  [research.md](../research.md) R5.
- Aviso: «Al pegar, la hoja de cálculo puede quitar ceros a la izquierda. Si pasa, pon la columna en formato de texto.»
- Éxito: cierra, devuelve el foco al botón de la fila y anuncia «Fila copiada» unos segundos.
- Fallo: sigue abierto, con el texto seleccionado y «Pulsa Ctrl+C (o Cmd+C en Mac) para copiarlo».

## Panel «Ver medicamento»

- Panel lateral con `role="dialog"`, `useFocusTrap` y cierre con Escape. La tabla queda debajo sin cambios.
- Título: nombre y «Movimientos del {desde} al {hasta}», con el periodo con el que se cargó la tabla.
- Datos: código nacional, número de registro, principio activo, forma farmacéutica, laboratorio titular, «Con receta» o
  «Sin receta», psicótropo, estupefaciente y fecha de los datos.
- Aviso fijo: «Son los movimientos registrados en este periodo, no el stock actual.»
- Por lote: caducidad, totales y movimientos. «Altas justificadas» solo si las hay. Lo anulado y lo importado, con texto.
- Fuera de catálogo: «Este medicamento no figura en el catálogo actual. Se muestran los datos de los movimientos.»
- Error: mensaje con «Reintentar»; la tabla sigue usable.
- «Filtrar la tabla por este medicamento»: cierra, quita los demás filtros y filtra «CÓDIGO NACIONAL».
- «Copiar ficha»: datos y totales por lote como texto, con el mismo aviso y la misma alternativa manual.
