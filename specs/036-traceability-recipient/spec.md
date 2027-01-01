# Feature Specification: Persona destinataria en la trazabilidad por lote

**Feature Branch**: `claude/gifted-vaughan-b607b1`

**Created**: 2026-12-29

**Status**: Draft

**Input**: User description: "la trazabilidad tiene que incluir la persona destinataria, para poder identificar el usuario
en case de retirada de algún lote, esta información es necesaria y no va en contra de RGPD dado que es necesario para
cumplir la normativa sanitaria"

## Contexto

La página «Trazabilidad» (specs/022) enseña de qué proveedor vino un lote y a qué tipo de salida fue, pero no **a quién**
se entregó. Si se retira un lote, hoy hay que abrir las recetas una a una para saber a quién avisar.

La historia 4 de specs/022 ya preveía una lista de contactos aparte, con un motivo obligatorio. No se llegó a construir.
Esta especificación la **sustituye**: la persona destinataria pasa a formar parte del recorrido del lote.

### Qué respalda la normativa

Según la guía del proyecto (`docs/ref/guia-receta-veterinaria.md`, §10.1, sobre el RD 666/2023), el registro de salidas
debe estar disponible 5 años y recoger lo siguiente sobre el destinatario:

| Tipo de salida                     | Datos del destinatario que pide el registro |
| ---------------------------------- | ------------------------------------------- |
| Con receta, animales de compañía   | Razón social y dirección del destinatario   |
| Con receta, animales de producción | Código REGA de la explotación               |
| Sin receta, venta online           | Datos del comprador y dirección de entrega  |
| Sin receta, en la tienda           | Ninguno: la guía no lo menciona             |

Tratar estos datos es, por tanto, compatible con la protección de datos en los tres primeros casos. Eso no elimina las
demás obligaciones: enseñar solo lo necesario, solo a quien lo necesita, y poder acreditar quién lo vio.

## Clarifications

### Session 2026-12-29

- Q: En la venta sin receta en la tienda no se identifica a nadie. ¿Se deja así o se ofrece anotar nombre y teléfono? → A:
  Se ofrece anotarlos de forma voluntaria.
- Comprobado después en la app: el formulario de esa venta ya tiene datos opcionales del propietario (nombre, móvil,
  dirección y documento de identidad), sin decir para qué sirven ni pedirlos completos. El cambio consiste en dejarlo en
  nombre y teléfono, explicar su finalidad y pedir los dos o ninguno.
- Q: ¿Cómo se atiende a quien pida retirar su contacto voluntario? → A: Se borra desde la app, con un apunte y sin tocar
  la venta.
- Q: ¿Dónde se revisa quién ha visto destinatarios? → A: En una lista en pantalla, junto a «Consultas de DNI».
- Q: ¿Aparece el contacto voluntario en Registros? → A: No; solo sirve para avisar de una retirada.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Ver a quién se entregó cada envase de un lote (Priority: P1)

Llega el aviso de retirada de un lote. La persona empleada abre su recorrido en «Trazabilidad» y ve, en cada entrega, el
nombre y el teléfono de quien la recibió, sin abrir las recetas una a una.

**Why this priority**: es la petición. Por sí sola ya permite avisar a las personas afectadas.

**Independent Test**: con un lote de tres entregas (con receta, online y sin receta en la tienda), abrir su recorrido y
comprobar que las dos primeras muestran a su destinatario y la tercera dice «Persona no identificada».

**Acceptance Scenarios**:

1. **Given** una entrega con receta de un animal de compañía, **When** se abre el recorrido de su lote, **Then** la
   entrega muestra el nombre y el teléfono del titular que consta en la receta.
2. **Given** una venta online, **When** se abre el recorrido, **Then** muestra el nombre y el teléfono del comprador.
3. **Given** una entrega cuyo destinatario no tiene teléfono pero sí dirección, **When** se abre el recorrido, **Then**
   muestra el nombre y la dirección, para poder avisarle por carta.
