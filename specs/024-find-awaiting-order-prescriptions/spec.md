# Feature Specification: Encontrar y completar las recetas a la espera de pedido

**Feature Branch**: `024-find-awaiting-order-prescriptions`

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description: "cuando una receta esta a la espera de pedido no hay manera de encontrarla para completarla"

## Contexto

Una receta puede quedarse esperando a que llegue un medicamento de dos maneras:

- **Sin haber entregado nada**: el resultado de una línea es «Pedir» y la persona pulsa «Añadir a lista de pedido».
- **Entregada en parte**: se entregan unos medicamentos, la receta en papel queda retenida y el resto queda pendiente de
  entrega (SPEC §4.3, dispensación parcial).

Comportamiento actual, según la lectura del código (2026-12-20):

1. Ninguna pantalla lista estas recetas. Para volver a una hay que conservar su dirección.
2. «Añadir a lista de pedido» apunta el medicamento, pero no de qué receta viene. Además, apunta siempre 1 envase.
3. Al recibir el medicamento, Inicio avisa de que hay medicamentos pendientes de entrega y ofrece «Gestionar entregas»,
   pero la pantalla Pendientes a la que lleva no los muestra.
4. Entregar el medicamento no cierra su pedido, así que el aviso de Inicio no desaparece.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Encontrar la receta y completarla (Priority: P1)

El tutor vuelve a por el medicamento que faltaba. La persona del mostrador abre Pendientes, ve la lista «Recetas a la
espera de pedido», localiza la receta por su número o por el medicamento y la abre. Llega al resultado de la receta, con
las comprobaciones hechas de nuevo, y entrega lo que faltaba por el camino habitual.

**Why this priority**: es el problema comunicado. Sin esto la receta no se puede terminar y el tutor se queda sin su
medicamento o hay que escanear la receta otra vez.

**Independent Test**: dejar una receta esperando por cada una de las dos vías, salir de ella, encontrarla desde
Pendientes y completar la entrega sin escanearla de nuevo.

**Acceptance Scenarios**:

1. **Given** una receta sin entregar cuya línea tiene como resultado «Pedir», **When** la persona abre Pendientes,
   **Then** la receta aparece en «Recetas a la espera de pedido» con su número, su fecha y el medicamento que falta.
2. **Given** una receta entregada en parte, **When** la persona abre Pendientes, **Then** la receta aparece con los
   medicamentos que faltan, y no con los ya entregados.
3. **Given** varias recetas en la lista, **When** la persona escribe parte del número de receta, del nombre del
   medicamento o del código nacional, **Then** solo quedan las que coinciden.
4. **Given** una receta de la lista, **When** la persona la abre, **Then** llega al resultado de esa receta, evaluado
   con las existencias y las reglas de ese momento, y puede entregar la línea si el resultado lo permite.
5. **Given** la última línea que faltaba, **When** se entrega, **Then** la receta deja de aparecer en la lista.

---

### User Story 2 - Saber cuáles se pueden completar ya (Priority: P2)

Llega un envío del distribuidor y se finaliza la recepción. Inicio avisa de que hay recetas con medicamento recibido. La
persona pulsa «Gestionar entregas» y ve esas recetas las primeras, señaladas como «Ha llegado».

**Why this priority**: evita revisar la lista entera a diario, y arregla un aviso que hoy no lleva a ninguna parte. La
lista de la historia 1 ya es útil sin esto.

**Independent Test**: con dos recetas esperando medicamentos distintos, recibir solo uno; comprobar el aviso, el orden de
la lista y que el aviso desaparece al entregar.

**Acceptance Scenarios**:

1. **Given** una receta esperando un medicamento, **When** se finaliza una recepción con ese código nacional, **Then** la
   receta figura como «Ha llegado» y va antes que las que siguen esperando.
2. **Given** el aviso de Inicio, **When** la persona pulsa «Gestionar entregas», **Then** llega a la lista de recetas a
   la espera de pedido.
3. **Given** un medicamento recibido, **When** se entrega por completo, **Then** su pedido queda cerrado y deja de contar
   en el aviso de Inicio, sin ningún paso manual.
