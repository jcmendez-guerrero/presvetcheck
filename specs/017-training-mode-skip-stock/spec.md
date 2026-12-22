# Feature Specification: El modo formación valora la entrega en su fecha original

**Feature Branch**: `017-training-mode-skip-stock`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "The formation mode still requires the lots and the availability to exist when it should go directly to reconcile the movements of the tickets instead"

## Contexto

En este documento, **modo formación** y **modo retrospectivo** son lo mismo (`modo=retrospectivo` con fecha
original). **Entrega pasada** agrupa el modo formación y el alta manual.

El modo formación (modo retrospectivo, `specs/004-multi-rx-ticket-training-mode`, decisión D-14) sirve para practicar el
flujo completo con recetas que **ya se dispensaron y se cobraron** en el TPV días o semanas antes. En ese momento el
envase ya salió del almacén, así que las existencias de hoy no dicen nada sobre aquella entrega.

Hoy, sin embargo, la evaluación de la línea en modo formación sigue consultando las **existencias actuales** y los
**lotes disponibles hoy**:

- si el producto ya no tiene existencias, la línea queda en «Pendiente de stock» y no se puede dispensar;
- se propone un «lote recomendado» según existencias actuales y, si el lote entregado es otro, se exige un motivo;
- en sustituciones se vuelve a leer el stock actual del sustituto;
- la validez de la receta se calcula con la fecha de hoy, así que una receta que era válida el día de la entrega (por
  ejemplo, un antibiótico con plazo corto) aparece caducada y bloquea.

El alta manual de recetas (`specs/011-manual-prescription-entry`) ya resolvió este mismo problema: allí la entrega ya
ocurrió, el stock de hoy no cuenta, la validez se valora en la fecha de la entrega y la comprobación real es la
conciliación con los tickets de la fecha original. El modo formación debe comportarse igual en lo que respecta a
existencias, lotes y validez: **valorar la receta en la fecha original y validar contra los movimientos de venta y los
tickets de esa fecha**, no contra el almacén ni el calendario de hoy.

## Clarifications

### Session 2026-12-16

- Q: ¿Se incluye la validez de la receta en la fecha original? → A: Sí, en esta misma funcionalidad.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Dispensar en modo formación un producto ya agotado (Priority: P1)

Una persona en formación abre una receta de hace dos semanas, activa «Modo formación» e indica la fecha original. El
producto se vendió ese día y hoy ya no queda ninguna unidad en el almacén. La aplicación no le bloquea por falta de
existencias: comprueba que ese día hubo una venta del producto, le deja registrar el envase que se entregó y, al
completar el registro, lo concilia con el ticket de esa fecha.

**Why this priority**: Es el caso habitual en formación (el envase ya salió del almacén) y hoy impide completar el flujo,
que es justo lo que el modo existe para practicar.

**Independent Test**: Con un producto sin existencias hoy y con una venta registrada en la fecha original, completar una
dispensación en modo formación y comprobar que no aparece «Pendiente de stock», que el registro queda marcado como
retrospectivo con su fecha original y que se concilia con el ticket de ese día.

**Acceptance Scenarios**:

1. **Given** modo formación activo con fecha original 2026-12-01 y un producto con 0 unidades hoy que tuvo una venta de
   2 envases el 2026-12-01, **When** se evalúa la línea, **Then** la decisión no es «Pendiente de stock» y se permite
   dispensar.
2. **Given** el mismo caso, **When** se registra la dispensación de 2 envases, **Then** el registro queda con modo
   retrospectivo y fecha original 2026-12-01, y la conciliación lo empareja con el ticket de ese día.
3. **Given** modo formación activo y un producto sin ninguna venta en la fecha original, **When** se registra la
   dispensación, **Then** se muestra el aviso existente «sin movimiento de venta ese día», que se puede forzar con
   justificación y queda en la auditoría (comportamiento actual, sin cambios).

---

### User Story 2 - Registrar el lote entregado sin lote recomendado (Priority: P1)

En modo formación, la persona escanea o escribe el lote y la caducidad del envase que se entregó aquel día. La aplicación
no le propone un «lote recomendado» calculado con las existencias de hoy ni le pide motivo por entregar «otro» lote,
porque el lote entregado es un hecho pasado, no una elección.

**Why this priority**: Sin esto, cada dispensación en formación pide un motivo artificial o bloquea cuando el lote ya no
existe en el almacén.

**Independent Test**: En modo formación, registrar un envase con un lote que no existe hoy en el almacén y comprobar que
no se exige motivo de lote distinto y que la caducidad se valora en la fecha original.

**Acceptance Scenarios**:

1. **Given** modo formación activo, **When** se abre la pantalla de dispensación, **Then** no se muestra lote
   recomendado y se indica que se registre el lote y la caducidad del envase entregado.
2. **Given** modo formación activo y un lote que hoy no figura en el almacén, **When** se registra el envase, **Then** no
   se exige motivo de lote distinto y la dispensación se guarda con ese lote.