4. **Given** una entrega para una explotación, **When** se abre el recorrido, **Then** muestra además su código REGA si
   consta.
5. **Given** una venta en la tienda sin datos de la persona, **When** se abre el recorrido, **Then** dice «Persona no
   identificada».
6. **Given** una salida importada de registros anteriores con datos del propietario, **When** se abre el recorrido,
   **Then** se muestran igual que los de una salida propia.
7. **Given** cualquier recorrido, **When** se consulta, **Then** en ningún caso aparece el documento de identidad, ni
   siquiera enmascarado.

---

### User Story 2 - Sacar la lista de personas a avisar (Priority: P1)

Con el lote retirado, la persona responsable necesita repartir las llamadas y saber cuántos envases quedan sin
localizar. Desde el recorrido descarga la lista de entregas con su destinatario y ve el recuento.

**Why this priority**: con más de unas pocas entregas, avisar desde la pantalla no es práctico, y el recuento de lo no
localizado es lo que permite dar la retirada por atendida.

**Independent Test**: con un lote de tres entregas de 2, 1 y 1 envases, dos con contacto, comprobar que el resumen indica
dos entregas localizables y una sin localizar con 1 envase, y que la lista descargada contiene las tres.

**Acceptance Scenarios**:

1. **Given** un lote con entregas, **When** se abre su recorrido, **Then** un resumen indica cuántas entregas y envases
   tienen una persona a la que avisar y cuántos no.
2. **Given** ese recorrido, **When** se descarga la lista de personas a avisar, **Then** contiene por cada entrega
   vigente la fecha, las unidades, la referencia, el nombre y el contacto, y también las que no tienen datos.
3. **Given** una entrega anulada, **When** se mira la lista y el recuento, **Then** no figura en ellos, aunque el
   recorrido la siga mostrando como anulada.
4. **Given** dos entregas a la misma persona, **When** se descarga la lista, **Then** aparecen las dos; la app no une
   personas por parecido.

---

### User Story 3 - Entregar el informe con o sin destinatarios (Priority: P2)

El informe del lote puede ir a la autoridad, que puede necesitar los destinatarios, o al proveedor, que no. Quien lo
genera decide si los incluye.

**Why this priority**: el informe actual ya sirve sin destinatarios; esto lo completa y evita dar datos de clientes a
quien no los necesita.

**Independent Test**: generar los dos informes del mismo lote y comprobar que solo el pedido con destinatarios los lleva.

**Acceptance Scenarios**:

1. **Given** un recorrido, **When** se imprime o descarga el informe sin elegir nada más, **Then** no contiene datos de
   ninguna persona destinataria.
2. **Given** un recorrido, **When** se pide expresamente «Incluir destinatarios», **Then** el informe los contiene e
   indica en su cabecera que lleva datos personales.

---

### User Story 4 - Acreditar quién ha visto los destinatarios (Priority: P2)

Quien responde de la protección de datos necesita demostrar quién consultó datos de clientes y de qué lote.

**Why this priority**: es la garantía que permite enseñar los datos sin pedir un motivo cada vez.

**Independent Test**: abrir el recorrido de un lote y descargar su lista; comprobar que quedan dos apuntes con persona,
fecha, medicamento y lote, y sin ningún dato del destinatario.

**Acceptance Scenarios**:

1. **Given** un recorrido con destinatarios, **When** alguien lo abre, descarga la lista o saca el informe con
   destinatarios, **Then** queda un apunte de quién, cuándo, qué lote, qué acción y cuántas entregas.
2. **Given** que el apunte no se puede guardar, **When** alguien abre el recorrido, **Then** lo ve sin destinatarios y
   con un aviso; las descargas con destinatarios no se entregan.
3. **Given** una persona sin permiso para leer los registros, **When** pide los datos por cualquier vía, **Then** se le
   deniegan.
