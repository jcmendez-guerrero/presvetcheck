# Feature Specification: Vincular los movimientos de Siweb360 a las salidas importadas

**Feature Branch**: `035-link-imported-exits`

**Created**: 2026-12-28

**Status**: Draft

**Input**: User description: "los movimientos sin justificar. Se importaron las salidas pero el sistema no deja
vincularlo" (con dos capturas: el registro de salidas con receta de un día y, en Pendientes, las salidas de Siweb360 de
esos mismos medicamentos y ese mismo día, sin justificar).

## Contexto

En **Pendientes**, la tarjeta «Movimientos de Siweb360 sin justificar» pide vincular o explicar cada entrada o salida
sin pareja en la app (specs/011, FR-009b). La farmacia ya ha incorporado sus salidas y las ve en el registro, pero al
elegir «Vincular a una venta del mismo día o a una retirada» esas salidas no se ofrecen.

Diagnóstico (leyendo el código; no se han consultado los datos del entorno donde se vio). Una salida puede llegar al
registro sin pasar por el mostrador de dos maneras, y las dos fallan:

- **Importada de un fichero** (Registros → Importar datos anteriores): se ve en el registro, pero la búsqueda de ventas
  que vincular solo mira las dispensaciones hechas en la app. Nunca se ofrece.
- **Registrada a posteriori** (alta manual de receta o modo retrospectivo): la búsqueda usa el día en que se registró,
  no el día en que se entregó, que es el que muestra el registro. Solo se ofrece si ambos coinciden.

Las capturas no permiten saber cuál de las dos es, así que se corrigen ambas. Explicar estas salidas con un motivo no es
alternativa: la app las anotaría como baja y la misma caja contaría dos veces, como venta y como baja.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Vincular una salida de Siweb360 a una salida importada (Priority: P1)

Una persona de la farmacia abre una salida sin justificar, elige vincularla y ve las salidas importadas del mismo
medicamento y día. Elige la suya, escribe la nota y guarda. El movimiento deja la lista.

**Why this priority**: Es el problema comunicado. Sin esto no hay forma correcta de cerrar esos movimientos.

**Independent Test**: Importar un fichero con una salida, tener en Siweb360 una salida del mismo medicamento y día,
vincularlas y comprobar que el movimiento deja la lista y que el registro de bajas no cambia.

**Acceptance Scenarios**:

1. **Given** una salida de Siweb360 sin justificar y una salida importada del mismo código nacional y día, **When** se
   elige vincular, **Then** la salida importada aparece con fecha, medicamento, lote y unidades, marcada «importado».
2. **Given** esa salida importada elegida y una nota válida, **When** se guarda, **Then** el movimiento deja la lista y
   la salida sigue contando una sola vez en los registros y en el informe anual, sin ninguna baja nueva.
3. **Given** salidas importadas de otro medicamento, de otro día o de una importación anulada, **When** se elige
   vincular, **Then** no se ofrecen, y la app rechaza el vínculo aunque se pida por otra vía.
4. **Given** una salida importada de 1 unidad ya vinculada a un movimiento, **When** se intenta vincular otro movimiento,
   **Then** ya no se ofrece.

---

### User Story 2 - Vincular una salida de Siweb360 a una entrega registrada después (Priority: P1)

La veterinaria responsable registró hoy una receta entregada hace días. En Pendientes, la salida de Siweb360 del día de
la entrega se puede vincular a esa dispensación.

**Why this priority**: Produce el mismo síntoma y puede ser la causa del caso comunicado.

**Independent Test**: Registrar hoy una entrega de hace varios días, tener la salida de Siweb360 de aquel día,
vincularlas y comprobar que el movimiento deja la lista.

**Acceptance Scenarios**:

1. **Given** una dispensación registrada hoy con fecha de entrega del día 14 y una salida de Siweb360 del día 14 del
   mismo medicamento, **When** se elige vincular, **Then** la dispensación se ofrece con fecha del día 14 y se puede
   guardar el vínculo.
2. **Given** esa misma dispensación y una salida de Siweb360 de hoy, **When** se elige vincular, **Then** la dispensación
   no se ofrece.
3. **Given** una dispensación normal del mostrador, **When** se elige vincular una salida de su día, **Then** se ofrece
   como hasta ahora.

---

### User Story 3 - Anular una importación equivocada (Priority: P2)

Administración o la veterinaria responsable anula una importación con errores para volver a cargar el fichero corregido.
Los movimientos vinculados a sus salidas vuelven a la lista de pendientes.

**Why this priority**: Si siguieran cerrados, quedarían vinculados a salidas que ya no cuentan y nadie lo vería.

**Independent Test**: Vincular un movimiento a una salida importada, anular la importación y comprobar que el movimiento
vuelve a la lista y se puede vincular a la salida del fichero corregido.

**Acceptance Scenarios**:

1. **Given** un movimiento vinculado a una salida importada, **When** se anula la importación, **Then** el movimiento
   vuelve a aparecer sin justificar y el vínculo anterior se conserva como histórico.
2. **Given** ese movimiento de nuevo pendiente y el fichero corregido ya importado, **When** se vincula a la salida nueva,
   **Then** el nuevo vínculo sustituye al anterior.

---

### Edge Cases

- **Salida importada sin código nacional**: no se ofrece; el nombre no basta para saber que es el mismo envase. Para
  vincularla hay que anular la importación y cargar el fichero con el código.
