# Feature Specification: Entregar o registrar un envase más pequeño del mismo medicamento

**Feature Branch**: `033-training-smaller-pack`

**Created**: 2026-12-23

**Status**: Draft

**Input**: User description: "in formation mode ( I don't know in the other) the system is not allowing to select a medicine that is the same one but in lower quantity of tablets, for example Banacep 140 tablets but was given 3 boxes of the version of 14 instead or 10, the rule says that it can be given if the ammount of given medicines is not more than the prescrivet ones"

## Contexto

La regla ya está decidida (`SPEC.md` §4.3.1, D-09): se puede entregar otra presentación del mismo medicamento si la
concentración por unidad es igual o menor y la **cantidad total nunca supera la prescrita**. Ejemplo de la petición:
receta de 1 envase de Banacep de 140 comprimidos y entrega de 3 envases de 14. Son 42 comprimidos, menos de 140, así que
es válido. El máximo serían 10 envases de 14.

Situación según la lectura del código (2026-12-23):

| Modo                      | Hoy                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| Formación                 | Solo admite el envase prescrito. Nunca ofrece otro tamaño                                   |
| Alta manual               | Igual que en formación                                                                      |
| En vivo, sin el prescrito | Funciona: propone otra presentación que cumple la regla, la que más se acerca a lo recetado |
| En vivo, con el prescrito | Solo admite el envase prescrito, aunque el cliente pida uno más pequeño                     |

La causa en formación y alta manual es la misma. Como la entrega ya ocurrió, no se miran las existencias de hoy y se da por
hecho que se entregó el envase prescrito (specs/017). La consecuencia es que la persona no puede registrar lo que de verdad
se entregó. specs/021 ya dejó escrita esta limitación.

En este documento, **entrega pasada** agrupa el modo formación y el alta manual, y **cantidad total** es la de principio
activo. Con la misma concentración equivale a contar comprimidos.

## Clarifications

### Session 2026-12-23

- Q: ¿Debe poder elegirse en vivo un envase más pequeño cuando queda el prescrito? → A: Sí, en vivo también se permite.

### Session 2026-12-25

- Q: Si el cliente se lleva solo una parte, ¿se puede cerrar el medicamento o queda pendiente? → A: El personal puede cerrarlo.
- Q: ¿Qué tamaño puede tener un sustituto de otro laboratorio? → A: Sigue las reglas normales de sustitución y puede ser igual o
  menor: para 1 envase de 140, otro de 140 de otro laboratorio, o menores del mismo, de otro o una combinación.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Registrar en formación el envase pequeño que se entregó (Priority: P1)

Una persona en formación abre una receta de 1 envase de Banacep de 140 comprimidos e indica la fecha original. Ese día se
entregaron 3 envases de 14. Elige la presentación de 14 comprimidos, ve que caben hasta 10 envases, registra los 3 y la
aplicación los comprueba contra las ventas de ese día.

**Why this priority**: es el caso comunicado. Hoy no se puede completar y la única salida sería registrar un producto que no
se entregó.

**Independent Test**: con una receta de 1 envase de 140 y una venta de 3 envases de 14 en la fecha original, completar la
dispensación en formación y comprobar que el registro contiene la presentación de 14 y se concilia con su ticket.

**Acceptance Scenarios**:

1. **Given** modo formación y una receta de 1 envase de 140 comprimidos, **When** se abre la dispensación, **Then** aparece
   elegido el envase prescrito y se puede cambiar por el de 14 del mismo medicamento, con la indicación «hasta 10 envases».
2. **Given** elegida la presentación de 14, **When** se registran 3 envases, **Then** se guarda la entrega con el código
   nacional del envase de 14, 3 unidades y la presentación prescrita como referencia, y queda para revisión del garante
   como cambio de formato.
3. **Given** elegida la presentación de 14, **When** se consultan las ventas de la fecha original, **Then** los lotes
   propuestos son los del envase de 14, no los del de 140.