4. **Given** accesos anteriores, **When** administración o la veterinaria responsable abre «Consultas de destinatarios» y
   elige unas fechas, **Then** ve quién, cuándo, qué medicamento y lote, qué acción y cuántas entregas, sin datos de
   ninguna persona destinataria.

---

### User Story 5 - Anotar el contacto de quien compra sin receta en la tienda (Priority: P2)

Al vender sin receta en la tienda, la persona empleada puede ofrecer al cliente dejar su nombre y teléfono para avisarle
si se retira el lote. Si el cliente no quiere, la venta sigue igual que hoy.

**Why this priority**: reduce los envases sin localizar, pero solo sirve para ventas futuras y depende de que el cliente
quiera. Hoy ya se pueden escribir datos, pero sin explicar para qué y pidiendo más de los necesarios.

**Independent Test**: vender el mismo lote dos veces en la tienda, una con contacto y otra sin él, y comprobar que las dos
ventas se confirman y que solo la primera muestra a su destinatario en el recorrido.

**Acceptance Scenarios**:

1. **Given** una venta sin receta en la tienda, **When** se confirma sin escribir ningún dato, **Then** se registra como
   hoy, sin avisos ni pasos añadidos.
2. **Given** esa venta, **When** el cliente deja nombre y teléfono, **Then** se guardan con la venta y aparecen en el
   recorrido del lote y en la lista de personas a avisar.
3. **Given** el formulario, **When** la persona empleada va a anotar los datos, **Then** ve que son voluntarios y para
   qué se usan, para poder decírselo al cliente.
4. **Given** solo el nombre o solo el teléfono, **When** se confirma, **Then** la app pide completar los dos o dejar los
   dos vacíos.
5. **Given** una venta con contacto voluntario, **When** el cliente pide retirarlo y administración o la veterinaria
   responsable lo borra y confirma, **Then** la entrega pasa a «Persona no identificada», la venta sigue igual y queda un
   apunte sin los datos borrados.
6. **Given** una venta con contacto voluntario, **When** se saca cualquier registro de salidas con «Incluir datos del
   propietario», **Then** el contacto no aparece.

### Edge Cases

- **Datos incompletos**: con nombre pero sin teléfono ni dirección se muestra el nombre y «Sin datos de contacto», y
  cuenta como entrega sin localizar.
- **Datos que no se pueden leer** (dato dañado): se dice que no se pueden leer y la entrega cuenta como sin localizar. El
  resto del recorrido se muestra.
- **Venta y receta con datos distintos**: se usan los de la venta, con el mismo criterio que el registro de salidas.
- **Recorrido de un medicamento completo, sin lote**: no muestra destinatarios, porque reuniría a todos los clientes de
  ese medicamento. Se ven al abrir cada lote.
- **Entregas sin lote anotado**: no se atribuyen al lote retirado. El aviso existente de movimientos sin lote sigue
  apareciendo junto al recuento, porque alguna podría estar afectada.
- **Retiradas, bajas y devoluciones al proveedor**: no tienen persona destinataria y no se cuentan como sin localizar.
- **Titular que se opuso a las estadísticas** (specs/026): aparece igualmente, porque la finalidad aquí es otra.
- **Ventas en la tienda ya registradas con otros datos**: se conservan como están; el recorrido muestra su nombre y
  contacto con las reglas de FR-001 y FR-002, y nunca el documento de identidad.
- **Una venta con varios envases**: comparten contacto; borrarlo lo quita de todos, y la app lo dice antes de confirmar.
- **Contacto que no es voluntario** (receta, online o importada): no se ofrece borrarlo, porque el registro lo exige.
- **Datos de más de 5 años**: ya eliminados; ni se muestran ni se reconstruyen.

## Requirements _(mandatory)_

### Functional Requirements

**Recorrido**

- **FR-001**: El recorrido de un lote MUST mostrar, en cada dispensación o venta, el nombre y el teléfono de la persona
  destinataria que consten en los registros.
