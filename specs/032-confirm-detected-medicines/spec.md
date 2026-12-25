# Feature Specification: Confirmar o quitar los medicamentos detectados en una receta

**Feature Branch**: `032-confirm-detected-medicines`

**Created**: 2026-12-23

**Status**: Draft

**Input**: User description: "When the system detect more than 1 medicine it should allow the employee to confirm or remove that exist one or confirm or not that both are prescrivet because it may be the case where there is only one and the propietary want only that one or in the other hand that the sstem detects wrongly multiple medicines when it is only one"

## Contexto

Una receta puede llevar uno o varios medicamentos. Al leerla, la aplicación crea un apartado por cada medicamento que
cree haber encontrado. Comportamiento actual, según la lectura del código (2026-12-23):

1. En la revisión, la persona puede corregir los datos de cada medicamento, pero no quitar uno que sobra.
2. No hay forma de anotar que el propietario solo se lleva parte de lo recetado.
3. La receta solo queda dispensada cuando se han entregado todos sus medicamentos. Si sobra uno, o el propietario no lo
   quiere, se queda «dispensada en parte» para siempre.

Hay dos situaciones que se parecen en pantalla pero significan cosas distintas, y el registro debe distinguirlas:

| Situación                       | ¿Está en la receta? | Qué debe constar                                          |
| ------------------------------- | ------------------- | --------------------------------------------------------- |
| **No está en la receta**        | No                  | Error de lectura: se quita y no cuenta para nada          |
| **El propietario no lo quiere** | Sí                  | Recetado y no entregado: se conserva, pero no se dispensa |

## Clarifications

### Session 2026-12-25

- Q: Si el propietario no quiere un antimicrobiano recetado, ¿sigue contando para el plazo de validez de la receta? → A: Sí, se
  mantiene el plazo de 5 días. Confirmado por el farmacéutico garante.
- Q: Si el propietario no quiere un medicamento recetado, ¿hay que avisar al veterinario que lo recetó? → A: No, tampoco si es
  un antimicrobiano. Solo se le avisa cuando se sustituye por un medicamento de otro laboratorio, no por entregar menos.
- Q: ¿Deben «Marcado por» y «Quitado por» mostrar el nombre del empleado en vez del código de su cuenta? → A: Sí, en esos dos
  avisos. Si aún no se conoce el nombre, se muestra el código.
- Q: Si no se puede guardar el borrador de una revisión, ¿se avisa enseguida? → A: Sí, con el motivo, en cuanto falle un guardado
  automático. El aviso se quita cuando se vuelve a guardar.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Quitar un medicamento detectado por error (Priority: P1)

La receta lleva un solo medicamento, pero la aplicación ha leído dos: por ejemplo, ha tomado la posología o un texto
impreso como otro medicamento. Al revisar, la persona ve que se han detectado dos, compara con la imagen, confirma el
que está recetado e indica que el otro no está en la receta. Sigue adelante solo con el correcto.

**Why this priority**: Hoy no tiene salida: el medicamento inexistente impide completar la receta.

**Independent Test**: Con una receta de un medicamento en la que se detectan dos, quitar el sobrante, dispensar el otro
y comprobar que la receta queda dispensada por completo.

**Acceptance Scenarios**:

1. **Given** una receta con dos medicamentos detectados, **When** la persona abre la revisión, **Then** ve cuántos se
   han detectado y, en cada uno, puede indicar «Está en la receta» o «No está en la receta», sin ninguna opción marcada.
2. **Given** dos medicamentos detectados y uno sin responder, **When** la persona intenta continuar, **Then** no puede y
   se le indica cuál falta.
3. **Given** el medicamento 2 marcado como «No está en la receta», **When** la persona continúa, **Then** el resultado
   solo muestra el medicamento 1 y ningún aviso ni bloqueo se debe al medicamento 2.
4. **Given** esa receta, **When** se entrega completo el medicamento 1, **Then** la receta queda dispensada, no en parte.
5. **Given** un medicamento quitado por error, **When** la persona lo recupera con la receta aún sin cerrar, **Then**
   vuelve con los datos que tenía.

