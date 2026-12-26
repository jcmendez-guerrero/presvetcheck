# Feature Specification: Dispensar fracciones cuando no queda el envase completo

**Feature Branch**: `031-fractional-variant-dispensing`

**Created**: 2026-12-23

**Status**: Draft

**Input**: User description: "el sistema de recetas no permite la dispensación fraccionada cuando el principal no existe pero existen las SKU de las fracciones por ejemplo el SKU ELANCO-00152-CN591970.06 / ELANCO-00152-CN591970.06-V1 / ELANCO-00152-CN591970.06-V2 siendo ZENRELIA 15 MG CN591970.06 / ZENRELIA 15 MG CN591970.06 Comprimido / ZENRELIA 15 MG CN591970.06 Comprimido Blister 10 comprimidos, en este caso el sistema reporta que no hay del completo pero no verifica los fraccionables, igualmente tampoco el sistema deja indicar que se ha entregado una fracción"

## Context

Un medicamento puede estar en Siweb360 como varios productos: la caja completa y uno por cada formato en que se
fracciona (comprimido, blíster…). Cada formato tiene su propio SKU y todos comparten el código nacional, que identifica
la caja.

La app ya permite dispensar una fracción, pero solo si hay cajas completas y la receta indica las unidades. De ahí salen
los dos problemas descritos:

- **No se miran las fracciones.** Si el medicamento está relacionado solo con la caja, la app ve cero cajas y propone
  pedirlo, cambiar de formato o sustituirlo, aunque haya blísteres o comprimidos en la farmacia.
- **No se puede anotar la fracción.** La opción «Dispensación fraccionada» solo aparece cuando hay cajas completas.

Relacionar a mano los tres productos con el medicamento no lo resuelve: la app sumaría blísteres y comprimidos como si
fueran cajas.

## Clarifications

### Session 2026-12-23

- Q: ¿Cuentan las existencias del producto «Comprimido»? → A: Sí. Según el laboratorio, se fracciona por comprimido o por
  blíster intacto. Los formatos admitidos son los que el producto tiene como variantes en Siweb360, cada uno con su SKU.
- Q: Si la receta solo indica cajas, ¿se puede entregar una fracción? → A: Sí, si el propietario está de acuerdo y CIMAVet
  autoriza el medicamento para dispensación fraccionada.
- Q: ¿Quién determina la cantidad? → A: La persona empleada indica que es una dispensación fraccionada y cuánto entrega;
  la app no tiene que calcularlo. Hay dos motivos: es lo que requiere el tratamiento (1 comprimido durante 10 días, con
  cajas de 30: 10 comprimidos), o el propietario prefiere una fracción, menor que lo recetado, en lugar de la caja.

- Q: Si se entrega menos de lo recetado, ¿queda pendiente el resto? → A: No. Una vez dispensada la fracción, la receta se
  cierra.
- Q: ¿Cómo consta el acuerdo del propietario? → A: Es verbal; la persona empleada lo confirma en pantalla.

**Fuente aportada**: [Preguntas y respuestas sobre medicamentos veterinarios][cgcof], Consejo General de Colegios de
Farmacéuticos, versión 3 (13/06/2025), páginas 12, 13, 16 y 17 del documento. Lo que aporta:

- Solo se abre un envase si la AEMPS autoriza esa presentación; hay que comprobarlo por código nacional, porque puede haber
  otra igual sin autorizar.
- Cada dispensación se anota por separado, con la cantidad en su unidad (blísteres, comprimidos, pipetas, viales…).
- Una receta ya dispensada no sirve para más dispensaciones.
- Lo que sobra del envase puede dispensarse con una receta nueva del mismo medicamento.
- El veterinario debe indicar en la receta las unidades que hay que dispensar.
- CIMAVet informa de la fracción mínima autorizada de cada presentación.

**Puntos por confirmar con la veterinaria responsable.** El documento no los resuelve a favor de lo decidido:

1. **Menos que la fracción mínima.** Para ZENRELIA 15 mg de 30 comprimidos, el Nomenclátor autoriza «3 fracciones de 10
   comprimidos (1 blister)», y la guía de la oficina de farmacia (§5.9) prohíbe recortar el blíster. Según lo decidido, la
   app permite comprimidos sueltos, pero avisa y deja constancia (FR-009). Esto cambia el criterio de DUDA-10, que solo
   admitía múltiplos de la fracción autorizada.
2. **Receta sin unidades.** Según lo decidido, se puede fraccionar aunque la receta solo diga «1 caja».

[cgcof]: https://www.farmaceuticos.com/wp-content/uploads/2025/03/Webinar-medicamentos-veterinarios-preguntas-y-respuestas.pdf

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Saber que hay fracciones aunque no queden cajas (Priority: P1)

Una persona empleada evalúa una receta de ZENRELIA 15 mg. No quedan cajas, pero sí blísteres y comprimidos. La app le dice
que no hay envase completo y que puede dispensar en fracción, con las existencias de cada formato.

**Why this priority**: hoy la app da una respuesta falsa («no hay») y lleva a pedir o sustituir un medicamento que está en
la farmacia.

**Independent Test**: evaluar una receta con cero cajas y existencias de fracciones; comprobar que la propuesta es
dispensar en fracción y no pedir ni sustituir.

**Acceptance Scenarios**:

1. **Given** 0 cajas, 2 blísteres y 10 comprimidos no caducados, **When** se evalúa la receta, **Then** la app propone
   dispensar en fracción, indica «No queda el envase completo» y muestra por separado «Blíster: 2» y «Comprimido: 10», con
   lote y caducidad.
2. **Given** una receta que solo indica «1 caja» y las mismas existencias, **When** se evalúa, **Then** también se ofrece la
   fracción.
3. **Given** 0 cajas, fracciones disponibles y existencias de un equivalente, **When** se evalúa, **Then** se propone la
   fracción del medicamento prescrito antes que el cambio de formato o la sustitución.
4. **Given** 0 cajas y todas las fracciones caducadas, **When** se evalúa, **Then** no se propone la fracción y se sigue
   como si no hubiera existencias.
5. **Given** un medicamento que CIMAVet no autoriza para fraccionar, con un producto de fracción en Siweb360, **When** se
   evalúa, **Then** no se propone la fracción y se explica el motivo.

---

### User Story 2 - Registrar que se ha entregado una fracción (Priority: P1)

La persona empleada marca que es una dispensación fraccionada, elige el formato, escribe la cantidad, indica el motivo y
confirma que el propietario está de acuerdo. La salida queda registrada como fracción, no como caja.

**Why this priority**: sin el registro, la entrega queda fuera del registro oficial de salidas o anotada como una caja que
no se entregó. Junto con la historia 1 forma el mínimo utilizable.

**Independent Test**: con 0 cajas y fracciones disponibles, registrar una entrega de 10 comprimidos y comprobar el registro
de salidas y el estado de la receta.

**Acceptance Scenarios**:

1. **Given** un tratamiento de 1 comprimido al día durante 10 días y cajas de 30, **When** se registran 10 comprimidos con
   el motivo «Es lo que requiere el tratamiento», **Then** el registro de salidas muestra 10 comprimidos en fracción, con
   su lote y caducidad, y no suma ninguna caja.
2. **Given** una receta de 1 caja, **When** el propietario pide solo un blíster y se registra con el motivo «Lo pide el
   propietario», **Then** se admite y el registro muestra 1 blíster en fracción.
3. **Given** una fracción sin confirmar el acuerdo del propietario, sin motivo o sin cantidad, **When** se intenta
   registrar, **Then** no se permite y se indica qué falta.
4. **Given** que se entrega menos de lo recetado, **When** se registra la fracción, **Then** ese medicamento queda dispensado,
   sin nada pendiente, y no admite otra entrega con la misma receta.
5. **Given** un blíster o comprimido sin código que escanear, **When** se registra la entrega, **Then** se pueden escribir
   el lote y la caducidad a mano.
6. **Given** que hay cajas y fracciones, **When** la persona marca dispensación fraccionada, **Then** puede tomarla de las
   fracciones existentes o de una caja.