- **FR-002**: Si no consta teléfono, MUST mostrar la dirección si la hay. Si la entrega es para una explotación, MUST
  mostrar además el código REGA si consta.
- **FR-003**: Las entregas sin datos MUST aparecer como «Persona no identificada», nunca en blanco.
- **FR-004**: Los destinatarios MUST obtenerse de recetas, ventas online, ventas sin receta con datos, altas manuales y
  salidas importadas, con el mismo criterio que el registro de salidas.
- **FR-005**: Los destinatarios MUST verse al abrir el recorrido, sin tener que indicar un motivo.
- **FR-006**: Los resultados de la búsqueda y el recorrido de un medicamento sin lote MUST NOT mostrar destinatarios.
- **FR-007**: El documento de identidad MUST NOT aparecer en ninguna parte de esta funcionalidad; para verlo sigue
  existiendo solo la consulta justificada (specs/023).
- **FR-008**: La app MUST NOT permitir buscar por datos de la persona destinataria.

**Personas a avisar**

- **FR-009**: El recorrido de un lote MUST mostrar cuántas entregas y envases tienen contacto (teléfono o dirección) y
  cuántos no. Las fracciones MUST contarse aparte, como en el resto del recorrido.
- **FR-010**: MUST poder descargarse una hoja de cálculo con todas las entregas vigentes del lote: fecha, unidades,
  referencia, nombre y contacto, incluidas las que no tienen datos.
- **FR-011**: Las entregas anuladas MUST NOT figurar en el recuento ni en la lista.

**Informe**

- **FR-012**: El informe impreso y el descargable MUST NOT incluir destinatarios salvo que se pida expresamente en cada
  ocasión. Si los incluye, MUST indicar que contiene datos personales.

**Contacto voluntario en la venta sin receta en la tienda**

- **FR-020**: La venta sin receta en la tienda MUST ofrecer anotar nombre y teléfono, de forma opcional, en lugar de los
  cuatro datos que admite hoy. Dejarlos vacíos
  MUST NOT impedir, retrasar ni marcar la venta.
- **FR-021**: Junto a los campos MUST indicarse que son voluntarios y que sirven para avisar si se retira el lote.
- **FR-022**: MUST anotarse los dos datos o ninguno, y MUST NOT pedirse ni guardarse documento de identidad ni dirección
  en esta venta. La comprobación MUST hacerse en el sistema y no solo en la pantalla.
- **FR-023**: Estos datos MUST tener la misma protección y el mismo plazo de conservación que los demás datos de
  propietarios.
- **FR-024**: Administración y la veterinaria responsable MUST poder borrar de forma definitiva el contacto de una venta
  sin receta en la tienda, previa confirmación. MUST borrarse también la dirección y el documento que tuviera de antes,
  MUST NOT modificarse la venta y MUST quedar un apunte sin los datos borrados.
- **FR-025**: El contacto de una venta sin receta en la tienda MUST usarse solo para avisar de una retirada. MUST NOT
  aparecer en los registros de salidas, aunque se pidan los datos del propietario. La exportación justificada de DNI
  (specs/023) no cambia.

**Permisos, rastro y conservación**

- **FR-013**: Los destinatarios MUST estar disponibles para el personal empleado, la veterinaria responsable y
  administración, y para nadie más. El permiso MUST comprobarse en el sistema y no solo en la pantalla.
- **FR-014**: Cada recorrido abierto con destinatarios y cada descarga o informe que los incluya MUST quedar en la
  auditoría con persona, fecha, medicamento, lote, acción y número de entregas, sin datos del destinatario.
- **FR-015**: El apunte MUST guardarse antes de entregar los datos. Si falla, MUST NOT entregarse ningún destinatario.
- **FR-026**: Administración y la veterinaria responsable MUST poder ver en la app, por fechas, los apuntes de FR-014 y
  FR-024 con el nombre actual de cada persona o, si no consta, su identificador. MUST NOT poder modificarse.
