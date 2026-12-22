# Feature Specification: Veterinarios y clínicas como proveedores en Siweb360

**Feature Branch**: `027-siweb-vet-providers`

**Created**: 2026-12-22

**Status**: Draft

**Input**: User description: "when a prescription is handled, the system should be able to register the veterinarian as provider and the veterinarian clinic as provider as well in Siweb 360, if that exist then fill all the known data. The related information about the clinit and veterinary relation might be in the notes of the provider contacts. Keep some of the data cached in this app DB and conciliate every week or by any data difference, like for example a known veterinary doctor that now belongs to other clinic."

## Clarifications

### Session 2026-12-22

- Q: ¿El alta en Siweb360 es automática al confirmar la receta o la aprueba una persona? → A: Automática. Los casos sin
  identificación segura o con coincidencias dudosas quedan para revisar.

## Context

Cada receta trae los datos de quien la firma y, casi siempre, de su clínica. Hoy se quedan en la app: Siweb360 no los
conoce, el personal los vuelve a teclear en cada receta y nadie se entera de que un veterinario ha cambiado de centro.

Se pide que, al tramitar una receta, el veterinario y su clínica queden registrados como **proveedores** en Siweb360,
que se aprovechen los datos ya conocidos, que la app guarde una copia y que ambas partes se comparen **cada semana** y
**siempre que aparezca una diferencia**.

Hechos comprobados que condicionan la funcionalidad:

- **El registro de salidas lee la clínica actual del veterinario.** Al confirmar una receta se sobrescribe su ficha en
  la app y las salidas anteriores pasan a mostrar la clínica nueva. Un cambio de clínica altera así el registro
  oficial, y hay que corregirlo antes de automatizar esos cambios. Además, un dato vacío en la receta nueva borra el
  que ya se conocía.
- **Un contacto pasado a proveedor puede seguir saliendo también como cliente en Siweb360** (comprobado el 2026-12-22). La
  app no puede corregirlo; se cambia a mano en su ficha.
- **Siweb360 devuelve las notas y la dirección de un contacto**, aunque su documentación no lo dice (comprobado el
  2026-12-22 con un contacto de prueba). Se puede leer la relación y ver si hay notas de otra persona antes de cambiarlas.
- **Siweb360 no permite crear un contacto directamente como proveedor**, ni con notas: hay que crearlo y completarlo
  después. El alta puede quedarse a medias.
- **El correo es obligatorio al crear un contacto** y solo se puede buscar por nombre o correo, no por número de
  colegiado.
- **La app usa los proveedores de Siweb360 para proponer distribuidores** en las recepciones. Sin separarlos, los
  veterinarios y las clínicas aparecerían ahí.

`specs/006-siweb-vet-clinic-sync` (borrador, sin implementar) trata en parte lo mismo: buscar y rellenar desde Siweb360
y ofrecer el alta. Esta especificación añade el alta como proveedor, la copia persistente, el historial de clínicas y
la conciliación, y **sustituye a la 006** (ver Assumptions).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Cada receta conserva la clínica que tenía (Priority: P1)

La veterinaria responsable consulta una salida de hace meses. Ve la clínica y la dirección que figuraban en esa receta,
aunque el veterinario trabaje ahora en otro centro.

**Why this priority**: es un requisito de trazabilidad y el resto de la funcionalidad multiplicaría el problema actual.
Aporta valor por sí sola, sin Siweb360.

**Independent Test**: registrar una salida de un veterinario en la clínica A, confirmar después otra receta suya en la
clínica B y comprobar que la primera sigue mostrando A en pantalla y en las exportaciones.

**Acceptance Scenarios**:

1. **Given** una salida con receta de la clínica A, **When** el mismo veterinario pasa a la clínica B, **Then** la
   salida anterior sigue mostrando los datos de A y la nueva muestra los de B.
2. **Given** un veterinario con teléfono conocido, **When** se confirma una receta suya sin teléfono, **Then** la ficha
   conserva el teléfono y la receta queda como se confirmó.

---

### User Story 2 - Alta del veterinario y de la clínica como proveedores (Priority: P1)

Se confirma una receta de un veterinario y una clínica que no están en Siweb360. Quedan registrados allí como dos
proveedores distintos y relacionados, sin que la dispensación espere.

