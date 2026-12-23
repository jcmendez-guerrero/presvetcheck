# Research: Tablas grandes más fáciles de leer

## R1. Medicamento fijo a la izquierda

**Decisión**: una sola celda fija por fila, `<th scope="row">`, con el nombre y sus botones. Ancho
`min(20rem, 45cqw)`, medido sobre el marco de la tabla (`@container`), y contenido con `flex-wrap`: si no caben, los
botones bajan de línea. `aria-label` con el nombre, para que el lector de pantalla no lea los botones en cada celda.

**Motivo**: una celda fija no necesita calcular dónde empieza la segunda. Con dos columnas fijas, tres botones ocupan
unos 116 px y a 375 px no queda sitio para el nombre dentro de la mitad del ancho.

**Nombre largo**: dos líneas (`line-clamp-2`) y `title` para el ratón. Se despliega entero cuando el foco entra en la
fila con el teclado; con el ratón o el dedo, el botón se movería al pulsarlo y el clic se perdería. El texto completo está siempre en el documento para el lector de pantalla.
En pantallas táctiles (`any-pointer: coarse`) no se recorta: no hay ratón ni foco de teclado con que leerlo.

**Foco nunca tapado** (WCAG 2.2, 2.4.11): el navegador desplaza lo justo para enseñar el control enfocado, y con
Mayús+Tab puede dejarlo debajo de la celda fija o de la cabecera. Lo evita el margen de desplazamiento de cada control:
`scroll-ml` con el ancho de la columna fija en los de la cabecera, y `scroll-mt-32` en los botones de las filas. No se
usa `scroll-padding` en el marco porque también contaría para los filtros de la cabecera, que ya están fijos arriba, y
la tabla podría saltar en vertical al recorrerlos. Además, Chrome no desplaza un control que ya se ve en parte: el marco
llama a `scrollIntoView` cuando el foco llega con el teclado (y también al pulsar un campo de texto, que el navegador
trata igual). La prueba comprueba la posición real, no solo la clase.

**Descartado**: dos columnas fijas; medir anchos con JavaScript.

## R2. Orden en pantalla sin tocar la tabla

**Decisión**: pintar una lista de índices originales, `[medicamento, …resto sin ocultas]`. `Tabla`, `Filtros` y `Orden`
siguen usando el índice oficial.

**Motivo**: la copia, el índice de búsqueda y «Filtrar la tabla por este medicamento» no cambian, y FR-011 y FR-013 se
cumplen por construcción.

**Descartado**: reordenar `tabla.columnas` y `tabla.filas`; obligaría a deshacerlo al copiar.

## R3. Filas alternas, resaltado y fondo de la celda fija

**Decisión**: constante de clases `FILA_TABLA` en `ui.tsx`: borde superior, `bg-superficie`, `even:bg-fondo` y
`bg-pedir-bg` con `hover` y `focus-within`. La celda fija usa `bg-inherit`. La fila resaltada lleva además una línea de
2 px arriba y abajo en `--color-marca`, como sombra interior de cada celda.

**Por qué la línea**: los fondos solos casi no se distinguen. En claro, fila alterna 1,07:1 y resaltada sobre alterna
1,08:1; en oscuro, 1,15:1 y 1,23:1 sobre la normal. La marca supera 3:1 sobre los tres fondos en ambos temas. Va en las
celdas porque la celda fija se pinta por encima de la fila y taparía un contorno puesto en ella.

**Motivo**: los tres colores son opacos en ambos temas, así que el texto que pasa por debajo no se transparenta. El
resaltado actual en oscuro (`bg-pedir-bg/20`) sí es translúcido y no sirve aquí. Con los colores forzados del
sistema (contraste alto) el navegador quita fondos y sombras: queda el borde y la fila activa lleva un contorno.

**Capas**: celda fija `z-10`, cabecera `z-20`; la esquina va dentro de la cabecera.

## R4. Columnas esenciales y numéricas

**Decisión**: dos conjuntos de nombres de columna en `packages/shared/src/columnas-registro.ts`, comunes a todos los
registros, con `columnaMedicamento`, `esNumerica` y `noEsenciales`. Las esenciales
de un registro son las suyas que estén en el conjunto. Las numéricas se alinean a la derecha.

