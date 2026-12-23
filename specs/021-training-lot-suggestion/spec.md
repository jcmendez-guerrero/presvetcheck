# Feature Specification: Lote propuesto en modo formación a partir de las ventas de la fecha original

**Feature Branch**: `021-training-lot-suggestion`

**Created**: 2026-12-19

**Status**: Draft

**Input**: User description: "on training mode, the lot and expire date is a custom value, the system should check on the stock movements of that day to set the recommened lot so the user cna confirm"

## Contexto

En **modo formación** (modo retrospectivo con fecha original, `specs/004-multi-rx-ticket-training-mode`) se practica con
recetas que ya se dispensaron y cobraron en el TPV. Desde `specs/017-training-mode-skip-stock` la aplicación ya no
propone el lote según las existencias de hoy, porque no dicen nada de aquella entrega. A cambio, la persona tiene que
**escribir a mano** el lote y la caducidad, sin ninguna referencia: un dato que a menudo ya no puede mirar, porque el
envase se lo llevó el cliente, y en el que es fácil equivocarse.

Ese dato suele existir: al cobrar, el empleado elige el lote en el TPV (`SPEC.md`, decisión D-02) y el movimiento de
venta de Siweb360 puede llevar el lote y la caducidad. La aplicación ya consulta las ventas de la fecha original para
comprobar que el producto se vendió, pero no aprovecha el lote que traen.

Esta funcionalidad usa esas ventas para **proponer** el lote y la caducidad, y la persona los **confirma** o los corrige.

**Relación con specs/017**: sustituye la parte de su FR-002 que prohíbe proponer un lote en modo formación. Se mantiene
todo lo demás: nunca se propone un lote según las existencias actuales y nunca se exige motivo por registrar otro lote.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Confirmar el lote que se vendió ese día (Priority: P1)

Una persona en formación abre una receta ya entregada e indica la fecha original. Ese día el producto se vendió de un
solo lote. La pantalla le muestra ese lote y su caducidad, indicando que salen de las ventas de ese día. La persona los
comprueba y los confirma, sin escribir nada.

**Why this priority**: Es el caso central de la petición: cambia un dato escrito de memoria por uno con origen conocido.

**Independent Test**: Con un producto que tuvo una venta de un único lote en la fecha original, completar la
dispensación en modo formación sin teclear lote ni caducidad, y comprobar que se guardan los de esa venta.

**Acceptance Scenarios**:

1. **Given** modo formación con fecha original 2026-12-01 y una venta ese día de 1 envase del lote B2026 con caducidad
   2027-06-30, **When** se abre la dispensación, **Then** se propone el lote B2026 con caducidad 30/06/2027 y se indica
   que procede de las ventas del 01/12/2026.
2. **Given** esa propuesta sin confirmar, **When** la persona intenta registrar la dispensación, **Then** no se registra
   y se le pide que confirme o corrija el lote.
3. **Given** esa propuesta, **When** la persona la confirma y registra, **Then** la dispensación guarda el lote B2026 y
   la caducidad 2027-06-30, y consta que el dato se confirmó a partir de las ventas y no escaneando el envase.
4. **Given** una venta de 2 envases del lote B2026 y una receta que pide 2 envases, **When** se confirma la propuesta,
   **Then** los 2 envases quedan con ese lote sin repetir la operación por cada uno.

---

### User Story 2 - Elegir entre varios lotes vendidos ese día (Priority: P1)

Ese día se vendieron envases de varios lotes del mismo producto, quizá a clientes distintos. La aplicación no puede saber
cuál corresponde a esta receta: los muestra todos con sus datos y la persona elige.

**Why this priority**: Proponer uno cualquiera induciría a confirmar un lote falso, que es peor para la trazabilidad que
no proponer nada.

**Independent Test**: Con ventas de dos lotes en la fecha original, comprobar que aparecen los dos, que ninguno viene
elegido y que se guarda el que se elige.

**Acceptance Scenarios**:

1. **Given** ventas ese día de 1 envase del lote A2026 y 2 del lote B2026, **When** se abre la dispensación, **Then** se
   muestran ambos con su caducidad, los envases vendidos y el número de documento de venta cuando exista, y ninguno
   aparece elegido.
2. **Given** esa lista, **When** la persona elige B2026, **Then** quedan rellenos el lote y la caducidad de B2026.
3. **Given** una receta de 2 envases entregados de lotes distintos, **When** la persona elige A2026 para uno y B2026 para
   el otro, **Then** cada envase se guarda con su lote.

---

### User Story 3 - Corregir la propuesta o registrar el lote sin ella (Priority: P1)

La propuesta es una ayuda, no una obligación. Si la persona tiene el envase o sabe que el lote fue otro, lo escanea o lo
escribe. Si no hay ningún lote que proponer, la pantalla lo explica y sigue siendo posible registrarlo a mano.

