# Feature Specification: Tablas grandes más fáciles de leer (columna fija, columnas a la vista y filtros visibles)

**Feature Branch**: `025-large-table-ux`

**Created**: 2026-12-22

**Status**: Draft

**Input**: User description: "the new tables look great but still there are some UX UI design perspectives can be implement, here there are multiple recommendations on handling big tables https://medium.com/@nika.romanenko11/designing-big-data-tables-insights-from-a-ux-ui-perspective-c1600f230f34 or https://www.nngroup.com/articles/data-tables/ it is not needed to apply all the recommendations, just the ones that apply to this project"

## Context

Las tablas nuevas (Registros, spec 020; Recepciones, spec 014; Retiradas, spec 018) ya permiten encontrar datos. La
de Registros es la más ancha: hasta 36 columnas con los datos del propietario. Al usarla quedan estos problemas:

- al desplazarla hacia la derecha, el nombre del medicamento desaparece y ya no se sabe de qué fila es cada valor;
- todas las filas se ven iguales, así que es fácil saltar de una a otra al leer;
- no se pueden quitar de la vista las columnas que no hacen falta para la consulta del momento;
- un filtro puesto en una columna que ha quedado fuera de la pantalla no se ve, aunque sigue ocultando filas;
- en un registro de miles de filas solo se puede pasar de página de una en una;
- Retiradas no se comporta como las otras dos: no tiene orden, recuento ni «Quitar filtros».

### Recomendaciones revisadas

Fuentes: «Data Tables: Four Major User Tasks» (Nielsen Norman Group) y «Designing big data tables: Insights from a
UX/UI Perspective» (Nika Romanenko, Medium).

| Recomendación | Decisión | Motivo |
|---------------|----------|--------|
| Cabecera y columna de identificación fijas | **Se aplica** (historia 1) | La cabecera ya es fija en Registros; falta el nombre del medicamento |
| Primera columna legible por una persona | **Se aplica** (historia 1) | En varios registros el medicamento no es la primera columna |
| Bordes, filas alternas y resaltado de la fila | **Se aplica** (historia 1) | Ayuda a no perder la fila |
| Indicar con claridad que hay filtros activos | **Se aplica** (historia 2) | Hoy solo se ve el recuento |
| Ocultar columnas, sin arrastrar y con aviso | **Se aplica** (historia 3) | Registros muy anchos |
| Ordenar por una columna | **Se aplica en Retiradas** (historia 4) | Registros y Recepciones ya lo tienen |
| Ir a una página concreta | **Se aplica** (historia 5) | Con 5.000 filas hay 50 páginas y solo «Anterior» y «Siguiente» |
| Números a la derecha y textos a la izquierda | **Se aplica** (historia 1) | Facilita comparar cantidades e importes |
| Elegir cuántas filas por página | No se aplica | Los filtros reducen la lista; 100 filas por página es suficiente |
| Ordenar por varias columnas a la vez | No se aplica | Se filtra por medicamento o lote y se ordena por fecha; evita un control más complejo |
| Cambiar el ancho de las columnas | No se aplica | Exige arrastrar; ocultar columnas resuelve la misma necesidad |
| Mostrar las acciones solo al pasar el ratón | No se aplica | No se descubren y no funcionan en tabletas ni con teclado |
| Ventana de detalle o filas desplegables en el móvil | No se aplica | «Solo lo esencial», la columna fija y la ficha del medicamento cubren esa consulta |
| Usar una librería de tablas | No se aplica | Las tablas actuales ya cubren lo necesario |
| Cambiar el orden de las columnas | No se aplica | El orden es el oficial del registro; ocultar columnas ya acerca las que se comparan |
| Ocultar filas sueltas a mano | No se aplica | En un registro oficial podría hacer creer que faltan movimientos |
| Editar en la tabla | No se aplica | Los movimientos no se modifican: se corrigen con contramovimientos |
| Selección múltiple y acciones en bloque | No se aplica | No hay acciones en bloque sobre registros; el periodo completo ya se exporta |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Saber siempre de qué medicamento es cada valor (Priority: P1)

Una persona consulta un registro ancho y se desplaza a la derecha para ver el veterinario, el albarán o el empleado.
El nombre del medicamento sigue a la vista a la izquierda, la cabecera sigue arriba y la fila que está mirando se
distingue de las demás.

**Why this priority**: leer un valor en la fila equivocada es el error más grave que permite la tabla actual, sobre
todo al responder a una inspección.

**Independent Test**: abrir «Todas las salidas» con más de 100 filas, desplazarse hasta la última columna y hacia
abajo, y comprobar que se siguen viendo el nombre del medicamento y la cabecera de cada valor.