4. **Given** que la persona no cambia la presentación, **When** registra la entrega, **Then** todo funciona como hoy.

---

### User Story 2 - No superar nunca lo prescrito (Priority: P1)

La aplicación suma todo lo entregado de ese medicamento, aunque sean envases de distinto tamaño, y no deja pasar de la
cantidad recetada.

**Why this priority**: es la condición que hace legal el cambio. Contar solo envases deja de servir en cuanto se mezclan
tamaños: 1 envase de 140 no equivale a 1 de 14.

**Independent Test**: registrar entregas con distintos tamaños sobre una misma receta y comprobar el máximo que queda en
cada paso.

**Acceptance Scenarios**:

1. **Given** una receta de 1 envase de 140, **When** se intentan registrar 11 envases de 14 (154 comprimidos), **Then** se
   rechaza con el bloqueo no forzable que ya existe para las unidades superiores a las prescritas.
2. **Given** la misma receta, **When** se registran 10 envases de 14 (140 comprimidos), **Then** se admite y el medicamento
   consta como entregado por completo.
3. **Given** una receta de 2 envases de 140 con 1 de 140 ya entregado, **When** se elige el de 14, **Then** el máximo es de
   10 envases, no de 20 ni de 19.
4. **Given** una receta de 1 envase de 140 con 3 de 14 ya entregados, **When** se intenta registrar 1 de 140, **Then** se
   rechaza, porque solo quedan 98 comprimidos.
5. **Given** una receta de 1 envase de 14, **When** se busca otra presentación, **Then** el de 140 no se puede elegir y se
   explica que supera la cantidad recetada.

---

### User Story 3 - Lo mismo en el alta manual (Priority: P2)

La veterinaria responsable registra a mano una receta antigua de 1 envase de 140 en la que se entregaron 3 de 14. Indica lo
prescrito y lo entregado tal como fue.

**Why this priority**: tiene la misma causa. Sin ello habría que anotar como prescrito el envase pequeño, y el registro no
coincidiría con la receta en papel.

**Independent Test**: dar de alta una receta de 1 envase de 140, registrar 3 de 14 y comprobar que constan ambos datos.

**Acceptance Scenarios**:

1. **Given** un alta manual de 1 envase de 140, **When** se registran 3 envases de 14, **Then** la entrega se guarda con la
   presentación de 14 y la receta conserva la de 140.
2. **Given** la misma alta, **When** se registran 11 envases de 14, **Then** se guarda con el aviso de cantidad superior y
   marcada para revisar, como los demás defectos del alta manual (specs/011).
3. **Given** un alta manual de 1 envase de 14, **When** se registra que se entregó 1 de 140, **Then** se guarda con el aviso de
   cantidad superior y marcada para revisar.

---

### User Story 4 - Elegir en vivo un envase más pequeño aunque quede el prescrito (Priority: P1)

La receta pide 1 envase de 140 comprimidos y lo hay en la farmacia, pero el cliente prefiere llevarse 3 de 14. La persona
del mostrador elige la presentación de 14, confirma el cambio con el cliente y entrega los 3 envases.

**Why this priority**: la regla lo permite y hoy la aplicación solo deja entregar el envase prescrito mientras quede alguno.

**Independent Test**: con existencias de los envases de 140 y de 14, entregar en vivo 3 de 14 y comprobar el registro, el
lote recomendado y la revisión del garante.

**Acceptance Scenarios**:

1. **Given** existencias de ambos tamaños, **When** se abre la dispensación en vivo, **Then** aparece elegido el de 140 y se
   puede cambiar por el de 14.
2. **Given** elegido el de 14 con 5 envases disponibles, **When** se muestra el máximo, **Then** indica que la receta admite
   10 y que hay 5, y no deja entregar más de 5.
3. **Given** elegido el de 14, **When** se prepara la entrega, **Then** el lote recomendado es el del envase de 14 que caduca
   antes y se exige confirmar el cambio con el cliente.