**Why this priority**: es la petición principal.

**Independent Test**: con el simulador de Siweb360, confirmar una receta con veterinario y clínica nuevos y comprobar que
existen dos proveedores con sus datos, y que una segunda receta de ambos no crea ninguno más.

**Acceptance Scenarios**:

1. **Given** un veterinario y una clínica desconocidos y bien identificados, **When** se confirma la receta, **Then** se
   dan de alta sin que nadie lo apruebe, Siweb360 tiene un proveedor para cada uno con los datos conocidos y la app
   recuerda a qué contacto corresponde cada uno.
2. **Given** un veterinario ya relacionado con su contacto, **When** llega otra receta suya sin cambios, **Then** no se
   crea ni se modifica nada en Siweb360.
3. **Given** una receta sin clínica, **When** se tramita, **Then** solo se registra el veterinario.
4. **Given** que Siweb360 no responde, **When** se confirma la receta, **Then** la receta y la dispensación siguen con
   normalidad y el alta queda pendiente y visible.
5. **Given** que el contacto se creó pero no llegó a marcarse como proveedor, **When** se retoma, **Then** se completa
   ese mismo contacto y no se crea otro.
6. **Given** una respuesta dudosa al crear (tiempo agotado tras el envío), **When** se procesa, **Then** no se repite
   el alta automáticamente y queda para que una persona la compruebe.
7. **Given** un veterinario nuevo sin número de colegiado o sin colegio, **When** se confirma la receta, **Then** no se
   crea ningún contacto y queda una tarea para revisar que indica el dato que falta.

---

### User Story 3 - Aprovechar lo que ya se conoce (Priority: P1)

Si el veterinario o la clínica ya existen, los huecos se rellenan en ambos sentidos: el formulario de la receta con lo
que ya se sabe, y la ficha de Siweb360 con lo que aporta la receta.

**Why this priority**: evita duplicados y es donde el personal ahorra tiempo.

**Independent Test**: con un proveedor existente sin teléfono, tramitar una receta que sí lo trae y comprobar que se
completa el teléfono sin tocar los demás datos.

**Acceptance Scenarios**:

1. **Given** un veterinario conocido, **When** se introduce su número de colegiado y colegio, **Then** la app propone
   sus datos y su clínica actual para los campos vacíos, y el personal puede cambiarlos.
2. **Given** un dato leído de la receta distinto del conocido, **When** se revisa, **Then** se mantiene el de la receta
   y se avisa de la diferencia.
3. **Given** un contacto existente con campos vacíos, **When** la receta aporta esos datos, **Then** se completan.
4. **Given** varios contactos posibles o una coincidencia solo por nombre, **When** se busca, **Then** no se elige ni se
   crea ninguno: una persona decide cuál es o indica que es nuevo.
5. **Given** un veterinario o una clínica que la app no conoce, **When** el personal busca por nombre en el formulario,
   **Then** ve los contactos de Siweb360 con datos para distinguirlos y al elegir uno se rellenan los campos vacíos.

---

### User Story 4 - Detectar que un veterinario ha cambiado de clínica (Priority: P2)

Llega una receta de un veterinario conocido con otra clínica. La app lo detecta en ese momento y administración o la
veterinaria responsable indica si ha cambiado de centro, si trabaja en los dos o si es un error.

**Why this priority**: es el ejemplo de la petición; necesita las altas y el historial de las historias anteriores.

**Independent Test**: tramitar una receta de un veterinario conocido con otra clínica y resolver la diferencia con cada
una de las tres opciones.

**Acceptance Scenarios**:

1. **Given** un veterinario de la clínica A, **When** se confirma con la clínica B una receta de fecha igual o posterior a la última, **Then** se
   abre una diferencia con ambos valores y la receta que la originó, sin detener la dispensación.
2. **Given** esa diferencia, **When** se elige «Ha cambiado de clínica», **Then** la relación con A se cierra con fecha,
   se abre la de B y se actualiza Siweb360.
3. **Given** esa diferencia, **When** se elige «Trabaja en las dos», **Then** ambas quedan vigentes y nuevas recetas de
   A o de B no vuelven a avisar.
4. **Given** esa diferencia, **When** se elige «Es un error», **Then** la relación no cambia y el mismo valor no vuelve a
   avisar.