**Acceptance Scenarios**:

1. **Given** cualquier registro más ancho que la pantalla, **When** se desplaza hasta la última columna, **Then** el
   nombre del medicamento de cada fila y sus acciones siguen visibles a la izquierda.
2. **Given** un registro en el que el medicamento no es la primera columna (p. ej. «Todas las salidas»), **When** se
   abre, **Then** en pantalla aparece el primero, junto a las acciones, y el resto conserva su orden.
3. **Given** la tabla desplazada en ambos sentidos, **When** se mira cualquier celda, **Then** se ven a la vez la
   cabecera de su columna y el medicamento de su fila, sin que se superpongan los textos.
4. **Given** la tabla visible, **When** se pasa el ratón por una fila o se llega a una de sus acciones con el
   teclado, **Then** toda la fila queda resaltada, incluida la parte fija.
5. **Given** una columna de cantidades o importes, **When** se mira, **Then** los números están alineados a la
   derecha para poder compararlos.
6. **Given** la tabla con el medicamento en primer lugar, **When** se copia una fila o se exporta el registro,
   **Then** las columnas salen en el orden oficial de siempre.

---

### User Story 2 - Ver y quitar los filtros que están actuando (Priority: P1)

La persona ha filtrado por lote y por veterinario y se ha desplazado por la tabla. Encima de ella ve la lista de
filtros activos («Lote: L2345», «Veterinario: garcía») y puede quitar cada uno sin buscar su columna.

**Why this priority**: un filtro olvidado hace creer que faltan movimientos en el registro.

**Independent Test**: filtrar por dos columnas alejadas, desplazar la tabla hasta que no se vean, y comprobar que
ambos filtros aparecen encima y se quitan por separado.

**Acceptance Scenarios**:

1. **Given** un filtro de columna o una búsqueda general, **When** se aplica, **Then** aparece encima de la tabla con
   el nombre de la columna (o «Búsqueda») y el texto escrito.
2. **Given** dos filtros activos, **When** se quita uno desde la lista, **Then** solo se quita ese, y se actualizan
   las filas y el recuento.
3. **Given** una columna con filtro, **When** se mira su cabecera, **Then** se distingue de las demás por algo más
   que el color.
4. **Given** un filtro quitado con el teclado, **When** desaparece de la lista, **Then** el foco pasa a un elemento
   cercano y se anuncia el nuevo recuento.
5. **Given** ningún filtro, **When** se mira la tabla, **Then** no hay lista de filtros ni espacio reservado para ella.

---

### User Story 3 - Dejar a la vista solo las columnas que hacen falta (Priority: P2)

La persona abre «Columnas», desmarca las que no necesita o elige «Solo lo esencial», y compara los valores sin
desplazarse. La tabla avisa siempre de que hay columnas ocultas y permite volver a mostrarlas todas.

**Why this priority**: reduce mucho el desplazamiento, pero la tabla ya se lee bien con la historia 1.

**Independent Test**: en «Todas las salidas», elegir «Solo lo esencial», comprobar las columnas y el aviso, copiar
una fila y comprobar que lleva todas las columnas, y pulsar «Mostrar todas».

**Acceptance Scenarios**:

1. **Given** un registro recién abierto por primera vez, **When** se muestra, **Then** se ven todas sus columnas.
2. **Given** el control «Columnas» abierto, **When** se desmarca una columna, **Then** desaparece de la tabla y se
   lee «1 columna oculta» junto al recuento de filas.
3. **Given** el control «Columnas», **When** se elige «Solo lo esencial», **Then** quedan el medicamento, código
   nacional, lote, caducidad, fecha y tipo del movimiento, unidades (y saldo), documento de referencia y si está
   anulado, en la medida en que ese registro tenga esas columnas.
4. **Given** columnas ocultas, **When** se pulsa «Mostrar todas», **Then** vuelven todas en su orden.
5. **Given** columnas ocultas, **When** se copia una fila o se exporta el registro, **Then** salen todas las
   columnas, y el diálogo de copia lo indica.
6. **Given** una columna con filtro u orden, **When** se oculta, **Then** el filtro o el orden siguen actuando y se
   siguen indicando encima de la tabla.
7. **Given** columnas ocultas en un registro, **When** se vuelve a cargar ese registro con otro periodo sin salir de
   la página, **Then** se mantiene la elección de columnas.
8. **Given** el control «Columnas», **When** se busca la columna del medicamento, **Then** aparece marcada y no se
   puede ocultar.

---

### User Story 4 - Las tres tablas funcionan igual (Priority: P3)