7. **Given** una receta con dos medicamentos, **When** se entrega uno en fracción y el otro no está disponible, **Then** el
   primero queda cerrado y el segundo sigue pendiente, como hoy; la receta se cierra al entregar el segundo.
8. **Given** una cantidad que no coincide con la fracción que figura en el Nomenclátor, **When** se registra, **Then** la app
   muestra el texto autorizado, permite continuar y deja la entrega marcada para revisión.
9. **Given** una entrega ya realizada que se registra después (alta manual o modo de formación), **When** se indica que
   fue una fracción, **Then** se registra igual aunque hoy no haya existencias.

---

### User Story 3 - Distinguir la caja de sus fracciones (Priority: P2)

Quien gestiona los productos ve juntos los de un mismo medicamento y puede corregir cuál es la caja y cuál una fracción, y
en qué formato.

**Why this priority**: si el nombre del producto es claro, la app lo distingue sola; esta historia cubre los nombres
ambiguos y la corrección de errores.

**Independent Test**: abrir un medicamento con tres productos del mismo código nacional, relacionarlos y comprobar que cada
uno se muestra en su formato.

**Acceptance Scenarios**:

1. **Given** un medicamento con caja, blíster y comprimido en Siweb360, **When** se abre su relación, **Then** se ven los
   tres con una propuesta de tipo (caja o fracción) y de formato.
2. **Given** un producto que no se sabe si es caja o fracción, **When** se abre la relación, **Then** la app lo pregunta y,
   hasta saberlo, no usa sus existencias.
3. **Given** un medicamento ya relacionado solo con la caja, **When** se crea en Siweb360 su producto de fracción,
   **Then** la app lo detecta sin rehacer la relación existente.

---

### User Story 4 - Cuadrar los tickets sin confundir fracciones con cajas (Priority: P3)

Al comparar los tickets con las salidas, la venta de un blíster o de un comprimido no cuenta como la venta de una caja.

**Why this priority**: evita diferencias falsas, pero no impide atender al cliente. Aun así se publica a la vez que la
historia 2: sin ella, la venta de una fracción podría emparejarse con la salida de una caja.

**Independent Test**: conciliar un día con una venta de un blíster y su salida en fracción; comprobar que no aparece
ninguna diferencia de cajas.

**Acceptance Scenarios**:

1. **Given** un ticket con un blíster y su salida en fracción, **When** se concilia, **Then** el ticket no se empareja con
   una salida de caja ni genera una diferencia de cajas.
2. **Given** una salida en fracción, **When** se revisan los pendientes, **Then** sigue marcada para comprobarla a mano,
   como hoy.

### Edge Cases

- **Dos lotes o dos formatos** en una misma entrega (1 blíster y 4 comprimidos): se indican en la misma operación,
  porque después la receta queda cerrada. Se registra una salida por cada uno y nunca se mezclan lotes en una.
- **La persona se equivoca** al registrar la fracción: se anula la entrega y se registra de nuevo; la receta cerrada no se
  reabre de otra forma.
- **El propietario no quiere la fracción**: la persona lo indica y la app sigue con lo que haría sin fracciones (cambio de
  formato, sustitución o pedido).
- **La cantidad supera las existencias** del formato elegido: se avisa antes de confirmar.
- **La cantidad supera lo recetado**: no se permite cuando se pueden comparar las unidades. Si no se pueden comparar
  (blísteres frente a comprimidos sin contenido conocido), la persona confirma que no lo supera.
- **Siweb360 no responde** o no se puede leer el lote de una fracción: se informa de que no se han podido comprobar las
  existencias; no se afirma que no haya.
- **Existencias ilimitadas** en un producto de fracción: no se usan y se avisa, igual que con las cajas.
- **No consta si CIMAVet autoriza el fraccionamiento**: no se ofrece la fracción y se indica que falta ese dato.
- **CIMAVet autoriza fraccionar, pero no hay productos de fracción** en Siweb360: se puede fraccionar una caja, si queda.
- **Psicótropos**: se mantienen el máximo de un envase por receta y el documento de identidad de quien lo retira. Si no
  se puede comprobar que la fracción no supera un envase, no se dispensa; no basta con que la persona lo confirme.