---

### User Story 2 - Confirmar que todos están recetados (Priority: P1)

La receta lleva de verdad dos medicamentos. La persona confirma los dos y continúa como hasta ahora.

**Why this priority**: Es el caso normal de una receta con varios medicamentos. La comprobación debe ser rápida, y es la
que garantiza que alguien ha mirado cada uno.

**Independent Test**: Con una receta de dos medicamentos bien leídos, confirmar ambos y comprobar que los dos se evalúan
y se pueden dispensar.

**Acceptance Scenarios**:

1. **Given** dos medicamentos detectados, **When** la persona confirma los dos, **Then** ambos se evalúan y se pueden
   dispensar por separado, como hoy.
2. **Given** un solo medicamento detectado, **When** la persona abre la revisión, **Then** no se le pide esta
   confirmación adicional.
3. **Given** una revisión con las respuestas ya guardadas, **When** la persona vuelve a abrirla, **Then** se conservan.

---

### User Story 3 - El propietario solo quiere uno de los recetados (Priority: P1)

La receta lleva dos medicamentos, pero el propietario solo se lleva uno. La persona marca el otro como «El propietario
no lo quiere», entrega el primero y la receta queda cerrada. Sigue constando que se recetaron dos y que uno no se
entregó por decisión del propietario.

**Why this priority**: Es la otra mitad de la petición. Si se resolviera quitando el medicamento, el registro diría que
nunca se recetó, y eso es falso.

**Independent Test**: Con una receta de dos medicamentos, marcar uno como no querido, entregar el otro y comprobar que la
receta queda cerrada y conserva los dos.

**Acceptance Scenarios**:

1. **Given** dos medicamentos confirmados como recetados, **When** la persona marca el segundo como «El propietario no lo
   quiere», **Then** sigue visible con esa indicación y no se ofrece dispensarlo, pedirlo ni sustituirlo.
2. **Given** ese segundo medicamento con un problema que solo le afecta a él (por ejemplo, sin existencias), **When** la
   persona dispensa el primero, **Then** ese problema no lo impide.
3. **Given** el primero entregado por completo, **When** se consulta la receta, **Then** consta como dispensada, con el
   segundo como «No entregado: el propietario no lo quiere», quién lo indicó y cuándo.
4. **Given** una receta ya entregada en parte cuyo medicamento pendiente tiene un pedido abierto, **When** el propietario
   dice que ya no lo quiere, **Then** la persona puede marcarlo, se le avisa antes de que la receta se cerrará y no podrá
   deshacerlo, el pedido se cancela y la receta queda cerrada.
5. **Given** un medicamento marcado así y la receta aún sin cerrar, **When** el propietario cambia de opinión, **Then**
   la persona puede deshacerlo y dispensarlo con las comprobaciones habituales.
6. **Given** una receta en papel, **When** la persona marca un medicamento como no querido, **Then** se le avisa de que
   la receta queda retenida al entregar el resto y no servirá para recogerlo más adelante.

---

### Edge Cases

- **Todos marcados como «No está en la receta»**: no se puede continuar. Debe quedar al menos uno.
- **El propietario no quiere ninguno**: no hay nada que dispensar. La receta no se retiene ni queda como dispensada.
- **El mismo medicamento leído dos veces** (dos páginas o dos fotos de la misma hoja): la persona confirma uno y quita el
  repetido. La aplicación no los une ni decide cuál sobra.
- **Los datos de un medicamento, repartidos en dos** (el nombre en uno, la cantidad en otro): la persona completa a mano
  el correcto, con los datos del otro todavía a la vista, y después quita el sobrante.
- **Medicamento ya entregado, entero o en parte**: no se puede quitar de la receta. Lo entregado solo se corrige anulando
  la entrega. Si se entregó una parte, el propietario puede renunciar al resto.
