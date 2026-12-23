# Contract: tablas de Registros, Recepciones y Retiradas

Completa el de la [spec 020](../../020-registries-table-navigation/contracts/ui-tabla-registros.md). Lo que no se cita
aquí no cambia.

## Registros: encima de la tabla

| Elemento | Cuándo | Texto |
|---|---|---|
| Recuento (`role="status"`) | Siempre | «N de M filas»; además «1 columna oculta» o «N columnas ocultas», y «Orden: {columna}, ascendente» o «descendente» |
| Filtros activos | Si hay alguno | Lista «Filtros activos»; cada botón «{columna}: {texto}» o «Búsqueda: {texto}», con nombre accesible «Quitar el filtro {columna}: {texto}». Texto largo recortado |
| «Quitar filtros» | Si hay alguno | Quita todos; conserva orden y columnas |
| Aviso de búsqueda | Búsqueda general y columnas ocultas | «La búsqueda incluye las columnas ocultas.» |
| «Columnas» | Siempre | Desplegable con una casilla por columna, «Solo lo esencial» y «Mostrar todas» |

- Al quitar un filtro, el foco va al recuento, no a un campo de texto: en una tableta abriría el teclado en pantalla.
- Un filtro con solo espacios no filtra: no aparece en la lista ni enseña «Quitar filtros».
- La casilla del medicamento está marcada y desactivada.

## Registros: tabla

- **Primera columna**: medicamento y acciones, fija, cabecera de fila. «—» si no hay nombre. Nombre en dos líneas como
  mucho, entero con el foco del teclado y en pantallas táctiles. Como mucho 45 % del ancho.
- **Cabecera**: fija arriba, también sobre la columna fija. Con filtro lleva un embudo y el texto oculto «con filtro».
- **Números**: a la derecha, con su cabecera. Códigos y lotes, a la izquierda.
- **Filas**: separadas por una línea y con fondo alterno. Con el ratón o con el foco dentro, la fila entera, incluida la
  celda fija, cambia de fondo y lleva una línea de color de marca arriba y abajo.
- **Foco**: al recorrer filtros y botones con Tab o Mayús+Tab, el control enfocado no queda debajo de la cabecera ni de la
  columna fija.

## Registros: páginas (solo si hay más de una)

«Primera», «Anterior», «Página N de M» (`role="status"`), «Siguiente», «Última» y «Ir a la página» con «Ir».

- Los botones que no llevan a ninguna parte están desactivados. Si el que se acaba de pulsar se desactiva, el foco va a
  «Página N de M».
- Al cambiar de página se vuelve a la primera fila de la página.
- Error (`role="alert"`): «Escribe un número entre 1 y {M}.» No cambia de página.

## Registros: diálogo «Copiar fila»

Con columnas ocultas, el aviso empieza por: «Se copian todas las columnas, también las ocultas.»

## Recepciones

Solo el estilo de fila común. La fila sigue abriendo la recepción al pulsarla.

## Retiradas

- **Orden**: todas las cabeceras son botones con `aria-sort`; ascendente y, al repetir, descendente.
- **Recuento** (`role="status"`): «1 retirada» o «N retiradas», y «Orden: {columna}, ascendente» o «descendente» si se ha
  elegido uno. Sigue en la página mientras se carga otro filtro y cuando no hay resultados («0 retiradas»). Mientras
  carga añade «Actualizando…», oculto al lector de pantalla para no repetirlo con cada tecla, y la tabla se atenúa.
- **«Quitar filtros»**: si hay alguno, también cuando no hay resultados. Conserva el orden y lleva el foco al recuento.
- **Sin retiradas**: «No hay retiradas con estos filtros.» o, si no hay filtros, «Todavía no hay retiradas.»
- **Con 500 filas**: «Se muestran las 500 más recientes. Usa los filtros para ver las anteriores.»