- **FR-016**: Los datos de destinatarios MUST NOT aparecer en registros técnicos, errores, telemetría ni direcciones de
  página, ni llegar al asistente de consultas.
- **FR-017**: La app MUST NOT guardar copias de los recorridos, listas o informes, ni alargar el plazo de 5 años, ni
  modificar los registros de origen, salvo el borrado de FR-024.

**Textos y documentación**

- **FR-018**: Los textos MUST estar en castellano claro. El término «persona destinataria» MUST añadirse al glosario, y la
  Ayuda MUST explicar cómo localizar a quienes recibieron un lote.
- **FR-019**: `SPEC.md` (§4.7, §7, §8, §9.1 y §9.2) y specs/022 (historia 4, FR-019 a FR-021 y SC-006) MUST actualizarse, porque hoy
  dicen que la trazabilidad no muestra datos del propietario o que exige un motivo.

### Key Entities

- **Persona destinataria**: quien consta como receptora de una entrega: titular de la receta o comprador. Nombre,
  teléfono, dirección y, en explotaciones, código REGA. Se lee de los registros; no se crea ni se guarda de nuevo.
- **Entrega**: dispensación o venta de envases de un lote, vigente o anulada, con o sin persona destinataria.
- **Lista de personas a avisar**: las entregas vigentes de un lote con su contacto o la indicación de que falta.
- **Consulta de destinatarios**: apunte de auditoría de cada acceso, sin datos personales del destinatario.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Desde que se tiene el número de lote, una persona obtiene la lista de a quién avisar en menos de 1 minuto y
  sin abrir ninguna receta.
- **SC-002**: En un conjunto de prueba con todos los tipos de salida, el 100 % de las entregas con datos muestra a su
  destinatario y el 100 % de las que no los tienen consta como no identificada.
- **SC-003**: En ese conjunto, entregas con contacto más entregas sin él suman exactamente las entregas vigentes del lote.
- **SC-004**: El 100 % de los accesos a destinatarios tiene su apunte, y ningún apunte contiene datos del destinatario.
- **SC-005**: Ningún informe pedido sin destinatarios los contiene, y ningún documento de identidad aparece en pantallas,
  listas o informes de trazabilidad.
- **SC-006**: Con 5 años de registros, el 95 % de los recorridos se sigue mostrando en menos de 3 segundos.

## Assumptions

- **«Usuario» y «persona destinataria»** son la persona titular del animal o compradora, no el personal de la tienda.
- **Sin motivo obligatorio**: la petición dice que el dato forma parte de la trazabilidad. Se sustituye el motivo que se
  acordó el 2026-12-19 por un apunte automático en cada acceso. Los perfiles autorizados no cambian.
- **Venta sin receta en la tienda**: la guía no exige identificar al comprador, así que estos datos no se apoyan en la
  obligación legal, sino en que el cliente los da voluntariamente. Por eso son opcionales, se informa de para qué son y
  se piden solo los dos necesarios para avisar.
- **Informe sin destinatarios por defecto**: se mantiene la regla de `SPEC.md` §9.2 para las exportaciones.
- **Dirección solo si falta el teléfono**: basta un medio para avisar; la dirección completa sigue en el registro.

**Fuera de alcance**: enviar avisos desde la app, anotar a quién se ha avisado ya, recibir alertas sanitarias de forma
automática, añadir el contacto a ventas ya registradas y la vista gráfica de specs/022.

## Dependencias

- Recorrido por lote de specs/022, ya disponible, y el registro de salidas con sus datos del propietario.
- **Antes de usarlo con datos reales**: quien lleva la protección de datos debe confirmar que el Registro de Actividades
  de Tratamiento y la información a clientes cubren esta consulta y los datos voluntarios de la venta en la tienda.
  También el nombre del personal que figura en «Consultas de destinatarios». Es una tarea de la organización, fuera del código.
