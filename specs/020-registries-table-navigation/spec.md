# Feature Specification: Tabla de registros navegable (filtros, copiar una fila y ficha del medicamento)

**Feature Branch**: `020-registries-table-navigation`

**Created**: 2026-12-18

**Status**: Draft

**Input**: User description: "The registries table is not easy to navigate we need to find a way to make it possible to filter, good ways to copy a single line, a way to access to an organized information of a medicine"

## Context

En **Registros y reportes** el personal elige un periodo y pulsa «Ver salidas», «Ver entradas», «Registro de
psicótropos», «Registro de bajas», «Todas las salidas» o «Ver entradas y salidas». La app enseña entonces una tabla
con todas las filas del periodo. Esa tabla:

- no se puede filtrar ni ordenar: para encontrar un lote, una receta o un medicamento hay que recorrerla a ojo o
  usar la búsqueda del navegador;
- no permite copiar una fila de forma limpia: al seleccionar con el ratón se arrastran celdas de más o de menos y,
  al pegar en una hoja de cálculo o en un correo, las columnas se descolocan;
- enseña cada movimiento suelto, sin forma de ver de un vistazo todo lo que se sabe de un medicamento concreto
  (sus datos y lo que ha entrado, salido o se ha dado de baja de cada lote).

Esta funcionalidad hace navegable esa tabla. No cambia qué filas salen en cada registro, ni las exportaciones XLSX
y CSV, ni la importación de datos anteriores.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Filtrar y ordenar la tabla de registros (Priority: P1)

Una persona de la farmacia abre un registro del mes (p. ej. las salidas con receta) y necesita encontrar las filas
de un lote, de una receta, de un veterinario o de un medicamento. Escribe en un buscador general o en el filtro de
una columna y la tabla se reduce a las filas que coinciden. También puede ordenar por cualquier columna.

**Why this priority**: es el problema principal que describe el usuario: hoy la tabla no se puede navegar. Por sí
sola ya permite responder a una inspección o a una consulta de un veterinario sin recorrer cientos de filas.

**Independent Test**: con un registro de más de 500 filas, escribir parte de un número de lote y comprobar que solo
quedan las filas de ese lote; ordenar por fecha y comprobar el orden; quitar los filtros y comprobar que vuelven
todas.

**Acceptance Scenarios**:

1. **Given** la tabla de salidas del mes con 600 filas, **When** se escribe «L2345» en el buscador general,
   **Then** la tabla muestra solo las filas que contienen «L2345» en alguna columna y el título indica
   «N de 600 filas».
2. **Given** la tabla visible, **When** se escribe «amoxi» en el filtro de la columna «Nombre del fármaco»,
   **Then** solo quedan las filas cuyo nombre contiene ese texto, sin distinguir mayúsculas, minúsculas ni tildes.
3. **Given** filtros en varias columnas a la vez, **When** se aplican, **Then** solo quedan las filas que cumplen
   todos ellos.
4. **Given** la tabla visible, **When** se pulsa la cabecera «Caducidad», **Then** las filas se ordenan por esa
   columna de la más antigua a la más reciente; al pulsar otra vez, al revés. Las fechas se ordenan como fechas y
   las unidades como números, no como texto.
5. **Given** filtros que no coinciden con ninguna fila, **When** se aplican, **Then** la tabla dice que no hay
   filas con esos filtros y ofrece «Quitar filtros».
6. **Given** filtros aplicados, **When** se pulsa «Quitar filtros», **Then** vuelven a verse todas las filas del
   registro.
7. **Given** una tabla filtrada, **When** se pulsa otro botón para ver un registro distinto, **Then** la nueva tabla
   se abre sin filtros (sus columnas pueden ser otras).

---

### User Story 2 - Copiar una fila de forma limpia (Priority: P1)

La persona necesita pasar una fila concreta a otro sitio: pegarla en una hoja de cálculo, en un correo al
veterinario o en una nota para la inspección. Cada fila tiene una acción «Copiar fila». Puede copiarla para pegar
en una hoja de cálculo (cada valor en su celda) o como texto legible («Columna: valor», una línea por columna).

**Why this priority**: es la segunda necesidad explícita del usuario y hoy obliga a seleccionar con el ratón, con
resultados poco fiables.

**Independent Test**: copiar una fila en formato hoja de cálculo, pegarla en una hoja vacía y comprobar que cada
valor queda en su columna; copiarla como texto, pegarla en un correo y comprobar que cada línea lleva el nombre de
la columna y su valor.

**Acceptance Scenarios**:

1. **Given** una fila de la tabla, **When** se elige «Copiar para hoja de cálculo», **Then** se copia la fila con
   sus valores separados de forma que, al pegarla en una hoja de cálculo, cada valor ocupa su propia celda y en el
   mismo orden que las columnas de la tabla.
2. **Given** una fila de la tabla, **When** se elige «Copiar como texto», **Then** se copia un texto con una línea
   por columna con el formato «Nombre de la columna: valor»; las celdas vacías aparecen como «—».
3. **Given** que se ha copiado una fila, **When** termina la copia, **Then** la app confirma «Fila copiada» de forma
   visible y anunciada a lectores de pantalla, durante unos segundos.
4. **Given** un navegador que no permite copiar automáticamente, **When** se pide copiar una fila, **Then** la app
   muestra el texto ya seleccionado para que la persona lo copie a mano y explica cómo hacerlo.
5. **Given** que se quiere copiar la cabecera junto con la fila, **When** se elige «Copiar para hoja de cálculo con
   cabecera», **Then** se copian dos líneas: los nombres de las columnas y los valores de la fila.
6. **Given** un valor que contiene un salto de línea o un tabulador (p. ej. una dirección), **When** se copia la fila
   para hoja de cálculo, **Then** ese valor sigue quedando en una sola celda al pegarlo.
7. **Given** una tabla filtrada u ordenada, **When** se copia una fila, **Then** se copia exactamente esa fila, con
   todas sus columnas, aunque alguna esté fuera de la vista por el desplazamiento horizontal.

---

### User Story 3 - Ver la ficha organizada de un medicamento desde la tabla (Priority: P2)

Desde cualquier fila que tenga un medicamento identificado, la persona abre «Ver medicamento» y ve, en un panel
ordenado, los datos del medicamento y lo que ha pasado con él en el periodo elegido: entradas, salidas y bajas
agrupadas por lote, con totales por lote y del periodo. Desde el panel puede volver a la tabla sin perder sus
filtros, o filtrar la tabla por ese medicamento.

**Why this priority**: es la tercera necesidad del usuario y aporta mucho valor (responder a «¿qué ha pasado con
este medicamento este mes?»), pero depende de que la tabla ya sea navegable (historias 1 y 2).

**Independent Test**: con un medicamento que tiene dos lotes con entradas, salidas y una baja en el periodo, abrir
«Ver medicamento» desde una de sus filas y comprobar los datos, los lotes, los movimientos y los totales.

**Acceptance Scenarios**:

1. **Given** una fila de salidas de un medicamento con código nacional conocido, **When** se pulsa «Ver
   medicamento», **Then** se abre un panel con sus datos de identificación: nombre, código nacional, número de
   registro, principio activo, forma farmacéutica, laboratorio titular, condiciones de prescripción y si es
   psicótropo o estupefaciente, tal como figuran en el catálogo oficial que ya usa la app.
2. **Given** el panel abierto, **When** se mira la sección de movimientos, **Then** aparecen las entradas, salidas y
   bajas de ese medicamento en el periodo elegido, agrupadas por lote, cada lote con su caducidad y sus totales de
   unidades entradas, salidas y dadas de baja, y una línea de totales del periodo.
3. **Given** el panel abierto, **When** se mira cada movimiento, **Then** se ve su fecha, tipo (entrada, salida con
   receta, sin receta presencial, sin receta online, baja), unidades y su referencia (nº de albarán, nº de receta o
   motivo de la baja), y se indica si viene de una importación de datos anteriores.
4. **Given** el panel abierto, **When** se pulsa «Filtrar la tabla por este medicamento», **Then** el panel se
   cierra y la tabla queda filtrada por su código nacional.
5. **Given** el panel abierto sobre una tabla filtrada, **When** se cierra el panel, **Then** la tabla conserva sus
   filtros, su orden y la posición en la que estaba.
6. **Given** una fila sin código nacional (p. ej. una fila importada sin él), **When** se muestra la tabla,
   **Then** esa fila no ofrece «Ver medicamento».
7. **Given** un medicamento que ya no figura en el catálogo oficial, **When** se abre su panel, **Then** se muestran
   los datos guardados en los propios movimientos y un aviso claro de que no está en el catálogo actual.
8. **Given** el panel de un medicamento, **When** se pulsa «Copiar ficha», **Then** se copia un resumen en texto de
   sus datos y de los totales por lote, con el mismo aviso de copia que en la historia 2.

---

### Edge Cases

- Tablas grandes (miles de filas en un registro de un año): filtrar, ordenar y copiar deben seguir respondiendo sin
  esperas apreciables.