5. **Given** una receta más antigua que la última conocida, **When** trae otra clínica, **Then** no se propone ningún
   cambio.
6. **Given** el nombre de la misma clínica con otras mayúsculas, tildes o espacios, **When** se compara, **Then** no se
   considera una diferencia.

---

### User Story 5 - Conciliación semanal con Siweb360 (Priority: P2)

Una vez a la semana la app compara su copia con Siweb360. Completa lo que falta y deja lo contradictorio en una lista
para revisar.

**Why this priority**: detecta lo que se cambia directamente en Siweb360; las diferencias de las recetas ya se ven al
momento.

**Independent Test**: preparar en el simulador un teléfono cambiado, un hueco y un contacto eliminado, ejecutar la
conciliación dos veces y comprobar el resultado de cada caso sin avisos duplicados.

**Acceptance Scenarios**:

1. **Given** un dato vacío en un lado y conocido en el otro, **When** se concilia, **Then** se completa.
2. **Given** un dato distinto en cada lado, **When** se concilia, **Then** se abre una única diferencia y no se
   sobrescribe ningún lado hasta resolverla.
3. **Given** un contacto que ya no existe o está inactivo, **When** se concilia, **Then** se avisa y no se vuelve a crear
   automáticamente.
4. **Given** que Siweb360 falla a mitad, **When** termina la ejecución, **Then** consta como incompleta con lo que quedó
   sin comparar, y no se interpreta como contactos eliminados.
5. **Given** cualquier momento, **When** administración pide conciliar ahora, **Then** se obtiene el mismo resultado que
   en la ejecución semanal.

### Edge Cases

- **Veterinario sin número de colegiado o sin colegio**: el mismo número puede existir en dos colegios. Sin ambos datos
  no hay identificación segura: no se da de alta automáticamente y queda para revisar.
- **Clínica sin CIF** (la receta no suele traerlo): se compara por nombre y dirección o teléfono; una coincidencia solo
  de nombre nunca basta.
- **Veterinario autónomo** cuya clínica lleva su propio nombre: se puede indicar que ambos son el mismo contacto, y las notas
  recogen entonces los dos papeles.
- **Contacto que ya es cliente**: se relaciona y se completan sus huecos, pero no se cambia su tipo automáticamente;
  queda señalado como «Ya es cliente» para que administración decida; el tipo se cambia, si procede, en Siweb360.
- **Sin correo**: se usa la dirección técnica acordada en la especificación 006 y se sustituye al conocer la real. Una
  dirección técnica nunca se propone en una receta ni cuenta como diferencia.
- **Clínica que también es distribuidor**: se reutiliza el contacto y sigue disponible en las recepciones.
- **Notas escritas por otras personas**: se conservan íntegras. Si no se pueden leer, no se escriben en un contacto que
  no haya creado la app.
- **Notas creadas por la app y editadas después a mano**: si no se pueden leer, no se reescriben sin confirmación.
- **Bloque de datos de las notas dañado o de una versión desconocida**: se ignora, se avisa y vale la copia de la app.
- **Dos recetas simultáneas** del mismo veterinario nuevo o de la misma clínica nueva: un solo proveedor de cada uno.
- **Misma clínica con otra dirección**: si es la del propio veterinario, es una diferencia de dirección, no un cambio de
  clínica. Si la trae otro veterinario, es otra clínica, porque el nombre solo no basta.
- **Receta corregida o anulada tras el alta**: la corrección se trata como una diferencia; nunca se borra el contacto.
- **Modo formación**: no crea ni modifica contactos, relaciones ni diferencias.

## Requirements _(mandatory)_

### Functional Requirements

**Historial**

- **FR-001**: Cada receta y cada salida DEBEN mostrar, en pantalla y en las exportaciones, los datos de veterinario y
  clínica confirmados en esa receta, sean cuales sean los cambios posteriores. Un dato rellenado desde la ficha que no
  conste en la receta NO DEBE figurar en el registro de salidas: queda vacío.
- **FR-002**: Un dato vacío en una receta NO DEBE borrar un dato ya conocido del veterinario o de la clínica.
- **FR-003**: El sistema DEBE tratar la clínica como entidad propia y guardar su relación con cada veterinario con fecha
  de inicio, fecha de fin y receta o acción de origen. Un veterinario PUEDE tener varias clínicas vigentes.

