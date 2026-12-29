# Feature Specification: Formularios que no se salen de su tarjeta

**Feature Branch**: `036-fix-form-overflow`

**Created**: 2026-12-29

**Status**: Implemented

**Input**: User description: "the UI is not correct on the forms" (con una captura de Pendientes: en «Movimientos de
Siweb360 sin justificar», los campos Motivo, Venta y Nota sobresalen por la derecha de la tarjeta).

## Contexto

En **Pendientes**, al justificar un movimiento de Siweb360 y elegir vincularlo a una venta, el desplegable «Venta»
muestra textos largos: fecha, nombre completo del medicamento, unidades, lote y origen. El formulario se ensancha hasta
que cabe el texto más largo y se sale de la tarjeta. Arrastra a todo lo que hay en él: la descripción del movimiento,
los demás campos y el botón «Guardar justificación», que queda descentrado. La flecha del desplegable y el borde derecho
de los campos quedan fuera de la vista.

Diagnóstico (reproducido en un navegador). Depende del largo de los textos, no de un medicamento concreto. En pantallas
de 320 px también se salían, con una opción larga, los formularios de retiradas, nueva retirada, recepciones y registros.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Justificar un movimiento sin que el formulario se salga (Priority: P1)

Una persona de la farmacia abre un movimiento sin justificar, elige vincularlo y ve todos los campos completos dentro de
la tarjeta, aunque el nombre del medicamento sea muy largo.

**Why this priority**: Es el problema comunicado, en una tarea que se repite por cada movimiento pendiente.

**Independent Test**: Con un movimiento cuyo candidato tenga un nombre de más de 100 caracteres, elegir vincular y
comprobar que ningún campo, texto ni botón sobrepasa la tarjeta.

**Acceptance Scenarios**:

1. **Given** una salida sin justificar con una venta de nombre largo, **When** se elige vincular, **Then** Motivo, Venta,
   Nota y «Guardar justificación» quedan enteros dentro de la tarjeta, con sus bordes y flechas visibles.
2. **Given** ese formulario, **When** se elige la venta de nombre largo, **Then** el ancho del formulario no cambia.
3. **Given** un movimiento con motivo «devolución de un cliente» o con retiradas que marcar, **When** se muestran sus
   campos, **Then** también quedan dentro de la tarjeta.
4. **Given** un teléfono de 320 px de ancho, **When** se abre el formulario, **Then** se puede rellenar y guardar sin
   desplazarse en horizontal.

---

### User Story 2 - Saber qué venta se ha elegido (Priority: P2)

Al caber el desplegable en la tarjeta, un texto largo puede quedar cortado. La persona sigue pudiendo leer la fecha, el
lote y las unidades de la venta elegida antes de guardar.

**Why this priority**: Dos ventas del mismo medicamento y día se distinguen por el lote y las unidades, que hoy van al
final del texto. Si se cortan, es fácil vincular la que no es.

**Independent Test**: Con dos ventas del mismo medicamento y día y distinto lote, elegir una en una pantalla de 320 px y
comprobar que se lee cuál es.

**Acceptance Scenarios**:

1. **Given** dos ventas que solo difieren en el lote, **When** se elige una en cualquier ancho admitido, **Then** su
   fecha, unidades, lote y, si procede, «importado» se leen completos sin volver a abrir el desplegable.

---

### User Story 3 - Los demás formularios tampoco se salen (Priority: P3)

En cualquier otro formulario, un dato largo no saca los campos de su tarjeta o ventana.

**Why this priority**: Evita que el mismo fallo aparezca en otra pantalla, pero no se ha comunicado en ninguna más.

**Independent Test**: Recorrer los formularios con desplegables cuyos textos vienen de los datos, con valores de más de
100 caracteres, y comprobar que ningún campo sobresale.

**Acceptance Scenarios**:

1. **Given** un formulario con un desplegable cuyos textos vienen de los datos, **When** contiene un texto de más de 100
   caracteres, **Then** todos sus campos y botones quedan dentro de su tarjeta o ventana.

### Edge Cases

- Un lote, una referencia o un nombre sin espacios más ancho que la tarjeta: se parte en varias líneas, no la ensancha.
- Texto del navegador ampliado al 200 %: los campos siguen dentro de la tarjeta.
- Varios movimientos abiertos a la vez: el texto largo de uno no cambia el ancho de los demás.
- Ningún candidato que vincular: el aviso actual se muestra igual, dentro de la tarjeta.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: Los campos, textos y botones del formulario de justificación MUST quedar dentro de la tarjeta, sea cual sea
  el largo de los datos y el motivo elegido.
- **FR-002**: El ancho del formulario MUST NOT depender del texto de las opciones ni de la opción elegida.
- **FR-003**: La fecha, las unidades, el lote y la marca «importado» de la venta o recepción elegida MUST poder leerse
  completos sin abrir el desplegable, en todos los anchos admitidos.
- **FR-004**: Los textos largos que no sean opciones de un desplegable MUST partirse en líneas, sin cortarse.
- **FR-005**: Los demás formularios con desplegables cuyos textos vienen de los datos MUST cumplir FR-001 y FR-002.
- **FR-006**: El cambio MUST conservar las etiquetas, el orden de los campos, el uso con teclado, el foco visible y el
  tamaño mínimo de los controles.
- **FR-007**: El cambio MUST NOT alterar qué ventas se ofrecen, qué se valida ni qué se guarda.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Con textos de 150 caracteres, ningún elemento del formulario de justificación sobrepasa la tarjeta en
  pantallas de 320, 375, 768, 1024, 1440 y 1920 px de ancho.
- **SC-002**: En esos mismos anchos, el formulario se rellena y se guarda sin desplazamiento horizontal.
- **SC-003**: Entre dos ventas que solo difieren en el lote, se identifica la elegida sin abrir el desplegable en el
  100 % de esos anchos.
- **SC-004**: Ningún formulario revisado según FR-005 tiene campos fuera de su tarjeta o ventana con textos de 150
  caracteres.

## Assumptions

- «The forms» se interpreta como el formulario de la captura, más la comprobación del mismo fallo en los demás. No es un
  rediseño: colores, tipografía y estilo se mantienen.
- Los anchos admitidos son los que ya comprueba la app, desde 320 px.
- Las tablas de datos con desplazamiento horizontal propio quedan fuera.
- El código interno de Siweb360 que se ve en la captura («sale_shipment») queda fuera: es un problema de texto, no de
  disposición.