- Columnas con nombres distintos según el registro (salidas A/B/C, entradas, psicótropos, bajas, todas las salidas,
  entradas y salidas): los filtros, el orden y la copia funcionan con las columnas que traiga cada tabla.
- «Ver entradas y salidas» combina entradas y salidas: el filtro y el orden se aplican a la tabla que se ve.
- Celdas vacías: se filtran como vacías y se copian como celda vacía (hoja de cálculo) o «—» (texto).
- Fechas en formato dd/mm/aaaa y números con coma decimal: el orden los trata como fechas y números; el buscador
  encuentra el texto tal como se ve.
- Búsqueda con tildes, mayúsculas o espacios de más: «amoxicilina», «AMOXICILINA» y «Amoxicilína» encuentran lo
  mismo.
- Datos del propietario: solo aparecen en la tabla, en los filtros, en la copia y en el panel si se marcó «Incluir
  datos del propietario», y el DNI sigue enmascarado como hoy.
- Filas de importaciones anuladas: no aparecen, igual que hoy.
- Salidas y bajas anuladas: se ven en la ficha marcadas como anuladas y no cuentan en los totales.
- Un medicamento con movimientos fuera del periodo elegido: el panel solo enseña los del periodo y lo dice en su
  título («del 01/12/2026 al 18/12/2026»).
- Error al cargar los datos del medicamento: el panel muestra un mensaje claro y la tabla sigue usable.
- Uso solo con teclado o con lector de pantalla: filtros, orden, «Copiar fila» y «Ver medicamento» se pueden usar
  sin ratón y anuncian su resultado.
- Pantallas estrechas (tableta): las acciones de cada fila siguen accesibles sin tener que desplazar la tabla hasta
  el final.

## Requirements *(mandatory)*

### Functional Requirements

**Filtrar y ordenar**

- **FR-001**: La tabla de cualquier registro de la página Registros MUST ofrecer un buscador general que reduzca las
  filas a las que contienen el texto en alguna de sus columnas visibles.
- **FR-002**: Cada columna MUST poder filtrarse por texto contenido; los filtros de varias columnas y el buscador
  general MUST combinarse (todas las condiciones a la vez).
- **FR-003**: Las búsquedas MUST ignorar mayúsculas, minúsculas, tildes y espacios de más.
- **FR-004**: Cada columna MUST poder ordenarse en ambos sentidos; las columnas de fechas MUST ordenarse como fechas
  y las de cantidades como números.
- **FR-005**: La tabla MUST indicar cuántas filas se ven del total («N de M filas») y MUST ofrecer «Quitar filtros»
  cuando haya alguno aplicado.
- **FR-006**: Cuando ningún resultado cumpla los filtros, la tabla MUST decirlo en texto claro.
- **FR-007**: Al abrir otro registro, los filtros y el orden MUST reiniciarse.
- **FR-008**: Filtrar y ordenar MUST NOT cambiar el contenido de las exportaciones XLSX y CSV, que siguen saliendo
  completas para el periodo elegido.

**Copiar una fila**

- **FR-009**: Cada fila MUST ofrecer «Copiar fila» con al menos dos formatos: para hoja de cálculo (cada valor en su
  celda al pegar) y como texto legible («Columna: valor», una línea por columna).
- **FR-010**: El formato para hoja de cálculo MUST ofrecer también la opción de incluir la línea de cabecera.
- **FR-011**: La copia MUST incluir todas las columnas de la fila en el orden de la tabla, aunque no estén en la
  parte visible de la pantalla, y MUST conservar cada valor en una sola celda aunque contenga saltos de línea o
  tabuladores.
- **FR-012**: La app MUST confirmar la copia de forma visible y anunciada a lectores de pantalla, y si el navegador
  no permite copiar, MUST mostrar el texto seleccionado con instrucciones para copiarlo a mano.
- **FR-013**: La copia MUST contener solo lo que muestra la tabla: los datos del propietario solo si están incluidos
  en ella y el DNI enmascarado como en pantalla.

**Ficha del medicamento**

- **FR-014**: Cada fila con código nacional MUST ofrecer «Ver medicamento», que abre un panel sin salir de la página
  ni perder los filtros, el orden y la posición de la tabla.
- **FR-015**: El panel MUST mostrar los datos de identificación del medicamento (nombre, código nacional, número de
  registro, principio activo, forma farmacéutica, laboratorio titular, condiciones de prescripción y si es
  psicótropo o estupefaciente) tomados del catálogo oficial que ya mantiene la app, con la fecha de esos datos.