- **Se anula la entrega de una receta cerrada con otro medicamento no querido**: la receta se reabre, el no querido sigue
  marcado y se puede deshacer.
- **Se anula la entrega parcial de un medicamento cuyo resto no se quiso**: ese medicamento vuelve a quedar pendiente y la
  marca se retira, porque ya no se sabe qué parte quiere el propietario.
- **Se vuelve a leer la receta con otras fotos**: las respuestas anteriores no valen para los medicamentos nuevos y se
  piden otra vez.
- **Recetas revisadas antes de este cambio**: se conservan como están y se pueden seguir dispensando. En las que siguen
  abiertas, también en las entregadas en parte, se puede quitar un medicamento sobrante que no se haya entregado o usar
  «El propietario no lo quiere». Así se cierran las que hoy están atascadas.
- **Dos personas revisan la misma receta**: no se puede quitar un medicamento que otra persona acaba de entregar. A
  quien lo estaba quitando se le avisa enseguida de que su borrador no se guarda y por qué.

## Requirements _(mandatory)_

### Functional Requirements

**Confirmar lo detectado**

- **FR-001**: Cuando se detecte más de un medicamento, la revisión MUST indicar cuántos y pedir para cada uno una
  respuesta: «Está en la receta» o «No está en la receta».
- **FR-002**: Ninguna respuesta MUST venir marcada de antemano, aunque la lectura sea muy fiable.
- **FR-003**: El sistema MUST impedir dar por revisada la receta o dispensar mientras falte alguna respuesta, e indicar
  cuál. Esto incluye la dispensación con registro diferido. Guardar un borrador sí se permite, pero sus respuestas MUST
  NOT tener efecto sobre los medicamentos, los pedidos ni el estado de la receta hasta darla por revisada. Las recetas ya
  revisadas antes de este cambio quedan exentas mientras no se vuelvan a revisar.
- **FR-021**: Si falla el guardado automático de un borrador, por cualquier causa, el sistema MUST avisar enseguida con el
  motivo, sin perder lo escrito en la pantalla, y MUST quitar el aviso cuando se vuelva a guardar.
- **FR-004**: La imagen de la receta MUST poder consultarse mientras se responde.
- **FR-005**: Con un solo medicamento detectado, el sistema MUST NOT añadir ningún paso.

**Quitar lo que no está en la receta**

- **FR-006**: Un medicamento marcado como «No está en la receta» MUST quedar fuera de la evaluación, la dispensación, los
  pedidos, los registros y los informes, y MUST NOT impedir que la receta se complete.
- **FR-007**: El sistema MUST exigir al menos un medicamento confirmado como recetado.
- **FR-008**: La persona MUST poder recuperar un medicamento quitado, con sus datos, mientras la receta no esté cerrada.
- **FR-009**: El sistema MUST rechazar que se quite de la receta un medicamento con alguna entrega vigente.

**No entregar lo que el propietario no quiere**

- **FR-010**: La persona MUST poder marcar un medicamento recetado como «El propietario no lo quiere», con confirmación
  previa, tanto antes de la primera entrega como cuando esté pendiente de entrega.
- **FR-011**: Ese medicamento MUST seguir visible como recetado y no entregado, y MUST NOT poder dispensarse, pedirse ni
  sustituirse mientras esté marcado. Sus pedidos abiertos MUST cancelarse.
- **FR-012**: Los problemas que afecten solo a ese medicamento MUST NOT impedir dispensar los demás. Eso incluye los datos que falten solo en él. Las
  comprobaciones de la receta en su conjunto (validez, duplicados y datos obligatorios de la propia receta) MUST seguir
  teniéndolo en cuenta, porque está recetado: un antimicrobiano no querido mantiene el plazo de 5 días.
- **FR-013**: Una receta MUST quedar dispensada cuando se haya entregado al menos un medicamento y todos los recetados
  estén entregados por completo o marcados como no queridos.
- **FR-014**: La persona MUST poder deshacer la marca mientras la receta no esté cerrada. Si marcarlo va a cerrar la
  receta, el sistema MUST avisar antes de que no se podrá deshacer. El medicamento MUST volver a
  evaluarse antes de dispensarlo.