**Why this priority**: El lote elegido en el TPV puede ser erróneo y algunas ventas no llevan lote; sin esta vía, el modo
formación dejaría de funcionar en casos que hoy sí se pueden completar.

**Independent Test**: Completar una dispensación con un lote distinto del propuesto y otra en un día cuyas ventas no
llevan lote.

**Acceptance Scenarios**:

1. **Given** una propuesta del lote B2026, **When** la persona escanea un envase del lote C2026, **Then** prevalece el
   envase escaneado, se avisa de que no coincide con las ventas de ese día y se puede registrar sin indicar motivo.
2. **Given** una receta de 1 envase con el lote B2026 ya confirmado, **When** la persona escanea un envase del lote C2026,
   **Then** queda solo el envase C2026.
3. **Given** ventas ese día sin lote informado, **When** se abre la dispensación, **Then** se indica que hubo venta pero
   sin lote, y el lote y la caducidad se introducen a mano.
4. **Given** un día sin ninguna venta del producto, **When** se abre la dispensación, **Then** no se propone lote y se
   mantiene el aviso actual de «sin movimiento de venta ese día», con sus mismas reglas.
5. **Given** una venta con lote pero sin caducidad, **When** se muestra la propuesta, **Then** se propone el lote, se
   señala que falta la caducidad y la persona puede completarla.

---

### User Story 4 - Propuesta en sustituciones, cambios de formato y ventas sin receta (Priority: P2)

Si lo que se entregó fue un sustituto, otro formato o un producto sin receta, la propuesta sale de las ventas del
producto **realmente entregado**, no del prescrito.

**Why this priority**: Menos frecuente, pero la persona espera la misma ayuda en todas las entregas del modo formación.

**Independent Test**: Completar en modo formación una sustitución, y consultar las ventas de un producto sin receta;
comprobar que el lote propuesto es el del producto entregado.

**Acceptance Scenarios**:

1. **Given** una sustitución aprobada y una venta del sustituto en la fecha original, **When** se abre la dispensación,
   **Then** se propone el lote vendido del sustituto.
2. **Given** un producto sin receta vendido en la fecha original, **When** se consultan sus ventas en modo formación,
   **Then** se obtiene el lote vendido ese día con las mismas reglas.

---

### Edge Cases

- **Cambio de la fecha original**: se recalcula la propuesta y se descarta la anterior, aunque estuviera confirmada. Los
  lotes escaneados o escritos por la persona se conservan.
- **Siweb360 no responde**: se indica que no se han podido consultar las ventas (no que no las hubo) y se puede
  reintentar o introducir el lote a mano. El registro sigue sujeto a la comprobación de ventas que ya existe.
- **Producto sin relación con un artículo del TPV**: no hay propuesta y se explica el motivo; se mantiene la entrada
  manual.
- **Menos envases vendidos de un lote que los que se entregan**: se propone el lote solo para los envases vendidos; el
  resto se completa a mano y se aplica el aviso actual de movimiento insuficiente.
- **El mismo lote en varias ventas del día**: aparece una sola vez, con los envases sumados.
- **El mismo lote con caducidades distintas en las ventas**: se muestran como opciones separadas; no se elige una.
- **Lote caducado en la fecha original**: se puede proponer, pero se aplican las mismas reglas de caducidad, valoradas en
  la fecha original (specs/017, FR-004). Confirmar la propuesta no evita ningún bloqueo.
- **Otras salidas del día** (rotura, caducado, robo, ajustes, traspasos): no son ventas y nunca se proponen.
- **Ventas cerca de medianoche**: el día es el de la fecha original en horario peninsular (`Europe/Madrid`).

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: En modo formación, con producto y fecha original conocidos, el sistema MUST buscar los lotes de ese producto
  en los movimientos de **venta** de esa fecha y mostrarlos con lote, caducidad y envases vendidos, y con el número de
  documento de venta cuando exista.
- **FR-002**: Si todas las ventas de ese día son de un único lote y caducidad, el sistema MUST proponerlo ya relleno, pendiente
  de confirmar.
- **FR-003**: Si hay más de una opción, o alguna venta de ese día no informa el lote, el sistema MUST mostrar todas las
  opciones conocidas y MUST NOT preseleccionar ninguna.
- **FR-004**: El sistema MUST NOT registrar una dispensación con un lote propuesto que la persona no haya confirmado
  expresamente.
- **FR-005**: La persona MUST poder sustituir la propuesta escaneando el envase o escribiendo lote y caducidad. Un dato
  escaneado o escrito prevalece siempre, y una propuesta nunca lo sobrescribe. Si ya se habían confirmado lotes de las
  ventas y al añadir el dato nuevo se superan los envases pedidos, el dato nuevo MUST ocupar el sitio de los confirmados,
  no sumarse a ellos.