4. **Given** que no queda ningún envase de 14 sin caducar, **When** se abre la dispensación en vivo, **Then** el de 14 no se
   puede elegir y se indica que no hay existencias.
5. **Given** que no queda el de 140 y hay varios tamaños válidos, **When** se abre la dispensación en vivo, **Then** aparece
   elegida la propuesta de hoy y se puede cambiar por otro de los tamaños válidos con existencias.

---

### User Story 5 - Cerrar el medicamento si el cliente no quiere el resto (Priority: P2)

El cliente se lleva 3 envases de 14 de los 10 posibles y no quiere más. Al registrar la entrega, la persona marca «El cliente
no quiere el resto». El medicamento queda cerrado y consta que fue por decisión del cliente.

**Why this priority**: sin esto, la receta quedaría pendiente para siempre, aunque nadie espere nada más.

**Independent Test**: entregar 3 de 10 envases posibles con la casilla marcada y sin marcar, y comparar el estado.

**Acceptance Scenarios**:

1. **Given** una entrega de 3 envases de 14 de los 10 posibles, **When** se marca «El cliente no quiere el resto» y se registra,
   **Then** el medicamento consta como entregado, no admite más entregas y queda anotado quién lo cerró, cuándo y cuánto
   faltaba.
2. **Given** la misma entrega sin marcar la casilla, **When** se registra, **Then** el medicamento queda entregado en parte.
3. **Given** una entrega que cubre todo lo recetado, **When** se prepara, **Then** la casilla no aparece.
4. **Given** un medicamento cerrado así, **When** se anula esa entrega, **Then** vuelve a quedar pendiente.
5. **Given** una receta con dos medicamentos, **When** se cierra uno, **Then** el otro sigue como estaba.

---

### User Story 6 - Sustituir por otro laboratorio sin superar lo recetado (Priority: P1)

La receta pide 1 envase de 140 comprimidos y no queda. La persona sigue el flujo de sustitución y entrega 1 de 140 o varios
menores de otro laboratorio, también si antes entregó una parte del mismo laboratorio.

**Why this priority**: contar envases permitía sustituir 1 de 14 por 1 de 140 e impedía entregar 10 de 14 por 1 de 140.

**Independent Test**: entregar parte del recetado y el resto de otro laboratorio, y comprobar el máximo en cada paso.

**Acceptance Scenarios**:

1. **Given** 1 envase de 140 recetado y sin existencias, **When** se propone otro laboratorio, **Then** cabe 1 de 140 o hasta 10
   de 14, y se muestra ese máximo.
2. **Given** 3 envases de 14 ya entregados del mismo laboratorio, **When** se sustituye por el de 14 de otro, **Then** caben 7 y
   el octavo se bloquea sin poder forzarse.
3. **Given** 1 envase de 14 recetado, **When** otro laboratorio solo tiene el de 140, **Then** no se propone.
4. **Given** modo formación, **When** se registra un sustituto, **Then** se aplica el mismo máximo, y consta como sustitución y
   para la firma del garante.

---

### Edge Cases

- **La receta indica unidades** (por ejemplo, 40 comprimidos de un envase de 100): para otro tamaño, el máximo son esos 40
  comprimidos, no los 100 del envase.
- **La alternativa propuesta ya no cabe** por lo entregado antes: no se propone y la evaluación sigue con la siguiente opción.

- **Datos incompletos en CIMAVet**: si no se puede calcular la cantidad de un envase, esa presentación no se puede elegir y se explica el motivo. Nunca se supone una cantidad. En el alta manual sí se puede registrar, con aviso.
- **Menor concentración del mismo medicamento**: se admite con las mismas confirmaciones y la misma nota para el tutor que en vivo. Una concentración mayor no se admite, salvo como aviso en el alta manual.
- **Otro medicamento**, aunque tenga la misma composición: no es un cambio de formato. Sigue el flujo de sustitución (FR-018).
- **Entrega de varios tamaños** (por ejemplo, 1 envase de 28 y 1 de 14): se registra una entrega por cada tamaño, y
  todas cuentan para el máximo.