**Alta y datos conocidos**

- **FR-004**: Al confirmar una receta, el sistema DEBE comprobar si el veterinario y la clínica están relacionados con un
  proveedor de Siweb360 y, si no, buscarlos antes de proponer un alta.
- **FR-005**: Si no existen, el sistema DEBE registrar a cada uno como proveedor independiente **automáticamente** tras
  confirmar la receta, sin pedir aprobación, siempre que tenga la identificación mínima de FR-006. Si no la tiene, DEBE
  dejar el alta para revisar e indicar qué dato falta.
  Si los datos del registro se dejan para después de dispensar, la confirmación que cuenta aquí y en FR-004 y SC-005 es
  la de completar el registro.
- **FR-006**: El veterinario se identifica por número de colegiado y colegio; la clínica, por CIF o, si falta, por nombre
  junto con dirección o teléfono. Con coincidencia dudosa o múltiple, el sistema NO DEBE relacionar ni crear nada sin la
  decisión de una persona.
- **FR-007**: Si el contacto existe, el sistema DEBE completar sus campos vacíos con los datos conocidos y NO DEBE
  sobrescribir un valor distinto sin resolver antes la diferencia (FR-013).
- **FR-008**: El sistema DEBE proponer en el formulario los datos conocidos para los campos vacíos, indicando su origen.
  NO DEBE reemplazar lo leído o tecleado, ni dar por comprobado un dato que no figure en la receta: las reglas de validez
  siguen valorando lo que consta en ella. También DEBE permitir buscar por nombre entre los contactos de Siweb360.
- **FR-009**: Ningún fallo de Siweb360 DEBE impedir ni retrasar la confirmación de la receta o la dispensación.
- **FR-010**: Cada envío DEBE quedar registrado con su estado, ser seguro frente a repeticiones y no reintentarse solo
  tras una respuesta dudosa. Un alta a medias DEBE retomarse sobre el mismo contacto.
- **FR-011**: Los veterinarios y clínicas registrados NO DEBEN aparecer como distribuidores propuestos en recepciones ni
  retiradas, salvo que el contacto ya sea un distribuidor, ni desplazar de esa lista a los distribuidores.

**Relación en las notas**

- **FR-012**: El sistema DEBE anotar en el contacto del veterinario su número de colegiado, colegio y clínicas vigentes, y
  en el de la clínica sus veterinarios conocidos, en un bloque delimitado y legible por la app. DEBE conservar cualquier
  otro texto y NO DEBE escribir si no puede garantizarlo. La copia de la app es la referencia de la relación; las notas
  son su reflejo.

**Diferencias y conciliación**

- **FR-013**: El sistema DEBE abrir una diferencia cuando una receta o Siweb360 contradiga un dato conocido, con ambos
  valores, su origen y su fecha, sin duplicar las abiertas ni repetir las ya descartadas con el mismo valor.
- **FR-014**: Administración y la veterinaria responsable DEBEN poder resolver una diferencia eligiendo el valor correcto
  y, si es de clínica, entre «Ha cambiado de clínica», «Trabaja en las dos» y «Es un error». El personal empleado puede
  ver el aviso, no resolverlo.
- **FR-015**: Una receta con fecha anterior a la última conocida del veterinario NO DEBE proponer cambios de clínica. Con la misma fecha, sí los propone.
- **FR-016**: El sistema DEBE conciliar cada semana todos los contactos relacionados, y permitir a administración hacerlo
  a petición, con un resumen de revisados, completados, diferencias abiertas y no comparados.
- **FR-017**: Los campos que Siweb360 no permita leer DEBEN constar como «no comparables», nunca como iguales ni vacíos.
- **FR-018**: El sistema DEBE ofrecer una vista con las altas pendientes, las coincidencias dudosas, los envíos por
  comprobar y las diferencias abiertas.

**Protección de datos y control**

- **FR-019**: NUNCA se DEBEN enviar a Siweb360, ni a sus notas, datos del titular, del animal, de la receta o de los
  medicamentos.
- **FR-020**: Solo se DEBEN guardar y enviar datos profesionales. Los datos del veterinario NO DEBEN aparecer en trazas,
  errores ni telemetría.