- **FR-006**: Si el lote registrado no está entre los vendidos ese día, el sistema MUST mostrar un aviso no bloqueante y
  MUST NOT exigir motivo. Si no se conoce ningún lote vendido, no hay con qué comparar: se muestra la causa (FR-008) en
  lugar de este aviso.
- **FR-007**: La propuesta MUST basarse solo en las ventas de la fecha original, nunca en las existencias actuales, y el
  sistema MUST NOT inventar ni completar un lote o una caducidad que la venta no traiga.
- **FR-008**: Cuando no haya propuesta, el sistema MUST indicar cuál es la causa (sin ventas ese día, ventas sin lote,
  producto sin relacionar o consulta no disponible) y permitir la entrada manual.
- **FR-009**: Cada dispensación en modo formación MUST conservar, para auditoría, los lotes encontrados en las ventas y si
  el lote registrado se confirmó desde la propuesta, se escaneó o se escribió a mano. Un lote confirmado desde las ventas
  MUST NOT constar como escaneado, y solo pueden constar como confirmados desde las ventas tantos envases de un lote como
  se vendieron ese día; el resto consta como escrito a mano.
- **FR-010**: La propuesta MUST NOT relajar ninguna regla existente: lote obligatorio, caducidad valorada en la fecha
  original, comprobación de ventas de ese día y conciliación con el ticket.
- **FR-011**: La propuesta MUST calcularse para el producto realmente entregado, también en sustituciones, cambios de
  formato o concentración y ventas sin receta.
- **FR-012**: El sistema MUST NOT escribir nada en Siweb360 por esta funcionalidad.
- **FR-013**: Las dispensaciones en vivo y el alta manual (specs/011) MUST NOT cambiar. Con el modo formación
  desactivado, la propuesta MUST NOT estar disponible.
- **FR-014**: Los textos MUST estar en español claro y dejar visible que el lote es una propuesta basada en las ventas de
  ese día y que hay que comprobarla.

### Key Entities

- **Lote vendido en la fecha original**: opción que se propone. Reúne producto, lote, caducidad (puede faltar), envases
  vendidos y documentos de venta de los que sale. No se guarda como dato propio: procede de los movimientos de venta.
- **Dispensación** (existente): guarda el lote y la caducidad confirmados y cómo se obtuvieron.
- **Evidencia de movimientos retrospectivos** (existente): prueba de las ventas consultadas; pasa a incluir también su
  lote y su caducidad.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Cuando las ventas del día son de un único lote con caducidad, la persona completa lote y caducidad con una
  sola acción y sin teclear nada, en el 100 % de los casos.
- **SC-002**: Ninguna dispensación en modo formación se guarda con un lote propuesto sin confirmación expresa.
- **SC-003**: Con varios lotes vendidos ese día, en el 100 % de los casos se muestran todos y ninguno viene elegido.
- **SC-004**: En el 100 % de las dispensaciones en modo formación nuevas se puede saber después si el lote se confirmó
  desde las ventas, se escaneó o se escribió.
- **SC-005**: Todas las dispensaciones en modo formación que hoy se pueden completar a mano se siguen pudiendo completar.
- **SC-006**: Ningún cambio observable en las dispensaciones en vivo ni en las altas manuales.

## Assumptions

- «Training mode» es el modo formación de specs/004 y specs/017. El **alta manual** (specs/011) queda fuera aunque también
  pide el lote a mano: la petición solo menciona el modo formación.
- «Ese día» es la fecha original indicada por la persona, no el día en que se registra.
- «Lote recomendado» significa aquí el lote que consta como vendido, no el que convendría entregar por caducidad: la
  entrega ya ocurrió.
- El lote del movimiento lo eligió a mano un empleado en el TPV y puede ser erróneo; por eso se confirma siempre.
- El número de documento ayuda a distinguir ventas, pero la propuesta no depende de él: no todas las ventas lo traen.
- La pantalla de venta sin receta no ofrece hoy el modo formación. Añadirlo queda fuera; la propuesta queda disponible
  para esas ventas en el servicio, sin cambios en esa pantalla.
- El modo formación no ofrece cambios de formato o concentración: como no mira las existencias, la línea sale siempre con el
  producto prescrito (specs/017). Si algún día los ofrece, la consulta ya usa el producto entregado.
- No se descuentan los envases de otras dispensaciones ya registradas ese día, ni las devoluciones de clientes: la
  persona elige entre todo lo vendido y la conciliación detecta los excesos como hoy.
- **Dependencia**: parte del comportamiento de specs/017, ya incorporado en la rama de trabajo.
- **Comprobado con ventas reales** (research R9): los medicamentos vendidos desde el 1 de septiembre de 2026 traen lote y,
  casi siempre, caducidad. Los anteriores no lo traen: para esas fechas se mantiene la entrada manual de hoy.