Quien ya sabe usar Registros encuentra lo mismo en Recepciones y Retiradas: filas fáciles de seguir, recuento, orden
en las cabeceras y «Quitar filtros».

**Why this priority**: son tablas más estrechas y con menos filas; la mejora es de coherencia.

**Independent Test**: filtrar, ordenar y quitar filtros en Retiradas; comprobar el resaltado de filas en ambas.

**Acceptance Scenarios**:

1. **Given** la lista de Retiradas, **When** se pulsa una cabecera, **Then** se ordena por esa columna y al pulsar
   otra vez se invierte; las fechas se ordenan como fechas y las líneas como números.
2. **Given** filtros en Retiradas, **When** se aplican, **Then** se ve cuántas retiradas hay y un botón «Quitar
   filtros» que los borra todos.
3. **Given** Recepciones o Retiradas, **When** se pasa por una fila con el ratón o el teclado, **Then** la fila se
   resalta igual que en Registros.

---

### User Story 5 - Llegar rápido a cualquier página de un registro largo (Priority: P3)

La persona consulta un registro de un año, ordenado por fecha, y quiere ir a los movimientos del final o a una página
intermedia sin pulsar «Siguiente» decenas de veces.

**Why this priority**: filtrar suele ser más rápido que pasar páginas; solo ayuda en registros muy largos.

**Independent Test**: con un registro de 5.000 filas, ir a la última página, a la 25 y a la primera.

**Acceptance Scenarios**:

1. **Given** un registro de varias páginas, **When** se elige la primera o la última, **Then** se abre directamente.
2. **Given** un registro de 50 páginas, **When** se escribe 25 y se confirma, **Then** se abre la página 25 desde su
   primera fila y se anuncia «Página 25 de 50».
3. **Given** un número de página que no existe, **When** se confirma, **Then** se indica el rango válido y la tabla no
   cambia de página.
4. **Given** un registro de una sola página, **When** se muestra, **Then** no aparecen los controles de página.

### Edge Cases

- Nombre de medicamento muy largo: ocupa como mucho dos líneas en la columna fija y el nombre completo se puede
  consultar también con teclado y lector de pantalla. En pantallas táctiles se muestra siempre entero, porque ahí no
  hay ratón ni teclado para consultarlo.
- Pantalla estrecha (tableta o móvil): la parte fija no ocupa más de la mitad del ancho de la tabla.
- Fila sin nombre de medicamento (importaciones antiguas): la columna fija muestra «—».
- La búsqueda general encuentra un texto que está en una columna oculta: la fila aparece y se indica que la búsqueda
  incluye las columnas ocultas.
- Se ocultan todas las columnas posibles: queda la del medicamento.
- Registro con pocas columnas que cabe entero en pantalla: no se ve ningún efecto de la columna fija.
- Recorrer con Tab o Mayús+Tab los filtros y los botones con la tabla desplazada: el control con el foco queda entero a
  la vista, fuera de la parte fija.
- Texto de filtro muy largo: se recorta en la lista de filtros activos, sin ensanchar la página.
- Registro sin filas o filtros sin resultados: se mantienen los mensajes actuales y los controles siguen accesibles.
- Tema oscuro, contraste alto o ampliación al 200 %: el resaltado, las filas alternas y la columna fija se
  distinguen y no tapan contenido.

## Requirements *(mandatory)*

### Functional Requirements

**Lectura de la tabla (Registros)**

- **FR-001**: La columna del medicamento MUST mostrarse la primera, junto a las acciones de la fila, y permanecer
  visible al desplazarse en horizontal, en todos los registros.
- **FR-002**: La cabecera MUST permanecer visible al desplazarse en vertical, también sobre la columna fija.
- **FR-003**: Las filas contiguas MUST separarse con una línea y un fondo alterno. La fila bajo el ratón o con el foco
  MUST resaltarse entera con un cambio de fondo y una línea cuyo contraste con el fondo sea de al menos 3:1, en claro y
  en oscuro.
- **FR-004**: Las cantidades e importes MUST alinearse a la derecha, con su cabecera; los códigos (código nacional,
  lote, nº de receta) MUST NOT tratarse como cantidades.
- **FR-005**: En pantallas estrechas la parte fija MUST NOT superar la mitad del ancho visible de la tabla.

**Filtros activos (Registros)**

- **FR-006**: La tabla MUST listar encima cada filtro activo, incluida la búsqueda general, con su columna y su
  texto, y MUST permitir quitarlos uno a uno; «Quitar filtros» sigue quitándolos todos.
- **FR-007**: La cabecera de una columna filtrada MUST distinguirse sin depender solo del color.