3. **Given** modo formación con fecha original 2026-12-01 y un envase que caducó el 2026-12-10, **When** se registra,
   **Then** la caducidad se valora el 2026-12-01 (válido entonces) y no se bloquea por estar caducado hoy.

---

### User Story 3 - Sustitución y venta sin receta en modo formación sin consultar el almacén actual (Priority: P2)

Cuando la dispensación original fue una sustitución, la persona en formación registra la sustitución igual que en vivo
(consentimiento, aviso), pero la aplicación no consulta las existencias actuales del sustituto para proponer lote ni para
decidir si se puede dispensar.

**Why this priority**: Menos frecuente que la dispensación directa, pero hoy falla por la misma causa.

**Independent Test**: Completar en modo formación una sustitución cuyo sustituto no tiene existencias hoy y comprobar que
se registra y se concilia con el ticket de la fecha original.

**Acceptance Scenarios**:

1. **Given** modo formación activo y un sustituto sin existencias hoy, **When** se dispensa la sustitución ya aprobada,
   **Then** se registra sin bloqueo por existencias y sin lote recomendado.
2. **Given** modo formación activo y una venta sin receta (presencial u online) de un producto sin existencias hoy,
   **When** se registra con un lote que no está hoy en el almacén, **Then** se registra sin bloqueo por existencias, sin
   lote recomendado y sin motivo de lote distinto.

---

### User Story 4 - Validez de la receta en la fecha original (Priority: P1)

En modo formación, la aplicación comprueba si la receta era válida **el día de la entrega**, no hoy. Una receta que
estaba en plazo ese día se puede practicar aunque hoy ya esté caducada; una que ya estaba caducada ese día sigue
bloqueando.

**Why this priority**: Las recetas de plazo corto (antibióticos, 10 días) de hace dos semanas salen caducadas hoy y
bloquean el flujo antes de llegar a existencias y lotes; sin esto, US1–US3 no se pueden practicar con ellas.

**Independent Test**: Con una receta emitida el 2026-11-28 de plazo 10 días y fecha original 2026-12-01, completar una
dispensación en modo formación el 2026-12-16 y comprobar que no aparece «Receta caducada».

**Acceptance Scenarios**:

1. **Given** una receta de plazo 10 días emitida el 2026-11-28 y modo formación con fecha original 2026-12-01, **When**
   se evalúa hoy (2026-12-16), **Then** la receta se considera válida y no aparece «Receta caducada».
2. **Given** la misma receta con fecha original 2026-12-12, **When** se evalúa, **Then** aparece «Receta caducada» y
   bloquea como hoy (ya estaba caducada el día de la entrega).
3. **Given** modo formación activo, **When** se confirma la receta en la revisión, **Then** el aviso inmediato de
   validez usa también la fecha original.
4. **Given** una receta con varias líneas y la primera ya dispensada en modo formación con fecha original 2026-12-01,
   **When** se dispensa la segunda línea, **Then** la validez se sigue valorando desde el 2026-12-01, no desde el día en
   que se registró la primera.

---

### Edge Cases

- **Producto sin relación con un artículo del TPV**: en formación no se bloquea por «sin relación»; la conciliación con
  el ticket lo dejará como discrepancia para revisar, como en el alta manual.
- **Modo formación desactivado** (`RETROSPECTIVE_DISPENSATION_MODE=disabled`): sin cambios; el modo no está disponible y
  la API lo rechaza con `MODO_RETROSPECTIVO_DESHABILITADO`.
- **Dispensación en vivo**: sin cambios; sigue usando existencias actuales, lote recomendado y motivo de lote distinto.
- **Bloqueos de la receta** (receta caducada en la fecha original, receta ya dispensada, etc.): siguen bloqueando
  igual que en vivo (los defectos de forma, como «Receta caducada», solo pasan forzados con motivo; los duros nunca);
  este cambio solo mueve la fecha con la que se valoran, no los convierte en avisos.
- **Sustitución en modo formación**: se registra una sustitución que ya esté aprobada (creada cuando la receta estaba
  en vivo). Iniciar una sustitución nueva sobre una receta en modo formación no es posible: la evaluación ya no
  depende del stock, así que la línea no llega a «Sustituir». Queda fuera de esta funcionalidad.
- **Fecha original anterior a la emisión de la receta o posterior a hoy**: se rechaza con «fecha original no válida»
  antes de evaluar nada. Hoy solo se comprueba en el alta manual; sin esta comprobación, elegir una fecha anterior a la
  emisión haría pasar por válida una receta caducada (FR-012).
- **Más envases que los vendidos ese día**: el aviso de movimientos de venta existente lo señala; la conciliación lo
  marca como discrepancia.
- **Ticket de la fecha original ya conciliado con otra dispensación**: la conciliación lo detecta como hoy (sin cambios).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: En modo formación, la evaluación de cada línea MUST NOT depender de las existencias actuales del almacén;
  la falta de existencias hoy no puede producir «Pendiente de stock» ni impedir la dispensación.
