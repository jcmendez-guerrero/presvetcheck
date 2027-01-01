# Feature Specification: Consulta justificada del DNI completo

**Feature Branch**: `claude/youthful-boyd-6721e8`

**Created**: 2026-12-19

**Status**: En desarrollo (hecho; falta la validación de protección de datos y la prueba del doble factor con una sesión real)

**Input**: User description: "There should be a controlled way to be able to unmask the DNI if there is a legal
requirement for that"

## Contexto

La app guarda el DNI o NIE cifrado y lo enseña enmascarado (`****5678Z`) en los registros y en sus exportaciones. Cuando
hay una obligación legal de darlo completo (por ejemplo, un requerimiento de la inspección), la situación de hoy es esta:

| Dónde está el DNI | Qué pasa hoy |
| --- | --- |
| Propietario en el registro de salidas (recetas, ventas online, salidas importadas) | Enmascarado. Existe una exportación con el DNI completo solo para administración con doble factor, que deja rastro, pero **no pide ningún motivo** y **no hay botón en la app** para usarla |
| Persona que retira un psicótropo | Se exige y se guarda al dispensar, pero **nadie puede consultarlo** después: no sale en ninguna pantalla ni exportación |
| Titular en la ficha de una receta ya guardada | Se ve **completo y sin rastro** para cualquier persona con acceso a las recetas |

Esta feature añade una única vía para ver o exportar el DNI completo: solo para quien está autorizado, con motivo legal
y referencia obligatorios, limitada a lo que se necesita y con un rastro que se puede revisar.

## Clarifications

### Session 2026-12-19

- Q: ¿Qué se hace con el DNI completo que hoy ve cualquier empleado en la ficha de una receta guardada? → A: Se enmascara
  en cuanto la receta se ha dispensado. Antes se puede escribir y corregir; después, solo se ve completo por la vía
  controlada.
  **Sustituido en parte por `specs/038`: con el registro pendiente se ve completo.**

### Session 2026-12-20

- Q: ¿Qué pasa si un DNI acaba en un texto del rastro o en un registro técnico? → A: Se tapa siempre, además de
  rechazarse en el formulario.
- Q: ¿Qué documentos se admiten? → A: DNI y NIE, con su letra comprobada, u otro (pasaporte o documento de otro país).
- Q: ¿Dónde se guarda el nombre de quien consulta un DNI, para enseñarlo en «Consultas de DNI»? → A: En el registro de
  usuarios de la app, fuera del apunte, y se actualiza con cada consulta, exportación o intento denegado.

### Session 2026-12-23

- Q: ¿Qué motivos faltan en la lista inicial? → A: La rectificación, junto al acceso de la persona titular, y la alerta
  sanitaria o retirada urgente de un lote. Quién accede no cambia: administración con doble factor.

En esta especificación, «DNI» incluye el NIE y cualquier otro documento de identidad guardado en su lugar.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ver el DNI completo de una salida por un motivo legal (Priority: P1)

La inspección pide identificar a la persona que retiró un psicótropo. Una persona de administración busca esa salida en
Registros, pulsa «Ver DNI completo», elige el motivo legal, escribe la referencia del requerimiento y confirma. La app
le enseña el DNI completo de esa salida durante un rato corto y lo vuelve a enmascarar.

**Why this priority**: es la necesidad de fondo y hoy no tiene solución para los psicótropos, donde la identidad se
recoge precisamente para poder acreditarla.

**Independent Test**: con una salida de psicótropo que tiene anotado el DNI de quien lo retiró, consultarlo con motivo y
referencia; comprobar que se ve completo, que vuelve a enmascararse solo y que queda un apunte en el rastro sin el DNI.

**Acceptance Scenarios**:

1. **Given** una persona de administración con doble factor y una salida con DNI, **When** indica motivo y referencia y
   confirma, **Then** ve el DNI completo de esa salida y solo de esa.
2. **Given** una salida de psicótropo con propietario y con otra persona que la retiró, **When** se consulta, **Then**
   la app distingue los dos DNI y de quién es cada uno.
3. **Given** el formulario sin motivo o sin referencia, **When** intenta confirmar, **Then** la app no enseña el DNI y
   dice qué falta.
4. **Given** una persona con rol de empleado o de veterinaria responsable, **When** abre la misma salida, **Then** no se
   le ofrece la opción, y si la pide por otra vía se le deniega.