**Columnas a la vista (Registros)**

- **FR-008**: La tabla MUST ofrecer un control «Columnas» para mostrar u ocultar cada columna sin arrastrar, con
  «Solo lo esencial» y «Mostrar todas». La columna del medicamento MUST NOT poder ocultarse.
- **FR-009**: Por defecto MUST verse todas las columnas.
- **FR-010**: Mientras haya columnas ocultas, la tabla MUST indicar cuántas son.
- **FR-011**: Ocultar columnas MUST NOT cambiar qué filas se ven, ni los filtros ni el orden. La búsqueda general
  MUST seguir incluyendo las columnas ocultas y MUST indicarlo.
- **FR-012**: La elección de columnas MUST mantenerse por tipo de registro mientras no se salga de la página, y
  MUST NOT guardarse después.
- **FR-013**: La copia de una fila y las exportaciones MUST conservar todas las columnas en su orden oficial, sin que
  influyan las columnas ocultas ni la posición del medicamento en pantalla.

**Páginas (Registros)**

- **FR-019**: Con más de una página, la tabla MUST permitir ir a la primera, a la última y a un número de página
  concreto, además de a la anterior y la siguiente; un número fuera de rango MUST rechazarse con un mensaje claro.

**Coherencia (Recepciones y Retiradas)**

- **FR-014**: Recepciones y Retiradas MUST distinguir y resaltar las filas igual que Registros.
- **FR-015**: Retiradas MUST permitir ordenar por cada columna en ambos sentidos, mostrar el número de retiradas y
  ofrecer «Quitar filtros» cuando haya alguno.

**Comunes**

- **FR-016**: Todo lo anterior MUST poder usarse solo con teclado y con lector de pantalla, y los cambios de filtros,
  columnas y orden MUST anunciarse, también en Retiradas. La cabecera y la columna fijas MUST NOT tapar el control que
  tiene el foco.
- **FR-017**: Los textos nuevos MUST estar en castellano claro, y la ayuda de la app MUST explicar los controles
  nuevos.
- **FR-018**: Esta funcionalidad MUST NOT cambiar permisos, contenido de los registros ni datos del propietario
  visibles, y MUST NOT registrar en trazas, errores ni telemetría los textos de los filtros.

### Key Entities

- **Vista de la tabla**: qué columnas se ven, qué filtros actúan y qué orden hay. Existe solo en pantalla; no forma
  parte del registro ni lo modifica.
- **Columnas esenciales**: para cada registro, las que quedan con «Solo lo esencial».

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: En todos los registros, con la tabla desplazada a cualquier posición, el 100 % de las celdas visibles se
  pueden asociar a su medicamento y a su columna sin volver a desplazarse.
- **SC-002**: Quitar un filtro concreto cuesta 1 acción, esté donde esté su columna.
- **SC-003**: Pasar de todas las columnas a las esenciales, o al revés, cuesta como mucho 2 acciones.
- **SC-004**: Con «Solo lo esencial», ningún registro muestra más de 12 columnas.
- **SC-005**: El 100 % de las filas copiadas y de las exportaciones son idénticas a las de antes, con cualquier
  combinación de columnas ocultas.
- **SC-006**: Con 5.000 filas, filtrar, ordenar u ocultar una columna se refleja en menos de 1 segundo.
- **SC-007**: En una prueba con el personal de la farmacia, al menos 4 de cada 5 personas dicen correctamente qué
  veterinario y qué medicamento corresponden a una receta dada, sin ayuda y en menos de 30 segundos.
- **SC-008**: Se llega a cualquier página de un registro de 50 páginas con como mucho 2 acciones (escribir y confirmar).

## Assumptions

- «Las tablas nuevas» son Registros, Recepciones y Retiradas. No entran las tablas pequeñas del asistente, del ticket,
  de administración, de las líneas de una recepción ni del albarán de retirada para imprimir.
- Parte de la tabla de la spec 020, ya integrada en `main`. La spec 023 (en su propia rama) añade otra acción por fila («Ver DNI completo») a esa misma tabla: la
  parte fija debe admitir las tres acciones.
- Se muestran todas las columnas por defecto porque son registros oficiales: ocultar es una decisión de quien consulta.
- La elección de columnas no se guarda entre visitas para que nadie encuentre un registro incompleto por lo que hizo
  otra persona en el mismo ordenador.
- En Recepciones los filtros ya están siempre a la vista en su formulario, igual que en Retiradas; por eso la lista
  de filtros activos solo se añade en Registros.
- Se mantienen las 100 filas por página actuales. Los filtros siguen sin afectar a las exportaciones (spec 020).