4. **Given** un pedido añadido desde el resultado de una receta, **When** se consulta la lista, **Then** el pedido consta
   en esa receta con los envases que le faltan.

---

### User Story 3 - Quitar una receta que ya no se espera (Priority: P3)

El tutor avisa de que ya no quiere el medicamento, o lo ha conseguido en otro sitio. La persona marca esa línea como «Ya
no se espera» y la receta deja de ocupar la lista.

**Why this priority**: sin esto la lista acumula recetas abandonadas y pierde utilidad con el tiempo, pero no impide
completar las demás.

**Independent Test**: quitar una receta de la lista y comprobar que desaparece, que sus entregas anteriores siguen
intactas y que queda constancia de quién lo hizo.

**Acceptance Scenarios**:

1. **Given** una receta en la lista, **When** la persona marca la línea como «Ya no se espera» y lo confirma, **Then**
   deja de aparecer, su pedido abierto queda cancelado y consta quién lo hizo y cuándo.
2. **Given** una receta entregada en parte, **When** se deja de esperar lo que falta, **Then** las entregas ya
   registradas no cambian.

### Edge Cases

- **Receta sin número**: aparece igualmente, como «Sin número», y se localiza por medicamento o fecha.
- **Varias líneas esperando**: la receta aparece una sola vez, con todos los medicamentos que faltan. Si solo ha llegado
  alguno, se distingue cuál.
- **Línea entregada a medias** (1 envase de 2): aparece con los envases que faltan, aunque nadie haya creado un pedido.
- **El medicamento llegó, pero ya no queda**: al abrir la receta manda la evaluación del momento. «Ha llegado» no
  reserva existencias ni garantiza que se pueda entregar.
- **Varias recetas esperan el mismo medicamento y llegan menos envases**: todas figuran como «Ha llegado»; se entregan
  hasta agotar existencias y las demás siguen en la lista.
- **Receta caducada durante la espera**: sigue en la lista y se puede abrir; la validez la decide el motor de reglas, sin
  excepciones nuevas.
- **Se entrega un sustituto** en lugar del medicamento pedido: la línea queda completa y el pedido se cierra igual.
- **Se anula una entrega** que había completado la receta: la línea vuelve a la lista si sigue faltando medicamento.
- **Pedir dos veces lo mismo** para la misma línea: no se duplica el pedido.
- **Se corrige el medicamento de una línea que esperaba**: el pedido del medicamento anterior se cancela y la espera
  empieza de cero con el nuevo.
- **Se quita de la receta una línea que esperaba**: su pedido se cancela y la receta se puede guardar con normalidad.
- **Pedidos antiguos sin receta**: no se puede saber de qué receta eran y no se adivina. Sus recetas aparecen
  igualmente, porque el resultado «Pedir» sí quedó guardado.
- **Lista vacía o error al cargar**: se dice expresamente cuál de las dos cosas ocurre.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: El sistema MUST mostrar en Pendientes una lista «Recetas a la espera de pedido» a todo el personal que hoy
  puede dispensar.
- **FR-002**: La lista MUST incluir toda receta con al menos una línea sin completar que haya tenido como resultado
  «Pedir», que esté pendiente de entrega o que tenga un pedido abierto, también las anteriores a esta feature. Abrir la
  receta, o que su resultado cambie porque ya hay existencias, MUST NOT sacarla de la lista.
- **FR-003**: La lista MUST excluir las líneas entregadas por completo y las marcadas como «Ya no se espera».
- **FR-004**: Cada receta MUST mostrar número, fecha, si ya se entregó una parte y, por cada medicamento que falta,
  nombre, código nacional, envases que faltan y si ha llegado, está pedido o no consta pedido.
- **FR-005**: La persona MUST poder filtrar la lista por número de receta, nombre del medicamento o código nacional, sin
  distinguir mayúsculas ni tildes.
- **FR-006**: La lista MUST ordenarse con las recetas que tienen medicamento recibido primero y, dentro de cada grupo, de
  la más antigua a la más reciente. MUST mostrarlas todas, sin recortar.