- **Psicótropos**: sigue el tope de un envase por receta, sea del tamaño que sea.
- **Envases ya añadidos al cambiar de presentación**: se descartan tras avisar, porque son de otro producto.
- **Sin ventas de la presentación elegida en la fecha original**: se muestra el aviso que ya existe, forzable con
  motivo.
- **Entrega anulada**: deja de contar para el máximo.
- **Cambio de formato desactivado por configuración**: solo se admite el envase prescrito, como hoy, salvo en el alta manual, que registra lo que ya pasó.
- **Ninguna otra presentación válida**: se muestra solo el envase prescrito, sin opciones vacías.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: El sistema MUST permitir elegir la presentación que se entrega entre la prescrita y las demás del mismo
  medicamento que cumplan la regla de `SPEC.md` §4.3.1, en vivo, en modo formación y en el alta manual.
- **FR-002**: La presentación prescrita MUST venir elegida por defecto. En vivo, si no quedan existencias de ella, MUST
  venir elegida la alternativa que ya se propone hoy. Si ya no cabe ningún envase de la prescrita por lo entregado antes, MUST venir elegida la primera que aún quepa. Cambiarla MUST ser una decisión expresa de la persona.
- **FR-003**: Cada opción MUST mostrar nombre, contenido del envase, código nacional y máximo de envases que se pueden
  registrar, descontado lo ya entregado.
- **FR-004**: El sistema MUST indicar por qué no se puede elegir una presentación del mismo medicamento que no cumple la
  regla.
- **FR-005**: La cantidad total entregada, sumando las entregas vigentes de todos los tamaños, MUST NOT superar la
  prescrita. En vivo y en modo formación el exceso MUST bloquearse sin poder forzarse; en el alta manual MUST
  registrarse como aviso para revisar.
- **FR-006**: El máximo de FR-005 MUST calcularse por cantidad total y no por número de envases, también en las entregas en vivo que mezclen tamaños. Si la receta indica unidades y son menos que las de los envases recetados, la cantidad prescrita para cualquier tamaño distinto del recetado MUST ser la de esas unidades.
- **FR-007**: Un medicamento MUST constar como entregado por completo cuando ya no cabe ningún envase más del tamaño entregado sin superar lo prescrito, o cuando se cierra según FR-016. Hasta entonces MUST constar como entregado en parte.
- **FR-008**: Las comprobaciones MUST aplicarse en el servidor. En vivo y en modo formación, una petición con una presentación que no cumple la regla MUST rechazarse aunque la pantalla la envíe. En el alta manual, una presentación del mismo medicamento que no la cumple MUST registrarse con aviso y marcada para revisar.
- **FR-009**: El registro MUST guardar la presentación entregada y la prescrita, MUST señalar el cambio de formato o de
  concentración y MUST incluirlo en la revisión del garante, igual que en vivo.
- **FR-010**: Las confirmaciones que exige un cambio de formato o de concentración en vivo MUST exigirse también en modo formación. En el alta manual MUST NOT exigirse: el cambio se registra como aviso para revisar, como los demás defectos (specs/011).
- **FR-011**: En modo formación, los lotes propuestos, la comprobación de ventas y la conciliación MUST referirse a la
  presentación entregada.
- **FR-012**: El sistema MUST NOT consultar las existencias de hoy para ofrecer presentaciones en una entrega pasada
  (specs/017).
- **FR-013**: En vivo, una presentación distinta de la prescrita MUST tener existencias no caducadas para poder elegirse, y su entrega MUST NOT superar los envases disponibles, también cuando es la que propone la aplicación. El lote recomendado MUST ser el de la presentación elegida.
- **FR-014**: El sistema MUST NOT modificar existencias en Siweb360 por estas entregas.
- **FR-015**: En vivo, si la persona no cambia la presentación, la decisión, las existencias y el lote propuesto MUST ser los de hoy, salvo el cálculo del máximo y de lo pendiente (FR-006 y FR-007) y el tope de existencias de FR-013.