| Conjunto | Columnas |
|---|---|
| Medicamento | NOMBRE DEL FÁRMACO, MEDICAMENTO |
| Esenciales | CÓDIGO NACIONAL, LOTE, CADUCIDAD, FECHA, FECHA VENTA, FECHA COMPRA, FECHA RECEPCIÓN, TIPO DE SALIDA, MOVIMIENTO, MOTIVO, Nº RECETA, Nº ALBARÁN, DOCUMENTO, REFERENCIA, ANULADA (S/N) y las de unidades |
| Unidades | UNIDADES, UNIDADES DISPENSADAS, ENTRADAS, SALIDAS, SALDO, ENTRADA (UDS.), SALIDA (UDS.) |
| Numéricas | las de unidades, PRECIO NETO COMPRA (sin IVA ni RE), IVA %, RE %, PRECIO COSTE |

Resultado, con el medicamento: con receta 8, sin receta 7, entradas 8, todas las salidas 9, entradas y salidas 10,
psicótropos 9, bajas 9. Todas cumplen SC-004 (≤ 12).

**Riesgo**: si alguien renombra una columna, deja de ser esencial sin que nada falle. Una prueba en `packages/reports`
genera cada tabla vacía y compara sus esenciales y numéricas con la lista esperada. Ese paquete ya depende de
`@mmx/shared`, así que no hay dependencias nuevas ni cambia `pnpm-lock.yaml`.

**Descartado**: decidir por el contenido si una columna es numérica (el código nacional lo parece); una lista por
registro (siete listas casi iguales); que la web dependa de
`@mmx/reports` para la prueba (arrastra base de datos, correo y Excel); que la API marque las columnas (cambia el contrato por algo solo visual).

## R5. Control «Columnas»

**Decisión**: `<details>` nativo encima de la tabla, con una casilla por columna, «Solo lo esencial» y «Mostrar todas».
Se abre empujando la tabla, con altura máxima y desplazamiento propio.

**Motivo**: teclado y lector de pantalla sin código. No tapa la tabla, así que se ve el efecto de cada casilla.

**Descartado**: menú flotante (foco, Escape y posición a mano); arrastrar.

**Dónde se guarda**: `Registros` tiene `Record<nombre del registro, columnas ocultas>`. No puede estar en
`TablaRegistro`, que se vuelve a montar en cada carga. Se guardan nombres ocultos, no visibles: si se añaden los datos
del propietario, sus columnas aparecen, que es lo que se acaba de pedir.

## R6. Filtros activos

**Decisión**: función pura que devuelve los filtros con texto real (los que son solo espacios no filtran). Cada uno es
un botón «LOTE: L2345» con una «×» y nombre accesible «Quitar el filtro LOTE: L2345». La cabecera filtrada lleva un
icono de embudo y un texto oculto «con filtro».

**Foco al quitar uno**: al buscador general, que siempre existe. Es fijo y previsible.

**Orden**: junto al recuento se lee «Orden: CADUCIDAD, ascendente». Así se sabe aunque la columna esté oculta y se
anuncia al cambiar.

## R7. Ir a una página

**Decisión**: «Primera», «Anterior», «Siguiente», «Última» y un campo «Ir a la página» con botón «Ir», en un formulario.
El campo es de texto con `inputMode="numeric"`, así no hay avisos nativos. Fuera de rango, no entero o vacío: mensaje propio con `role="alert"` y la página no cambia.

**Motivo**: los avisos nativos salen en el idioma del navegador, no en el de la app.

## R8. Retiradas

**Decisión**: ordenar en el navegador con `ordenar()` de `registros-tabla.ts`, pasando las retiradas como `Tabla` con
las celdas tal como se ven. La API no cambia.

**Anuncios**: un único `role="status"`, siempre montado, con el recuento y el orden. Hoy cada filtro nuevo sustituye la
lista por «Cargando…»; con `placeholderData: keepPreviousData`, como en Recepciones, la tabla y el texto se mantienen
mientras llega la respuesta y el cambio se anuncia. Como esas filas son las de antes, se atenúan y el texto añade
«Actualizando…».

**Límite**: `GET /api/retiradas` devuelve como mucho las 500 más recientes. Con 500 filas, ordenar de más antigua a más
reciente enseñaría la más antigua *de esas 500*. Si llegan 500 se dice: «Se muestran las 500 más recientes. Usa los
filtros para ver las anteriores.» El número está una sola vez, en `MAX_RETIRADAS_LISTA` de `packages/shared`.

**Descartado**: ordenar en el servidor (cambia la API para una lista que hoy es corta).

## R9. Pruebas existentes

`e2e/registros-tabla.spec.ts` cuenta con que las acciones son el primer `td` y el nombre el segundo. Al unirse en un
`th`, hay que adaptar su función `celda()`. Las comprobaciones no se rebajan. La prueba de rendimiento se amplía con
ocultar una columna.