- **FR-007**: Desde cada receta, la persona MUST poder abrir su resultado y seguir el proceso de entrega existente, con
  las mismas comprobaciones, avisos y bloqueos. La lista no permite entregar directamente.
- **FR-008**: «Añadir a lista de pedido» MUST dejar el pedido vinculado a la línea de la receta, con los envases que le
  faltan, y no crear otro si esa línea ya tiene uno abierto. Una línea ya entregada MUST NOT admitir pedidos.
- **FR-009**: Al completar la entrega de una línea, el sistema MUST cerrar sus pedidos abiertos. Si la entrega es
  incompleta, MUST seguir en la lista con lo que falte, de nuevo como pedido y no como recibido.
- **FR-010**: El aviso de Inicio MUST contar las recetas de la lista con medicamento recibido, y «Gestionar entregas»
  MUST llevar a esa lista. Ambas cifras MUST coincidir.
- **FR-011**: La persona MUST poder marcar una línea como «Ya no se espera», con confirmación previa. Esto MUST cancelar
  su pedido abierto, quedar en la auditoría y no modificar ninguna entrega registrada.
- **FR-012**: Una línea marcada como «Ya no se espera» MUST volver a la lista si se añade de nuevo a la lista de pedido.
- **FR-013**: La lista MUST NOT mostrar datos personales del tutor (nombre, teléfono, documento, dirección), y estos
  MUST NOT aparecer en registros técnicos ni mensajes de error.
- **FR-014**: Al abrir una receta entregada en parte, el resultado MUST señalar las líneas ya entregadas y no ofrecer
  entregarlas ni pedirlas otra vez.

### Key Entities

- **Receta**: documento evaluado. Interesan su número, su fecha y si está sin entregar o entregada en parte.
- **Línea de receta**: medicamento prescrito, con los envases pedidos, los entregados, su último resultado y si se ha
  dejado de esperar.
- **Pedido pendiente**: medicamento que hay que traer. Pertenece, cuando se conoce, a una línea de receta, y está
  pendiente, recibido, entregado o cancelado.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: El 100 % de las recetas a la espera de pedido se encuentra desde Pendientes, sin conocer su dirección ni
  escanearlas otra vez.
- **SC-002**: Una persona del mostrador localiza y abre una receta concreta en menos de 30 segundos con 100 recetas en
  la lista.
- **SC-003**: Tras entregar todo lo recibido, el aviso de Inicio desaparece sin ninguna acción adicional.
- **SC-004**: En el 100 % de los casos, el número del aviso de Inicio coincide con las recetas señaladas como «Ha
  llegado».
- **SC-005**: Ningún dato personal del tutor aparece en la lista.

## Assumptions

- «A la espera de pedido» cubre las dos vías del Contexto. También entra una línea con resultado «Pedir» aunque nadie
  pulsara «Añadir a lista de pedido»; así se recuperan las recetas que ya están perdidas.
- La lista va en Pendientes porque el aviso de Inicio ya dirige allí. No se crea una sección nueva en el menú.
- El resguardo del tutor lleva el número de receta, que basta para buscarla. No se busca por nombre del tutor.
- La fecha de la receta que se muestra es la de emisión; si no consta, la de alta en la aplicación.
- Las recetas de alta manual no entran en la lista: registran entregas ya hechas y solo las abre la veterinaria
  responsable.
- Un medicamento se da por llegado como hasta ahora: al finalizar una recepción con su código nacional.

### Fuera de alcance

- Comprar al distribuidor desde la aplicación o reservar existencias para una receta.
- Mostrar el contacto del tutor o avisarle automáticamente.
- Un buscador general de recetas en cualquier estado.
- Cambiar las reglas de validez. La fecha aplicable a entregas posteriores sigue siendo la decisión abierta D-10b.

### Dependencias

- SPEC §4.3 (dispensación parcial, D-10 y D-10b), §8.1 (contador de Inicio) y §8.9 (bandeja de pendientes).