5. **Given** una persona de administración sin doble factor en su sesión, **When** lo intenta, **Then** se le deniega y
   se le explica que debe entrar con doble factor.
6. **Given** un DNI visible, **When** pasan 2 minutos o la persona cierra o cambia de pantalla, **Then** vuelve a estar
   enmascarado y para verlo otra vez hace falta una consulta nueva.
7. **Given** una receta ya dispensada con DNI del titular, **When** cualquier persona abre su ficha, **Then** lo ve
   enmascarado; si la receta aún no se ha dispensado, lo ve completo y puede corregirlo.
   **Sustituido en parte por `specs/038`: con el registro pendiente se ve completo.**
8. **Given** una receta ya dispensada, **When** alguien completa otros datos del registro y guarda sin tocar el DNI,
   **Then** el DNI original se conserva entero.

---

### User Story 2 - Exportar los DNI que pide un requerimiento (Priority: P2)

La autoridad pide las salidas de un medicamento en unas fechas con la identidad de los clientes. Administración acota el
periodo y, si procede, el medicamento y el lote; indica motivo y referencia; la app le dice cuántas salidas y cuántos
DNI va a incluir y, tras confirmar, descarga el fichero.

**Why this priority**: evita consultar las salidas de una en una y cierra la exportación actual, que entrega los DNI sin
pedir el motivo.

**Independent Test**: con salidas de dos medicamentos en el mismo periodo, exportar solo uno y comprobar que el fichero
contiene únicamente sus DNI completos y que el rastro guarda motivo, referencia, filtros y número de DNI.

**Acceptance Scenarios**:

1. **Given** un periodo y un medicamento, **When** pide la exportación, **Then** antes de descargar ve el número de
   salidas y de DNI afectados y puede cancelar sin que se entregue nada.
2. **Given** la confirmación, **When** se descarga el fichero, **Then** lleva los DNI completos solo de las salidas que
   cumplen los filtros, y los de quien retiró un psicótropo en una columna propia.
3. **Given** un intento de obtener la exportación con DNI completo sin motivo o sin referencia, **When** se pide por
   cualquier vía, **Then** se deniega.
4. **Given** una exportación normal de Registros, **When** la descarga cualquier rol, **Then** el DNI sigue enmascarado
   y las columnas no cambian.

---

### User Story 3 - Revisar quién ha visto DNI completos y por qué (Priority: P3)

Quien responde de la protección de datos necesita acreditar que cada consulta estuvo justificada. Abre «Consultas de
DNI», filtra por fechas y ve quién, cuándo, con qué motivo y referencia, y sobre qué.

**Why this priority**: el rastro existe desde la primera historia; esta lo hace revisable sin ayuda técnica.

**Independent Test**: hacer una consulta y una exportación, y comprobar que aparecen las dos con todos sus datos y sin
ningún DNI.

**Acceptance Scenarios**:

1. **Given** consultas y exportaciones previas, **When** se abre la lista, **Then** cada una muestra persona, fecha y
   hora, motivo, referencia, destinatario, alcance y número de DNI, sin ningún DNI, ni siquiera enmascarado.
2. **Given** la lista, **When** alguien intenta cambiar o borrar un apunte, **Then** no es posible.
3. **Given** una semana con consultas, **When** se genera el reporte semanal, **Then** indica cuántas hubo.

### Edge Cases

- **La salida no tiene DNI** (es opcional en la venta presencial): no se ofrece la consulta y la exportación deja la
  celda vacía.
- **El dato ya se eliminó por el plazo de 5 años**: la app dice que ya no se conserva. Esta vía no alarga el plazo.
- **La salida está anulada**: se puede consultar igual, porque sigue en el registro. La ficha de su receta sigue
  enmascarada.
- **Receta dispensada en parte**: cuenta como dispensada desde la primera entrega.
- **No se puede guardar el apunte en el rastro**: no se enseña ni se descarga nada.
- **Alguien escribe un DNI en la referencia u otro texto del formulario**: la app no lo acepta y pide quitarlo, para que
  el rastro no contenga datos personales.
- **El DNI guardado no se puede leer** (dato dañado): se avisa del problema sin mostrar contenido parcial.
- **La exportación no encuentra ninguna salida con DNI**: se avisa y no se genera fichero.
- **La persona ha cambiado de nombre**: todos sus apuntes, también los antiguos, se enseñan con el nombre actual.
- **Se interrumpe la descarga**: el apunte queda; repetirla es una exportación nueva con su apunte.