- **Anulación** de una entrega en fracción: el medicamento vuelve a poder dispensarse, sin borrar el
  registro.

## Requirements _(mandatory)_

### Functional Requirements

**Comprobar existencias**

- **FR-001**: Al evaluar una receta, el sistema MUST comprobar las existencias de la caja y las de los productos de
  fracción del mismo código nacional en el almacén de la farmacia.
- **FR-002**: El sistema MUST reconocer como del mismo medicamento los productos cuyo SKU añade un sufijo al de la caja
  (`…CN591970.06-V1`, `…-V2`) y los que llevan el código nacional en el nombre.
- **FR-003**: El sistema MUST mostrar las existencias de cada formato por separado, tal como constan en Siweb360, y
  MUST NOT sumar fracciones como cajas en ninguna pantalla, propuesta ni cálculo. No se exige convertir entre formatos.
- **FR-004**: Si no hay cajas disponibles y hay fracciones, el sistema MUST proponer dispensar en fracción antes que cambiar
  de formato, sustituir o pedir, e indicar que falta el envase completo. MUST ofrecerlo también si la receta solo indica
  cajas.
- **FR-005**: La propuesta MUST mostrar cantidad, lote y caducidad por formato, excluir lo caducado y recomendar primero lo
  que caduca antes.

**Condiciones de la fracción**

- **FR-006**: El sistema MUST permitir fracciones solo de la presentación prescrita y solo si CIMAVet la autoriza para
  dispensación fraccionada. Esta regla MUST aplicarse al registrar, no solo en pantalla.
- **FR-007**: Los formatos ofrecidos MUST ser los productos de fracción que el medicamento tenga en Siweb360 y, si queda
  una caja, la fracción tomada de ella.
- **FR-008**: La persona empleada MUST indicar que es una dispensación fraccionada, el formato, la cantidad y el motivo («Es
  lo que requiere el tratamiento» o «Lo pide el propietario»), y MUST confirmar que el propietario está de acuerdo. El
  sistema MUST NOT exigir un cálculo previo ni que la receta indique unidades.
- **FR-009**: Si la cantidad no coincide con la fracción que figura en el Nomenclátor, el sistema MUST mostrar el texto
  autorizado, permitir continuar y marcar la entrega para revisión de la veterinaria responsable. Coincide si es un múltiplo
  de la fracción autorizada y, cuando esta es un blíster, se entrega en blísteres intactos: 10 comprimidos sueltos no
  coinciden con «1 blíster de 10 comprimidos».
- **FR-010**: La cantidad entregada MUST NOT superar lo recetado que quede pendiente. Los bloqueos y avisos que ya se aplican
  a la receta y al medicamento MUST aplicarse igual a las fracciones.

**Registrar la entrega**

- **FR-011**: Los usuarios MUST poder registrar una fracción con lote y caducidad aunque no haya ninguna caja, y escribirlos
  a mano si no hay código que escanear.
- **FR-012**: El registro de salidas MUST mostrar la cantidad y el formato entregados y que es una fracción, y MUST NOT
  sumar cajas.
- **FR-013**: Al registrar una fracción, el sistema MUST dar el medicamento por dispensado aunque se entregue menos de lo
  recetado, sin dejar cantidad pendiente ni crear un pedido por el resto. La receta MUST quedar cerrada si no tiene otros
  medicamentos pendientes. Antes de confirmar, MUST avisar de que no se podrá entregar el resto con esa receta.
- **FR-014**: La pantalla MUST recordar que hay que entregar un prospecto y que la fracción debe mostrar el nombre, el lote
  y la caducidad. Si el formato es blíster, MUST recordar que se entrega intacto.
- **FR-015**: El registro de entregas pasadas MUST admitir fracciones con las mismas condiciones, sin exigir existencias
  actuales. Cuando se compruebe la venta de aquel día, MUST tener en cuenta los productos de fracción.
  En el alta manual, los incumplimientos (incluida la falta de autorización de CIMAVet) MUST registrarse como avisos para
  revisión y no impedir el registro, porque la entrega ya ocurrió. El motivo, la cantidad y el acuerdo siguen siendo
  obligatorios. En el modo de formación se aplican las mismas reglas que en una entrega del día.
