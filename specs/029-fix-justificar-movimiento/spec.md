# Feature Specification: Justificar una entrada o salida falla con «Se ha producido un error»

**Feature Branch**: `029-fix-justificar-movimiento`

**Created**: 2026-12-22

**Status**: Draft

**Input**: User description: "When justifiying an entry or exit justificar is telling
`{"error":{"code":"ERROR_INTERNO","mensaje":"Se ha producido un error. Inténtalo de nuevo.","detalles":null}}`"

## Contexto

En **Pendientes**, la tarjeta «Movimientos de Siweb360 sin justificar» pide explicar cada entrada o salida que no
tiene pareja en la app (specs/011, FR-009b; specs/018). Al pulsar «Guardar justificación», la app responde «Se ha
producido un error. Inténtalo de nuevo.» y el movimiento sigue pendiente. Reintentar no lo arregla.

Diagnóstico (reproducido el 2026-12-22 en una base de datos local con las migraciones reales; no se ha consultado el
registro del entorno donde se vio): antes de guardar, la app reserva el movimiento para que dos personas no lo
justifiquen a la vez. Esa reserva exige permiso de modificación sobre los movimientos de Siweb360, y la app no lo tiene
a propósito: son un registro que solo admite altas. La base de datos rechaza la operación. Los tests no lo detectan
porque se conectan como dueños de las tablas, sin esa restricción.

La reserva es común a todas las opciones, así que fallan todas: justificar con un motivo y vincular a una recepción, a
una venta o a una retirada. Guardar sin esa reserva sí está permitido. Ninguna otra operación que reserva registros de
la misma forma tiene este problema.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Justificar un movimiento con un motivo (Priority: P1)

Una persona de la farmacia elige un motivo que encaja con la entrada o la salida, escribe una nota y guarda. El
movimiento sale de la lista de pendientes y queda explicado.

**Why this priority**: Sin esto no se puede cerrar ningún movimiento pendiente. Las bajas por rotura o caducidad no
llegan al registro de bajas, ni las altas de psicótropos al suyo.

**Independent Test**: Con los mismos permisos de base de datos que en producción, justificar una entrada y una salida
y comprobar que ambas dejan la lista y quedan en los registros que corresponden.

**Acceptance Scenarios**:

1. **Given** una salida sin justificar, **When** se elige «Rotura», se escribe una nota válida y se guarda, **Then** se
   guarda sin error, la salida deja la lista y aparece como baja en el registro.
2. **Given** una entrada sin justificar, **When** se elige «Revisión de inventario» con una nota válida y se guarda,
   **Then** se guarda sin error y la entrada deja la lista; si es de un psicótropo, consta como alta en su registro.
3. **Given** un movimiento ya justificado, **When** se envía una justificación nueva, **Then** la nueva sustituye a la
   anterior y las dos se conservan.

---

### User Story 2 - Vincular un movimiento a su registro en la app (Priority: P1)

En lugar de un motivo, la persona vincula la entrada o la salida a la recepción, la venta o las retiradas de las que
procede.

**Why this priority**: Falla por la misma causa. Explicar con un motivo una salida que ya consta como retirada contaría
la baja dos veces, así que el motivo no sirve como alternativa.

**Independent Test**: Con los mismos permisos que en producción, vincular un movimiento a cada tipo de registro y
comprobar que deja la lista.

**Acceptance Scenarios**:

1. **Given** una entrada y una recepción del mismo medicamento y día, **When** se vinculan, **Then** se guarda sin error
   y la entrada deja la lista.
2. **Given** una salida y una venta del mismo medicamento y día, **When** se vinculan, **Then** se guarda sin error y la
   salida deja la lista.
3. **Given** una salida y una o varias retiradas pendientes cuyas unidades cuadran, **When** se vinculan, **Then** se
   guarda sin error y esas unidades dejan de estar pendientes.
4. **Given** una retirada anulada cuyas unidades salieron y no han vuelto, **When** se vincula a ella una entrada
   posterior, **Then** se guarda sin error y la entrada deja la lista.

---

### Edge Cases

- Dos personas justifican el mismo movimiento a la vez: queda una sola justificación vigente; la segunda sustituye a la
  primera y ambas se conservan.
- Dos movimientos se vinculan a la vez a la misma retirada: nunca se reparten más unidades de las que faltan.
- El motivo no encaja con el sentido del movimiento, la nota es demasiado corta, el vínculo no corresponde o el
  movimiento no existe: se muestra el mensaje concreto de siempre, no el error genérico, y no se guarda nada.
- Falla el guardado a medias: no queda ni justificación ni rastro de auditoría parcial, y el movimiento sigue pendiente.
- Movimientos cuyo intento falló antes de la corrección: siguen pendientes y se pueden justificar con normalidad.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: El sistema MUST guardar la justificación con motivo de una entrada o de una salida con los permisos de
  base de datos que la app tiene en producción.
- **FR-002**: El sistema MUST guardar, con esos mismos permisos, el vínculo a una recepción, a una venta y a una o
  varias retiradas, incluidas las anuladas.
- **FR-003**: Los movimientos de Siweb360 y las justificaciones MUST seguir siendo registros de solo alta. La
  corrección MUST NOT dar a la app permiso para modificarlos o borrarlos.
- **FR-004**: Si dos personas justifican el mismo movimiento a la vez, el sistema MUST dejar exactamente una
  justificación vigente y conservar todas las guardadas.
- **FR-005**: Las validaciones y sus mensajes, la auditoría y el efecto en los registros de bajas y de psicótropos MUST
  quedar como están definidos en specs/011 y specs/018.
- **FR-006**: MUST existir una prueba automática que justifique y vincule movimientos con los permisos de producción, y
  que falle con el comportamiento actual.

### Key Entities

- **Movimiento de Siweb360**: entrada o salida de un medicamento leída de Siweb360. Nunca se modifica.
- **Justificación**: explicación de un movimiento, por motivo o por vínculo, con nota, autor y fecha. Se corrige
  añadiendo otra que la sustituye.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: El 100 % de las justificaciones válidas se guarda al primer intento, en las cuatro opciones (motivo,
  recepción, venta y retirada).
- **SC-002**: Ninguna justificación, válida o no, termina en el mensaje genérico «Se ha producido un error» por falta de
  permisos.
- **SC-003**: Tras dos justificaciones simultáneas del mismo movimiento, hay una sola vigente en el 100 % de los casos.
- **SC-004**: La app sigue sin poder modificar ni borrar movimientos ni justificaciones.

## Assumptions

- «Entry or exit» se refiere a las entradas y salidas de «Movimientos de Siweb360 sin justificar», la única pantalla
  con la acción de justificar.
- El entorno donde se vio el error usa el rol de base de datos restringido que describe la documentación de
  infraestructura. Se confirma buscando en el registro de la API un error de permisos sobre los movimientos de Siweb360.
- No hay datos que reparar: cada intento fallido se deshizo entero.
- Fuera de alcance: cambios en la pantalla, en los motivos o en las reglas de vinculación, y cualquier escritura de
  stock en Siweb360.