## Requirements *(mandatory)*

### Functional Requirements

**Quién y con qué justificación**

- **FR-001**: Solo el rol de administración con doble factor en su sesión MUST poder ver o exportar un DNI completo por
  esta vía. La comprobación MUST hacerse en el servidor, no solo en la pantalla.
- **FR-002**: Cada consulta o exportación MUST exigir un motivo legal de una lista cerrada, una referencia (número de
  expediente, oficio o solicitud) y el organismo o destinatario al que se entrega el dato.
- **FR-003**: La lista inicial de motivos MUST ser: requerimiento de la inspección o autoridad sanitaria, requerimiento
  judicial o policial, solicitud de acceso o rectificación de la propia persona titular del dato, alerta sanitaria o
  retirada urgente de un lote, y otra obligación legal. «Otra obligación legal» MUST exigir además una explicación.
- **FR-004**: La lista de motivos MUST mantenerse con las reglas versionadas del proyecto, y cada apunte MUST conservar
  la versión con la que se hizo.
- **FR-005**: Los textos del formulario MUST rechazarse si contienen un DNI o NIE, y el formulario MUST pedir que no se
  escriban nombres ni otros datos personales. Se reconocen también pegados a una palabra o con separadores poco
  habituales (`DNI12345678Z`, `1234 5678 Z`). Un pasaporte o un nombre no se pueden reconocer.
- **FR-005a**: Al vender online o entregar un psicótropo MUST poder indicarse si el documento es DNI, NIE u otro. DNI y
  NIE MUST tener la letra correcta; de otro documento solo se comprueba la forma (5 a 20 letras y cifras, con alguna
  cifra). Un DNI o NIE con la letra mal MUST NOT aceptarse como otro documento.

**Qué se enseña**

- **FR-006**: La consulta individual MUST limitarse a una salida y MUST indicar de quién es cada DNI: propietario o
  persona que retiró el psicótropo.
- **FR-007**: El DNI completo MUST volver a enmascararse a los 2 minutos, y al cerrar o cambiar de pantalla.
- **FR-008**: La vía MUST cubrir el DNI de recetas, ventas sin receta, ventas online, altas manuales, salidas importadas
  y personas que retiran psicótropos.
- **FR-009**: La exportación MUST exigir un periodo, MUST permitir acotar por medicamento y lote, y MUST mostrar el
  número de salidas y de DNI antes de confirmar.
- **FR-010**: La exportación con DNI completo que existe hoy MUST quedar sujeta a estas mismas condiciones. MUST NOT
  quedar ninguna forma de exportar un DNI completo sin motivo y referencia.
- **FR-011**: La app MUST NOT conservar una copia del fichero exportado.
- **FR-012**: El resto de pantallas, exportaciones, reportes y el asistente de consultas MUST seguir sin mostrar nunca
  el DNI completo por esta feature.
- **FR-013**: Desde la primera dispensación de una receta, su ficha MUST enseñar el DNI del titular enmascarado a todos los
  roles, y el DNI completo MUST NOT entregarse a la pantalla. Antes de dispensar se ve completo, para poder comprobarlo y
  corregirlo.
  **Sustituido en parte por `specs/038`: con el registro pendiente se ve completo.**
- **FR-013a**: Al completar el registro después de dispensar, MUST poder escribirse el DNI si falta o sustituirse por otro
  entero. Guardar sin tocarlo MUST conservar el DNI original: el valor enmascarado MUST NOT guardarse nunca como DNI.

**Rastro**

- **FR-014**: El apunte MUST guardarse antes de entregar el dato. Si no se puede guardar, MUST NOT entregarse nada.
- **FR-015**: El apunte MUST recoger persona, fecha y hora, motivo, referencia, destinatario, explicación si la hay,
  alcance (salida, o periodo y filtros) y número de DNI. MUST NOT contener ningún DNI, ni completo ni enmascarado.
- **FR-015a**: El apunte MUST identificar a la persona solo por su identificador de usuario. Su nombre MUST guardarse
  aparte, donde se pueda corregir o borrar, y actualizarse con cada consulta, exportación o intento denegado.