- **FR-016**: El panel MUST mostrar todos los movimientos registrados de ese medicamento (entradas, salidas de
  cualquier plantilla y bajas) en el periodo elegido, agrupados por lote, con la caducidad de cada lote, los totales
  por lote y del periodo, y para cada movimiento su fecha, tipo, unidades, referencia y si es importado.
- **FR-017**: El panel MUST dejar claro que los totales son movimientos registrados en el periodo y no el stock
  actual de la tienda.
- **FR-018**: El panel MUST ofrecer «Filtrar la tabla por este medicamento» y «Copiar ficha» (resumen en texto de
  sus datos y totales por lote).
- **FR-019**: Si el medicamento no está en el catálogo actual, el panel MUST mostrar los datos guardados en los
  movimientos y un aviso de que no figura en el catálogo.
- **FR-020**: El panel MUST NOT mostrar datos del propietario salvo que se haya marcado «Incluir datos del
  propietario», y entonces con el DNI enmascarado.

**Comunes**

- **FR-021**: Estas funciones MUST estar disponibles para los mismos perfiles que hoy pueden ver los registros, y
  ninguno más.
- **FR-022**: Todos los textos nuevos MUST estar en castellano claro para personal no técnico (p. ej. «Código
  nacional», no «CN»).
- **FR-023**: Filtros, orden, copia y panel MUST poder usarse solo con teclado y con lector de pantalla.
- **FR-024**: Esta funcionalidad MUST NOT registrar datos personales en trazas, errores ni telemetría.

### Key Entities *(include if feature involves data)*

- **Tabla de registro**: lo que ya devuelve cada registro: nombre, columnas y filas del periodo elegido. Esta
  funcionalidad no cambia su contenido; solo cómo se filtra, ordena y copia en pantalla.
- **Fila de registro**: un movimiento (entrada, salida o baja) con sus valores por columna; puede llevar un código
  nacional que la enlaza con un medicamento.
- **Ficha del medicamento**: vista de solo lectura que reúne los datos de identificación del medicamento (del
  catálogo oficial) y sus movimientos del periodo agrupados por lote.
- **Lote del periodo**: número de lote y caducidad de un medicamento, con las unidades entradas, salidas y dadas de
  baja en el periodo y los movimientos que las forman.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: En un registro de 2.000 filas, una persona encuentra todas las filas de un lote concreto en menos de
  15 segundos desde que la tabla está en pantalla.
- **SC-002**: Al filtrar u ordenar un registro de 5.000 filas, la tabla se actualiza en menos de 1 segundo.
- **SC-003**: El 100 % de las filas copiadas «para hoja de cálculo» se pegan en una hoja de cálculo con cada valor
  en su columna, incluidas las que tienen saltos de línea o tabuladores en algún valor.
- **SC-004**: Copiar una fila cuesta como mucho 2 acciones (abrir «Copiar fila» y elegir el formato).
- **SC-005**: Desde cualquier fila con código nacional se llega a la ficha del medicamento con 1 acción, y los
  totales por lote de la ficha coinciden al 100 % con la suma de las filas no anuladas de ese lote en los registros de
  entradas, salidas y bajas del mismo periodo (en envases completos; las fracciones se indican aparte).
- **SC-006**: En una prueba con el personal de la farmacia, al menos 4 de cada 5 personas responden sin ayuda a
  «¿cuántas unidades del lote X se han dispensado este mes?» en menos de 1 minuto.

## Assumptions

- La tabla afectada es la que se abre en Registros con «Ver salidas», «Ver entradas», «Registro de psicótropos»,
  «Registro de bajas», «Todas las salidas» y «Ver entradas y salidas». La tabla de recepciones ya tiene sus propios
  filtros (spec 014) y no entra aquí.
- El periodo (Desde/Hasta), la plantilla y las casillas siguen eligiéndose como hoy; los filtros nuevos actúan
  sobre las filas ya cargadas de ese periodo.
- Los filtros no se guardan al salir de la página ni se comparten por enlace; se puede ampliar más adelante si hace
  falta.
- «Información organizada de un medicamento» se interpreta como sus datos de catálogo más sus movimientos del
  periodo agrupados por lote. El stock actual sigue viniendo del sistema de la tienda y no se muestra aquí.
- Los datos de identificación salen del catálogo oficial que la app ya sincroniza; esta funcionalidad no consulta
  servicios externos en el momento de abrir la ficha.
- Copiar es una acción local del navegador sobre datos que la persona ya ve en pantalla; no se añade una auditoría
  nueva para la copia. La exportación con DNI completo sigue sus reglas actuales y no cambia.
- Las acciones por fila (copiar, ver medicamento) se agrupan en un control compacto por fila para no ensanchar una
  tabla que ya tiene muchas columnas.