- **FR-002**: En modo formación, el sistema MUST NOT proponer lote recomendado ni exigir motivo de lote distinto, tampoco
  en sustituciones ni en cambios de formato. _Sustituido en parte por specs/021_: sí se propone, para confirmar, el lote
  que consta en las ventas de la fecha original; nunca uno según las existencias actuales.
- **FR-003**: En modo formación, el sistema MUST seguir exigiendo el lote del envase entregado, y guardar la caducidad
  cuando el envase la tenga (las mismas reglas que en vivo), para la trazabilidad del registro de la dispensación.
- **FR-004**: En modo formación, la caducidad del envase MUST valorarse en la fecha original, no en la fecha de hoy.
- **FR-005**: En modo formación, la comprobación de existencias MUST sustituirse por la comprobación de movimientos de
  venta de la fecha original que ya existe (aviso forzable `SIN_MOVIMIENTO_STOCK_RETROSPECTIVO`, con su evidencia).
- **FR-006**: Las dispensaciones en modo formación MUST conciliarse con los tickets de su fecha original, igual que hoy.
- **FR-007**: Estas reglas MUST aplicarse en el servidor, no solo en la pantalla: una petición en modo formación nunca
  consulta existencias actuales para decidir, aunque la pantalla no lo envíe bien.
- **FR-008**: El comportamiento en vivo y el del alta manual MUST NOT cambiar, salvo dos ajustes del alta manual que
  comparte la lógica de entrega pasada: la pantalla ya no muestra «(entregado)» como lote recomendado ni pide un motivo
  de lote distinto que la API ignoraba, y una sustitución que no es de la línea se rechaza en lugar de ignorarse.
- **FR-009**: La pantalla de dispensación en modo formación MUST explicar en español claro que se registra el envase que
  se entregó en la fecha original y que se comprobará contra los tickets de ese día.
- **FR-010**: En modo formación, la validez de la receta MUST valorarse en la fecha original, tanto en la evaluación
  como en el aviso inmediato de la revisión.
- **FR-011**: En modo formación, la fecha de primera dispensación que se guarda en la receta MUST ser la fecha original
  (la más antigua si hay varias), para que las líneas siguientes se valoren desde el día real de la entrega.
- **FR-012**: En modo formación, la fecha original MUST estar entre la fecha de emisión de la receta y hoy (en la venta
  sin receta, no posterior a hoy); si no, la API MUST rechazar la petición con `FECHA_ORIGINAL_INVALIDA` antes de
  evaluar. Aplica a la dispensación con y sin receta, a la evaluación en modo formación y al aviso de validez de la
  revisión. Elegir la fecha original nunca puede evitar un bloqueo que en esa fecha existía (ni los forzables, que
  siguen exigiendo forzado con motivo, ni los duros).

### Key Entities

- **Dispensación** (sin cambios de estructura): sigue marcada como retrospectiva con su fecha original; el lote
  recomendado y el motivo de lote distinto quedan vacíos en modo formación.
- **Evidencia de movimientos retrospectivos** (existente): sigue siendo la prueba de que hubo venta ese día.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: El 100 % de las dispensaciones en modo formación de productos sin existencias hoy se pueden completar (cero
  «Pendiente de stock» en formación), comprobado por los casos de prueba de US1.
- **SC-002**: Ninguna dispensación en modo formación pide motivo de lote distinto.
- **SC-003**: Las dispensaciones en modo formación con venta en la fecha original se emparejan con su ticket en la
  conciliación de ese día igual que antes del cambio.
- **SC-004**: Ningún cambio observable en dispensaciones en vivo ni en altas manuales, salvo los dos ajustes de FR-008
  (sus pruebas actuales siguen pasando sin modificarse).
- **SC-005**: Ninguna receta en plazo en su fecha original aparece como caducada en modo formación, y ninguna fuera de
  plazo en esa fecha deja de bloquear (casos de prueba de US4 y de la fecha original no válida).

## Assumptions

- «Modo formación» es el modo retrospectivo de `specs/004` (`modo=retrospectivo` con fecha original), no el alta manual
  de `specs/011`, que ya funciona así.
- El lote sigue siendo obligatorio y la caducidad se guarda cuando el envase la tiene, igual que en vivo: la trazabilidad
  del registro de salidas lo exige aunque la entrega sea pasada.
- Se reutiliza el mismo tratamiento que ya tiene el alta manual para las existencias (la entrega ya ocurrió y el TPV ya
  descontó el stock); no se introduce un mecanismo nuevo.
- Los defectos del envase que no son de existencias o lote (por ejemplo, código nacional distinto) siguen tratándose como
  en el modo formación actual; este cambio no los convierte en avisos como hace el alta manual.
- No se escribe nada en Siweb360: el modo formación nunca genera movimientos de stock.