- **FR-021**: La copia de un veterinario o clínica DEBE eliminarse con la política de 5 años vigente cuando ya no la use
  ninguna receta ni salida conservada. Los contactos de Siweb360 no se borran desde la app.
- **FR-022**: El envío a Siweb360 DEBE poder activarse y desactivarse por configuración, desactivado por defecto. Al
  estar desactivado, el historial, la copia y las diferencias entre recetas siguen funcionando.
- **FR-023**: Toda alta, modificación, relación manual y resolución DEBE quedar en la auditoría con autor y fecha.
- **FR-024**: El modo formación NO DEBE crear ni modificar contactos, relaciones ni diferencias.

### Key Entities

- **Veterinario**: quien firma la receta. Nombre, número de colegiado, colegio, teléfono, correo y contacto de Siweb360.
- **Clínica**: centro veterinario. Nombre, CIF si se conoce, dirección, teléfono, correo y contacto de Siweb360.
- **Relación veterinario–clínica**: pertenencia con inicio, fin y origen. Admite varias vigentes.
- **Datos de la receta**: lo confirmado en cada receta; no cambia al actualizar las fichas.
- **Diferencia**: dato afectado, valores, origen, fecha, estado, decisión y persona que la resolvió.
- **Conciliación**: ejecución semanal o a petición, con su resultado y lo que no se pudo comparar.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: El 100 % de las salidas anteriores conserva su clínica y dirección después de un cambio de clínica.
- **SC-002**: En las pruebas, ningún veterinario ni clínica acaba con más de un proveedor creado por la app, incluidos los
  casos de recetas simultáneas, reintentos y altas a medias.
- **SC-003**: Al menos el 95 % de los veterinarios con número de colegiado y colegio tiene su proveedor relacionado, o
  una tarea visible que explica por qué no, un día laborable después de la receta.
- **SC-004**: Con un veterinario ya conocido, el personal completa sus datos y los de su clínica en menos de 10 segundos.
- **SC-005**: El 100 % de los cambios de clínica de recetas nuevas se señala al confirmarlas, y los hechos en Siweb360 en
  datos comparables, en un máximo de 7 días.
- **SC-006**: Con Siweb360 caído, el 100 % de las recetas se puede confirmar y dispensar sin pasos adicionales.
- **SC-007**: Cero notas de otras personas perdidas y cero datos del titular o del animal enviados.
- **SC-008**: Cero veterinarios o clínicas dados de alta por la app entre los distribuidores propuestos.

## Assumptions

- Esta especificación sustituye a la 006, que no se ha implementado. Conserva de ella la búsqueda desde el formulario, el
  bloque delimitado en las notas y la dirección técnica de correo; cambia el alta con diálogo por la automática y el tipo
  «cliente» por «proveedor».
- «Tramitar una receta» significa confirmarla tras la revisión, no escanearla: los datos sin revisar pueden contener
  errores de lectura.
- «Rellenar los datos conocidos» se aplica en los dos sentidos: formulario de la receta y ficha de Siweb360.
- Los huecos se completan solos; las contradicciones siempre las decide una persona, porque una lectura errónea de la
  clínica no debe propagarse.
- La conciliación usa el horario semanal de los demás procesos de la app.
- El alta manual de recetas (`specs/011`) sigue las mismas reglas; FR-015 evita que una receta antigua cambie la clínica.
- Las salidas ya registradas se corrigen a partir de los datos confirmados que guarda cada receta. Las importadas ya
  conservan los suyos.
- No se cargan en bloque los veterinarios de recetas anteriores: se registran cuando llega una receta nueva.

### Dependencies

- **Lectura de notas y dirección en Siweb360**: comprobada, pero no documentada. Si dejara de devolverlas, valen las
  reglas para notas que no se pueden leer.
- **Prueba de escritura de contactos** en Siweb360 (alta, paso a proveedor y notas) antes de activarla en producción.
- **Registro de Actividades de Tratamiento**: incluir el envío de datos profesionales de veterinarios a Siweb360 y
  validar la base jurídica y la información a los interesados antes de activarlo.

### Out of Scope

- Facturas, pagos, compras o comisiones a veterinarios o clínicas.
- Borrar o fusionar contactos en Siweb360.
- Verificar la colegiación en los registros de los colegios oficiales.