- **FR-016**: El sistema MUST conservar qué producto de Siweb360 se entregó, el motivo, la confirmación del propietario,
  quién la registró y con qué reglas se decidió. MUST NOT pedir nuevos datos personales para ello.
  Si el propietario no quiere la fracción propuesta, MUST quedar constancia de que se ofreció y se rechazó.
- **FR-017**: El sistema MUST NOT modificar existencias en Siweb360 al dispensar una fracción; las descuenta el ticket.

**Relación de productos y conciliación**

- **FR-018**: El sistema MUST proponer si cada producto es caja o fracción y su formato. Si no puede saber si es caja o
  fracción, MUST preguntarlo y no usar sus existencias hasta que una persona lo indique.
- **FR-019**: Los usuarios autorizados a relacionar productos MUST poder corregir el tipo y el formato, y el cambio MUST
  quedar registrado.
- **FR-020**: Las relaciones ya guardadas con la caja MUST seguir siendo válidas, y el sistema MUST detectar los productos
  de fracción que falten.
- **FR-021**: La conciliación MUST NOT emparejar la venta de una fracción con una salida de caja ni tratarla como tal.

### Key Entities

- **Presentación**: el envase autorizado, identificado por su código nacional; indica si CIMAVet permite fraccionarlo y el
  texto de la fracción autorizada.
- **Producto de Siweb360**: cada artículo con SKU y existencias propias. Se relaciona con una presentación como caja o como
  fracción de un formato (comprimido, blíster…).
- **Entrega pasada**: la que se registra después de haberse hecho, por alta manual o en el modo de formación
  («retrospectivo» en el código).
- **Salida en fracción**: entrega de una cantidad de un formato y un lote, con motivo y acuerdo del propietario, vinculada a
  la línea de la receta.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: En el 100 % de los casos de prueba con 0 cajas, fraccionamiento autorizado y fracciones disponibles, la app
  propone la fracción y no pedir ni sustituir.
- **SC-002**: En el 100 % de los casos de prueba, ninguna fracción se cuenta como caja en existencias, registros ni
  conciliación.
- **SC-003**: Ninguna fracción queda registrada sin autorización de CIMAVet, motivo y acuerdo del propietario, tampoco si se
  intenta fuera de la pantalla. La única excepción a la autorización es el alta manual de una entrega ya realizada, que
  queda marcada para revisión.
- **SC-004**: Una persona empleada registra la entrega de una fracción en menos de 2 minutos desde que ve la propuesta, sin
  anotar nada fuera de la app.
- **SC-005**: Las entregas de cajas completas dan el mismo resultado que antes del cambio.
- **SC-006**: El caso real de ZENRELIA 15 mg (caja, comprimido y blíster) se resuelve sin cambiar los SKU ni los nombres en
  Siweb360.

## Assumptions

- La farmacia sigue pasando a mano en Siweb360 las existencias de la caja a sus fracciones; la app no lo hace.
- La autorización para fraccionar procede del Nomenclátor de CIMAVet ya cargado en la app.
- Que exista un producto de fracción en Siweb360 indica que la farmacia trabaja ese formato, pero no sustituye la
  autorización de CIMAVet.
- El cierre es por medicamento: los demás de la misma receta siguen las reglas actuales de entrega parcial.
- Lo que sobra de una caja abierta queda como existencias de los productos de fracción y se dispensa con otra receta.
- Los productos de fracción llevan el código nacional en el SKU o en el nombre, como en el ejemplo.
- El recuento de cajas del informe anual (specs/030) no cambia aquí. Al planificar hay que comprobar que las salidas sin
  caja identificada siguen su criterio.

**Fuera de alcance**: fraccionar equivalentes o sustitutos, calcular la cantidad a partir de la posología, conciliar
automáticamente los tickets de fracciones, traspasar existencias entre productos de Siweb360, calcular precios de las
fracciones, la venta sin receta, la declaración de fracciones en ESUAvet y exigir justificación a los movimientos de
existencias de las fracciones.