- **Código nacional escrito con y sin dígito de control** (7 o 6 cifras): es el mismo medicamento.
- **Lote distinto o ausente**: se ofrece igual, con su lote a la vista, como en las ventas de la app. Decide la persona.
- **Salida importada de varias unidades y varios movimientos**: cada movimiento descuenta las suyas; se ofrece mientras
  queden unidades por vincular.
- **Movimiento con más unidades que las que quedan en la salida importada**: no se ofrece.
- **Cantidad importada que no es un número de envases** («20 comprimidos»): se ofrece con el texto del fichero y admite un
  solo movimiento.
- **Salida importada sin cantidad** (el fichero la traía vacía): se ofrece con «cantidad sin indicar» y admite un solo
  movimiento.
- **Dos personas vinculan a la vez dos movimientos a la misma salida importada**: nunca se vinculan más unidades de las
  que tiene; la segunda ve un mensaje claro.
- **Entrega cerca de medianoche**: el día es siempre el de `Europe/Madrid`.
- **Salida importada que cumple el plazo de conservación de 5 años**: se elimina como hasta ahora, esté o no vinculada.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: Para una salida sin justificar, el sistema MUST ofrecer las salidas importadas del mismo código nacional
  (sin contar el dígito de control) y del mismo día, además de las dispensaciones y retiradas que ya ofrece.
- **FR-002**: El sistema MUST NOT ofrecer salidas de importaciones anuladas, sin código nacional o sin unidades
  suficientes por vincular.
- **FR-003**: Cada salida importada ofrecida MUST mostrar fecha, medicamento, lote y unidades, y MUST distinguirse como
  «importado». MUST NOT mostrar datos del propietario ni de la receta.
- **FR-004**: Cualquier usuario de la app MUST poder guardar el vínculo con una nota de 5 caracteres como mínimo. Al
  guardarlo, el movimiento MUST dejar la lista de pendientes, el informe semanal y el aviso del informe anual.
- **FR-005**: El servidor MUST comprobar al guardar las mismas condiciones con las que se ofrece (FR-001 y FR-002), no
  solo la pantalla, y MUST explicar el motivo si rechaza el vínculo.
- **FR-006**: Las unidades vinculadas a una salida importada MUST NOT superar las suyas, tampoco con dos personas a la
  vez. Si su cantidad falta o no es un número de
  envases, MUST admitir un solo movimiento.
- **FR-007**: El vínculo MUST NOT crear una baja, cambiar la salida importada, contarla dos veces en ningún registro o
  informe ni escribir stock en Siweb360.
- **FR-008**: Para buscar dispensaciones que vincular, el sistema MUST usar el día de entrega cuando la dispensación se
  registró a posteriori, y el día de venta en el resto. La fecha mostrada MUST ser esa misma. El
  código nacional MUST compararse sin el dígito de control, como en FR-001.
- **FR-009**: Al anular una importación, los movimientos vinculados a sus salidas MUST volver a la lista de pendientes.
  Los vínculos anteriores MUST conservarse.
- **FR-010**: Movimientos, vínculos y salidas importadas MUST seguir siendo registros de solo alta. Cada vínculo MUST
  quedar en la auditoría con autor, fecha y nota, sin datos personales; cambiarlo MUST hacerse con otro que lo sustituya.
- **FR-011**: Los vínculos MUST NOT impedir el borrado de las salidas importadas al cumplir el plazo de conservación.
- **FR-012**: La ayuda de la app MUST explicar que una salida importada se vincula desde Pendientes y que justificarla con
  un motivo la contaría dos veces.

### Key Entities

- **Movimiento de Siweb360**: entrada o salida de un medicamento leída de Siweb360. Nunca se modifica.
- **Salida importada**: salida anterior o ajena a la app, cargada de un fichero. Pertenece a una importación, que puede
  anularse entera.
- **Dispensación registrada a posteriori**: dispensación con dos fechas, la de entrega y la de registro. En los registros
  cuenta la de entrega.
- **Vínculo**: justificación que une un movimiento con su registro en la app. Pasa a admitir también una salida importada.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: El 100 % de las salidas de Siweb360 con una salida del mismo código nacional y día en el registro, y con
  unidades suficientes, se puede vincular, sea del mostrador, importada o registrada a posteriori.
- **SC-002**: Tras vincular, las unidades vendidas y las bajas del periodo son las mismas que antes en todos los registros
  e informes.
- **SC-003**: Una persona vincula un movimiento a su salida en menos de 30 segundos, sin salir de Pendientes.
- **SC-004**: Tras anular una importación, el 100 % de los movimientos vinculados a ella vuelve a estar pendiente.
- **SC-005**: Ninguna salida importada tiene vinculadas más unidades de las que registra.

## Assumptions

- «Se importaron las salidas» puede referirse a un fichero o al alta manual de recetas; se corrigen las dos vías.
- Se mantiene la regla de specs/011: mismo código nacional y mismo día. No se amplía a días cercanos.
- Los movimientos ya pendientes no necesitan reparación: se podrán vincular en cuanto se publique el cambio.
- Fuera de alcance:
  - El emparejamiento automático de los movimientos con las salidas importadas; el vínculo lo hace una persona, uno a uno.
  - Vincular entradas de Siweb360 a **entradas** importadas, que tienen la misma carencia.
  - La tarjeta «Ticket del TPV sin dispensación registrada» de Pendientes: puede seguir avisando del ticket de una salida
    importada ya vinculada, y se cierra aparte, como hasta ahora.
  - Limitar por unidades el vínculo a dispensaciones de la app, que sigue como está.
  - Corregir desde la pantalla los movimientos que ya se justificaron con un motivo.