- **FR-016**: Los intentos denegados por rol o por falta de doble factor MUST quedar también en el rastro, aunque el
  formulario esté mal rellenado. Se refiere a ver o exportar, no a abrir la lista de motivos o de consultas.
- **FR-017**: Los apuntes MUST NOT poder modificarse ni borrarse. Por eso, cualquier DNI o NIE reconocible en sus textos
  libres MUST taparse antes de guardarlos, en este rastro y en el resto de la auditoría.
- **FR-018**: Administración y la veterinaria responsable MUST poder ver la lista de consultas y filtrarla por fechas.
  La lista MUST enseñar el nombre actual de la persona o, si no consta, su identificador.
- **FR-019**: El reporte semanal MUST indicar cuántas consultas y exportaciones con DNI completo hubo.
- **FR-020**: El DNI completo MUST NOT aparecer en registros técnicos, mensajes de error, telemetría ni direcciones de
  página. Los registros técnicos MUST tapar cualquier DNI o NIE reconocible antes de escribirse.

### Key Entities

- **Consulta de DNI**: cada acceso o exportación. Persona, momento, resultado (concedida o denegada), motivo y versión
  de la lista, referencia, destinatario, explicación, alcance y número de DNI. No contiene ningún DNI.
- **Motivo legal**: opción de la lista cerrada que justifica la consulta; indica si exige explicación.
- **Salida del registro**: la dispensación ya existente (propia o importada). Puede tener DNI del propietario, de quien
  retira, ambos o ninguno. Esta feature no la modifica.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Una persona autorizada obtiene el DNI completo de una salida localizada en menos de 1 minuto.
- **SC-002**: El 100 % de los DNI completos entregados por esta vía tiene un apunte con persona, fecha, motivo,
  referencia y destinatario.
- **SC-003**: Ninguna persona sin el rol y el doble factor obtiene un DNI completo por esta vía en ninguna de las pruebas
  de acceso.
- **SC-004**: Ningún apunte, reporte, mensaje de error ni registro técnico contiene un DNI.
- **SC-005**: Se puede responder a un requerimiento sobre los psicótropos dispensados en un mes sin ayuda técnica y en
  menos de 10 minutos.
- **SC-006**: Las exportaciones normales de Registros dan el mismo resultado que antes del cambio.
- **SC-007**: En ninguna ficha de receta ya dispensada se puede obtener el DNI completo del titular, con ningún rol,
  salvo en la imagen original (ver «Fuera de alcance»).
  **Sustituido en parte por `specs/038`: con el registro pendiente se ve completo.**

## Assumptions

- **Quién**: se mantiene la decisión ya aplicada en la app (administración con doble factor). El farmacéutico garante no
  usa la app (DUDA-28), aunque `SPEC.md` §4.7 aún lo cite como la excepción; hay que corregir esa frase.
- **Sin segunda aprobación**: basta una persona autorizada, con rastro revisable. Pedir la aprobación de otra persona
  bloquearía un requerimiento urgente en un equipo pequeño.
- **La app no valora si el requerimiento es válido**: lo comprueba la persona antes de consultar. La app exige y guarda
  la justificación, pero no es asesoramiento jurídico.
- **Los motivos son una propuesta**: debe validarlos quien lleva la protección de datos antes de usarlos en producción.
- **Conservación del rastro**: los apuntes no se borran a los 5 años. No llevan ningún DNI, pero un nombre escrito a mano
  no se detecta: quien lleva la protección de datos debe decidir si es aceptable o si necesitan un plazo.
- **El tipo de documento no se guarda**: solo sirve para comprobarlo al escribirlo.
- **Los 2 minutos** son un valor propuesto, suficiente para copiar un número.
- **El fichero descargado** queda bajo la responsabilidad de quien lo descarga; la app no puede controlarlo después.

### Fuera de alcance

- Ver completos otros datos del propietario (nombre, móvil, dirección): siguen como hoy.
- Enviar el dato a la autoridad desde la app.
- Adjuntar el documento del requerimiento: basta su referencia.
- Ocultar el DNI en la imagen de la receta: es el documento original y se consulta como hasta ahora.
- Buscar salidas a partir de un DNI.

### Dependencias

- Registrar la finalidad «entrega del DNI por obligación legal» en el Registro de Actividades de Tratamiento antes de
  usarlo en producción.
- `specs/020` cambia la tabla de Registros, donde va el botón de la primera historia: conviene partir de ese cambio.