- **FR-015**: En recetas en papel, el sistema MUST avisar, antes de confirmar la marca, de que la receta retenida no
  servirá para recoger ese medicamento más adelante.

**Trazabilidad**

- **FR-016**: Cada respuesta, marca y cambio posterior MUST registrar quién, cuándo y sobre qué medicamento, sin datos
  personales del propietario.
- **FR-020**: Donde se muestre quién quitó un medicamento o lo marcó como no querido, el sistema MUST mostrar el nombre de la
  persona o, si aún no se conoce, el código de su cuenta. El registro permanente MUST seguir guardando el código.
- **FR-017**: El sistema MUST conservar lo que se leyó originalmente, incluidos los medicamentos quitados, y permitir
  distinguir un error de lectura de una renuncia del propietario.
- **FR-018**: Quitar un medicamento MUST NOT hacer que los datos, dudas o correcciones de otro se atribuyan al que no es.
- **FR-019**: Las reglas FR-003, FR-007, FR-009 y FR-011 MUST cumplirse siempre, no solo en la pantalla.

### Key Entities

- **Medicamento detectado**: lo que la lectura cree haber encontrado, con sus datos originales y la respuesta de la
  persona: sin responder, está en la receta o no está en la receta.
- **Medicamento recetado**: el confirmado como parte de la receta. Puede estar pendiente, entregado, pendiente de entrega
  o no querido por el propietario.
- **Decisión sobre un medicamento**: respuesta o marca, persona, fecha y hora. Los cambios se añaden; no borran la
  decisión anterior.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: El 100 % de las recetas con más de un medicamento detectado que se revisen desde este cambio tienen una
  respuesta por medicamento antes de la primera entrega.
- **SC-002**: Ninguna receta queda «dispensada en parte» por un medicamento detectado por error o que el propietario no
  quiere, una vez marcado.
- **SC-003**: Una persona quita un medicamento sobrante o confirma dos correctos en menos de 15 segundos desde que ha
  comprobado la imagen.
- **SC-004**: En toda receta con medicamentos no entregados se puede saber, sin preguntar a nadie, si fue un error de
  lectura o una decisión del propietario, y quién lo anotó.
- **SC-005**: Las recetas con un solo medicamento detectado se revisan con los mismos pasos que hoy.

## Assumptions

- «Propietary» es el propietario del animal (el titular de la receta) o quien la recoge en su nombre.
- Puede responder y marcar cualquier persona que hoy pueda revisar y dispensar recetas. No hace falta aprobación de la
  veterinaria responsable ni escribir un motivo.
- Que el propietario renuncie a un medicamento recetado, entero o en parte, no exige avisar al veterinario que lo recetó,
  tampoco si es un antimicrobiano. El aviso al veterinario es solo para la sustitución por otro laboratorio, que no cambia.
- Un antimicrobiano no querido sigue contando para el plazo de validez de la receta (FR-012). Criterio confirmado por el
  farmacéutico garante.
- «No lo quiere» se aplica al medicamento entero o a lo que falte por entregar. Si el propietario quiere menos envases de
  los recetados, se entregan esos y se marca el resto.
- La receta en papel admite una sola dispensación (SPEC §4.3), de ahí el aviso de FR-015.
- `specs/024-find-awaiting-order-prescriptions`, aún sin integrar en `main`, define «Ya no se espera», que deja de esperar
  un pedido sin cerrar el medicamento. Reparto acordado al planificar: si la receta ya está retenida (entregada en parte),
  se usa «El propietario no lo quiere»; si no se ha entregado nada, se mantiene «Ya no se espera».

**Fuera de alcance**

- Mejorar la lectura para que detecte menos medicamentos de más.
- Añadir a mano un medicamento que la lectura no ha detectado.
- Unir automáticamente dos medicamentos detectados en uno.
- El alta manual de recetas, donde no hay lectura automática que confirmar.