- **FR-016**: Al registrar una entrega de envases enteros que no cubre lo recetado, la persona MUST poder indicar que el cliente
  no quiere el resto, en todos los modos. El medicamento MUST quedar cerrado sin afectar a los demás de la receta, y MUST
  conservarse quién lo cerró, cuándo y la cantidad no entregada. Si no lo indica, MUST quedar entregado en parte. Anular
  esa entrega MUST volver a abrirlo.
- **FR-017**: El sistema MUST NOT proponer una alternativa de la que ya no quepa ningún envase.
- **FR-018**: Un sustituto de otro laboratorio MUST cumplir las reglas de sustitución de `SPEC.md` §4.4 y MUST poder ser del mismo
  tamaño o menor. FR-005, FR-006 y FR-007 MUST contar juntas las entregas de todos los laboratorios y tamaños. En vivo, la
  entrega MUST NOT superar las existencias. Si no se puede calcular la cantidad, MUST NOT proponerse de forma automática.

### Key Entities

- **Presentación prescrita**: la que indica la receta. Con el número de envases fija la cantidad máxima. No cambia.
- **Presentación entregada**: la que se dio al cliente. Tiene su código nacional, contenido, lote y caducidad.
- **Cantidad pendiente**: la prescrita menos la de todas las entregas vigentes, sea cual sea su tamaño.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: El caso comunicado (1 envase de 140 recetado, 3 de 14 entregados) se completa en modo formación sin forzar
  ningún defecto por el cambio de tamaño.
- **SC-002**: El 100 % de los intentos de superar la cantidad prescrita se bloquea en modo formación y en vivo, también
  al mezclar tamaños en varias entregas.
- **SC-003**: El 100 % de las entregas con otro tamaño guarda la presentación que se entregó y conserva la prescrita.
- **SC-004**: Las entregas en formación con otro tamaño y venta en la fecha original se emparejan con el ticket de ese
  día.
- **SC-005**: Registrar o entregar el envase prescrito no exige ningún paso más que hoy, en ningún modo.
- **SC-006**: Con existencias de ambos tamaños, el caso comunicado se completa también en vivo sin forzar ningún
  defecto.

- **SC-007**: El 100 % de los medicamentos cerrados porque el cliente no quiso el resto conserva quién, cuándo y cuánto faltaba.

## Assumptions

- «Formation mode» es el modo formación de specs/004 y specs/017.
- «3 boxes of the version of 14 instead or 10» se entiende como 3 envases de 14 comprimidos en lugar de los 10 que
  igualarían los 140 recetados.
- «El mismo medicamento» es el del criterio actual: mismo registro, o mismo laboratorio y mismo nombre comercial.
- La regla de formato no cambia. Esta funcionalidad la aplica donde hoy no llega. Al implementarla habrá que recoger en
  `SPEC.md` §4.3 que en vivo se puede elegir otra presentación aunque quede la prescrita.
- Entregar en vivo un envase más pequeño no exige un motivo: basta la confirmación con el cliente y la revisión del
  garante que ya se aplican al cambio de formato.
- **Fuera de alcance**: abrir un envase para entregar una parte (specs/031) y los pedidos y resguardos de lo pendiente (specs/032). Ambas están en curso en otras ramas y tocan el mismo cálculo de lo entregado, así que habrá que coordinar la integración. Un medicamento cerrado según FR-016 no debe generar pedido ni resguardo.
- **Fuera de alcance**: cerrar más tarde un medicamento que quedó pendiente en una entrega anterior. Se cierra al registrar una entrega.
- **Dependencias**: specs/017 (entregas pasadas sin existencias de hoy) y specs/021 (lotes vendidos ese día), ya
  incorporadas. Los tamaños disponibles dependen de los datos sincronizados de CIMAVet.
