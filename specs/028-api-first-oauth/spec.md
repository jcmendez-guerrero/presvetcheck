# Feature Specification: API como puerta principal, con contrato OpenAPI y acceso OAuth

**Feature Branch**: `claude/quizzical-cannon-08e1a4`

**Created**: 2026-12-22

**Status**: Draft

**Input**: User description: "This app should be api first, therefore we need to create an OPENAPI specification and
endpoints to be able to access the data. PII data should be highly protected and everything need to be authenticated,
therefor OATUH is required to be implemented as part of the system, the target users for the authentication. is either a
user that already have access, AI agents like you and other services in the same system (currently in azure)"

## Contexto

La app ya funciona sobre una API, y las personas ya entran con la cuenta de la empresa (Microsoft Entra ID, que usa
OAuth). Lo que falta para que otros la puedan usar con seguridad es esto:

| Aspecto          | Qué hay hoy                                                                                                                                                          | Qué falta                                                                                                                                                    |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Contrato OpenAPI | Se genera desde el código: 129 operaciones                                                                                                                           | Ninguna describe qué devuelve ni sus errores, ninguna tiene identificador estable y 34 no tienen resumen. Nada comprueba que el fichero guardado esté al día |
| Personas         | Entran con su cuenta y su rol                                                                                                                                        | Nada nuevo: conservan su acceso                                                                                                                              |
| Agentes de IA    | No tienen acceso previsto                                                                                                                                            | Una forma de entrar en nombre de una persona, con menos permisos que ella                                                                                    |
| Otros servicios  | No tienen acceso previsto. La API no distingue un servicio de una persona: si a un servicio se le asignara un rol de empleado, podría hacer lo mismo que un empleado | Identidad y permisos propios                                                                                                                                 |
| Datos personales | Cifrados, fuera de los registros técnicos y con el DNI enmascarado en las exportaciones                                                                              | La ficha de una receta los devuelve sin dejar rastro de quién la leyó, y no hay reglas para agentes ni servicios                                             |

**Términos**: una **persona** es quien ya tiene acceso a la app. Un **agente** es un programa de IA (por ejemplo, Claude)
que actúa en nombre de una persona que ha entrado con su cuenta. Un **servicio** es un programa de la empresa que actúa
por sí mismo, sin nadie delante. Agentes y servicios son **clientes automáticos**.

## Clarifications

### Session 2026-12-22

- Q: ¿Los agentes y servicios solo pueden leer? → A: No, también pueden escribir. Se aplica con el límite que ya fijan la
  constitución y SPEC §9.3: preparan y mantienen el trabajo, y los actos con efecto legal los confirma una persona en la
  app (FR-017 a FR-017e).
- Al planificar (revisando el código): asociar una dispensación a un ticket no se puede deshacer, así que pasa a los actos
  reservados; y evaluar una receta sobrescribe la evaluación guardada, así que para clientes automáticos no se guarda.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Integrarse solo con el contrato (Priority: P1)

Quien va a conectar un programa o un agente lee el contrato y sabe qué puede pedir, qué permiso necesita, qué va a
recibir y qué errores puede encontrar, sin leer el código ni preguntar al equipo.

**Why this priority**: es la base de una app «API first». Sin respuestas descritas, ni un programa ni un agente pueden
usarla con fiabilidad.

**Independent Test**: generar un cliente solo a partir del contrato, consultar con él un medicamento y las entradas de
un mes, y comprobar que las respuestas reales cumplen lo descrito.

**Acceptance Scenarios**:

1. **Given** el contrato publicado, **When** se revisa cualquier operación, **Then** tiene identificador estable,
   resumen, datos de entrada, respuesta, errores posibles y el permiso que exige.
2. **Given** un cambio en la API que no se ha llevado al contrato, **When** se pasan las comprobaciones del proyecto,
   **Then** fallan e indican qué no coincide.
3. **Given** un cambio que rompería a quien ya usa la API, **When** se pasan las comprobaciones, **Then** se detecta
   antes de publicarlo.
4. **Given** una petición sin identificar, **When** pide el contrato o cualquier dato, **Then** se le deniega.

---

### User Story 2 - Los datos personales no salen por la API sin control (Priority: P1)

La persona responsable de protección de datos necesita asegurar que abrir la API no expone al propietario del animal:
ningún cliente automático recibe sus datos, y toda lectura hecha por una persona queda anotada.

**Why this priority**: es condición para abrir el acceso. Las historias 3 y 4 no se activan en producción sin esta.

**Independent Test**: con una receta de prueba que tiene todos los datos personales rellenos, recorrer como cliente
automático todas las operaciones permitidas y comprobar que ninguno de esos valores aparece; leerla como persona y
comprobar que queda el apunte.

**Acceptance Scenarios**:

1. **Given** una receta con propietario, **When** la lee un cliente automático, **Then** recibe los datos del
   medicamento, las líneas y la decisión, sin ningún dato personal, y la respuesta dice que se han omitido.
2. **Given** un cliente automático, **When** pide la imagen de una receta o una exportación con datos del propietario,
   **Then** se le deniega, aunque la persona a la que representa sí pueda verla.
3. **Given** una persona autorizada, **When** abre una receta con datos del propietario, **Then** la ve como hasta ahora
   y queda anotado quién, cuándo y qué receta, sin los datos personales.
4. **Given** un campo nuevo que nadie ha clasificado, **When** se pasan las comprobaciones, **Then** fallan hasta que se
   indique si es personal.

---

### User Story 3 - Un agente de IA consulta y prepara trabajo en nombre de una persona (Priority: P2)

Una persona conecta su agente, entra con su cuenta de siempre y acepta lo que podrá consultar. Le pregunta, por ejemplo,
«¿qué lotes caducan este trimestre?» y el agente lo consulta en la API con el permiso de esa persona. También le pide que
prepare la recepción de un albarán: el agente crea el borrador con sus líneas, y la persona lo revisa y lo finaliza en
la app.

**Why this priority**: es el uso nuevo principal que se pide, pero depende del contrato y de la protección de datos.

**Independent Test**: conectar un agente autorizado con una cuenta de empleado, consultar existencias, crear una
recepción en borrador con una línea e intentar finalizarla y dispensar; las dos primeras funcionan, las otras dos se
deniegan, y la persona puede finalizar ese borrador en la app.

**Acceptance Scenarios**:

1. **Given** un agente dado de alta, **When** la persona entra con su cuenta y acepta, **Then** el agente puede
   consultar sin haber visto nunca la contraseña.
2. **Given** un agente que representa a un empleado, **When** pide algo que ese empleado no puede ver, **Then** se le
   deniega.
3. **Given** un agente con permiso de escritura en recepciones, **When** crea un borrador, **Then** la persona lo ve en la
   app marcado como preparado por ese agente y puede corregirlo, finalizarlo o descartarlo.
4. **Given** consultas y cambios de un agente, **When** se revisa el rastro, **Then** consta el agente y la persona a la que
   representaba.
5. **Given** una persona que deja de tener acceso, **When** su agente vuelve a pedir datos, **Then** se le deniega en el
   plazo de FR-014.
6. **Given** un programa que no está dado de alta, **When** una persona con acceso entra a través de él, **Then** se le
   deniega.
7. **Given** un agente con cualquier permiso y cualquier rol de persona, **When** intenta un acto reservado (FR-017b),
   **Then** se le deniega y se le indica que debe hacerlo la persona en la app.
8. **Given** un agente que no recibe respuesta y repite la misma creación, **When** llega la repetición, **Then** no se
   crea un segundo registro y recibe el resultado del primero.
9. **Given** un agente que solo tiene permiso de lectura, **When** intenta escribir, **Then** se le deniega.

---

### User Story 4 - Otro servicio de la empresa accede por sí mismo (Priority: P3)

Un servicio de la empresa en Azure necesita leer datos periódicamente, por ejemplo las existencias por lote, o dejar
preparados borradores de recepción. Se da de
alta con los permisos justos y accede con identidad propia, sin una cuenta de persona ni contraseñas guardadas.

**Why this priority**: útil, pero hoy no consta un servicio concreto esperando. Los trabajos internos de la app no lo
necesitan.

**Independent Test**: dar de alta un servicio de prueba solo con permiso para consultar existencias; comprobar que las
lee y que no puede leer registros ni recetas.

**Acceptance Scenarios**:

1. **Given** un servicio con permiso de existencias, **When** las consulta, **Then** las recibe; **When** pide los
   registros, **Then** se le deniega y se le indica qué permiso falta.
2. **Given** un servicio al que alguien asigna por error el rol de empleado, **When** intenta dispensar, **Then** se le
   deniega.
3. **Given** un servicio dado de baja, **When** vuelve a pedir datos, **Then** se le deniega en el plazo de FR-014.

### Edge Cases

- **Acceso caducado a mitad de una consulta por partes**: se deniega con un error que indica que hay que renovarlo; no
  se entrega una respuesta a medias como si fuera completa.
- **Credencial válida emitida para otra aplicación de la empresa**: se deniega.
- **Persona sin ningún rol**: entra, pero no obtiene ningún dato, tampoco a través de un agente.
- **Datos personales escritos en un texto libre** (observaciones, motivos): los textos libres se tratan como personales
  y no se entregan a clientes automáticos.
- **Datos personales en una dirección o un filtro**: no se admiten búsquedas por datos del propietario.
- **No se puede guardar el apunte de lectura**: no se entregan los datos personales.
- **Un agente repite peticiones sin parar**: se le limita a él, sin afectar al mostrador.
- **Consulta que abarca años de registros**: se entrega por partes, con indicación de cómo pedir la siguiente.
- **Texto de un registro que parece una orden para el agente**: la API lo entrega solo como dato. Si el agente lo sigue,
  lo más que puede hacer es cambiar borradores y vínculos dentro de sus permisos, que quedan a su nombre y se pueden
  deshacer o corregir.
- **La persona y el agente cambian el mismo borrador a la vez**: el segundo cambio se rechaza y se pide volver a leerlo;
  nunca se pisa en silencio el trabajo de la persona.
- **El borrador se finalizó mientras el agente lo editaba**: se le deniega; un registro finalizado no se toca.
- **Un agente manda un dato personal** (por ejemplo, el contacto del cliente en un pedido): se rechaza la petición entera
  indicando el campo, sin repetir el valor.
- **El proveedor de identidad no responde**: se deniega lo que no se pueda comprobar; nunca se deja pasar sin comprobar.

## Requirements _(mandatory)_

### Functional Requirements

**Contrato**

- **FR-001**: El sistema MUST publicar un único contrato OpenAPI que cubra todas las operaciones de la API.
- **FR-002**: Cada operación MUST tener identificador estable, resumen en español, entradas, respuesta, errores con su
  código estable, y quién puede usarla con qué permiso.
- **FR-003**: Las respuestas reales MUST cumplir el contrato; una respuesta con campos no descritos MUST NOT entregarlos.
- **FR-004**: Las comprobaciones automáticas del proyecto MUST fallar si el contrato no coincide con la API o si un
  cambio rompe la compatibilidad sin declararlo.
- **FR-005**: Un cambio incompatible en una operación abierta a clientes automáticos MUST anunciarse en el contrato y
  mantener la forma anterior al menos 90 días, salvo por seguridad o por obligación legal.
- **FR-006**: Toda función nueva de la app MUST estar en el contrato antes de usarse desde la pantalla. La pantalla
  MUST NOT tener vías de datos ajenas a él.

**Identidad y acceso**

- **FR-007**: Toda operación MUST exigir identidad mediante OAuth, incluida la consulta del contrato. Las excepciones
  MUST ser una lista cerrada y sin datos de negocio: las comprobaciones de que el sistema funciona y la información
  mínima para iniciar sesión. El móvil emparejado MUST conservar su acceso temporal por código QR, limitado a su sesión.
- **FR-008**: Una operación nueva MUST quedar cerrada mientras no se declare quién puede usarla. FR-017c lo
  concreta para las escrituras de clientes automáticos.
- **FR-009**: El sistema MUST usar el proveedor de identidad de la empresa para personas, agentes y servicios. MUST NOT
  guardar contraseñas ni emitir credenciales propias, salvo el acceso temporal del móvil de FR-007.
- **FR-010**: Las personas con acceso MUST conservar su forma de entrar, sus roles y sus permisos sin hacer nada.
- **FR-011**: El sistema MUST distinguir en cada petición si llama una persona desde la app, un agente en nombre de una
  persona o un servicio. Un rol de persona asignado a un servicio MUST NOT darle ningún permiso.
- **FR-012**: Solo MUST aceptarse clientes automáticos dados de alta por administración, cada uno con responsable,
  finalidad y permisos concretos. El alta y la baja MUST quedar en el rastro.
- **FR-013**: Los permisos de los clientes automáticos MUST darse por área de datos, empezando por ninguno. Un agente
  MUST tener solo lo que permitan a la vez su alta y el rol de la persona.
- **FR-014**: La baja de un cliente automático MUST surtir efecto en 15 minutos como máximo. Cuando una persona pierde su
  acceso, el de sus agentes MUST terminar en 90 minutos como máximo.
- **FR-015**: Los servicios alojados en Azure MUST identificarse sin contraseñas ni claves guardadas.
- **FR-016**: El acceso de clientes automáticos MUST poder desactivarse por completo sin afectar a las personas, y su
  escritura MUST poder desactivarse por separado. Ambos MUST estar desactivados por defecto.

**Qué pueden hacer los clientes automáticos**

- **FR-017**: Agentes y servicios MUST poder escribir, con permiso expreso para ello y separado del de lectura en cada
  área: crear, editar y descartar recepciones en borrador y sus líneas; crear pedidos sin contacto del cliente y cambiar
  su estado; proponer un sustituto, y vincular o desvincular un ticket y una receta en la conciliación. También MUST
  poder pedir la evaluación de una receta, sin forzar defectos, como consulta que no guarda nada.
- **FR-017b**: Los actos con efecto legal o que no se pueden deshacer MUST quedar reservados a una persona en la app, sea
  cual sea el permiso del cliente o el rol de la persona representada. Son: confirmar los datos de una receta y completar
  su registro; dispensar y anular; forzar un defecto o la sustitución de una línea; consentimiento, aviso, autorización,
  firma y rechazo de una sustitución; finalizar una recepción o corregirla ya finalizada; crear o anular retiradas;
  justificar movimientos de stock; asociar una dispensación a un ticket (no se puede deshacer); elegir el producto de
  Siweb360 de una línea; resolver discrepancias; confirmar tickets, y cerrar o reenviar envíos a Siweb360.
- **FR-017c**: Toda operación de escritura MUST estar en uno de los dos grupos. Mientras no se clasifique MUST quedar
  reservada a personas.
- **FR-017d**: Las escrituras de clientes automáticos MUST pasar las mismas validaciones que las de la app. Repetir una
  petición MUST NOT duplicar su efecto, y un cambio hecho sobre una versión anterior MUST rechazarse.
- **FR-017e**: Lo creado o cambiado por un cliente automático MUST verse marcado así en la app antes de que una persona lo
  confirme. MUST NOT escribirse stock en Siweb360 como resultado directo de una petición de un cliente automático.
- **FR-018**: MUST poder consultar, según sus permisos: medicamentos y equivalencias; existencias por lote; recetas sin
  datos personales; recepciones, pedidos y retiradas; registros de entradas, salidas, bajas y psicótropos; trazabilidad
  por lote, y pendientes y conciliación. Los psicótropos MUST exigir su propio permiso en todas esas consultas, no solo
  en el registro; si falta, MUST omitirse y la respuesta MUST decirlo. El catálogo de medicamentos no lo exige.
- **FR-019**: MUST NOT acceder, ni para leer ni para escribir, a administración, importaciones, imágenes y documentos escaneados, el asistente de
  consultas, el móvil emparejado ni la descarga de informes.
- **FR-020**: Las listas abiertas a clientes automáticos MUST entregarse por partes con un tamaño máximo, y las de
  registros y documentos MUST poder filtrarse por fechas.
- **FR-021**: Cada cliente automático MUST tener un límite de peticiones configurable (por defecto, 120 por minuto). Al
  superarlo MUST recibir un error que diga cuándo reintentar.
- **FR-022**: Las decisiones sobre recetas que devuelva la API MUST ser las calculadas por las reglas versionadas, con
  sus motivos y su versión; MUST NOT presentarse como un simple sí o no.

**Datos personales**

- **FR-023**: Cada campo del contrato MUST estar clasificado como personal o no personal, y un campo sin clasificar MUST
  hacer fallar las comprobaciones.
- **FR-024**: Son personales, como mínimo: nombre, teléfono, DNI o equivalente y dirección del propietario; los de quien
  retira un psicótropo; los datos del veterinario prescriptor; la identidad del personal; la identificación del animal;
  los textos libres, y las imágenes y documentos.
- **FR-025**: Los clientes automáticos MUST NOT recibir ningún campo personal, ni siquiera enmascarado. La respuesta MUST
  indicar que se han omitido datos. Esta versión MUST NOT ofrecer ningún permiso que lo cambie.
- **FR-025b**: Los clientes automáticos MUST NOT enviar campos personales, salvo los textos libres que la operación exija
  (por ejemplo, el motivo de un descarte). Un texto libre con un DNI o NIE reconocible MUST rechazarse.
- **FR-026**: Las personas MUST recibir los datos personales solo donde su rol ya lo permite. La consulta del DNI
  completo MUST seguir únicamente la vía controlada de specs/023.
- **FR-027**: Toda lectura por una persona de datos del propietario o de imágenes de recetas MUST quedar en el rastro con
  quién, cuándo, qué operación y qué registro, sin los datos personales.
- **FR-028**: Los datos personales MUST NOT aparecer en direcciones, filtros, errores, registros técnicos ni telemetría,
  ni en los ejemplos del contrato. Un cliente automático MUST NOT poder averiguar si un dato personal existe buscándolo.
- **FR-029**: Las respuestas con datos personales MUST NOT quedar guardadas en copias intermedias.

**Rastro**

- **FR-030**: Cada petición de un cliente automático, aceptada o denegada, MUST dejar constancia del cliente, la persona
  representada si la hay, la operación, el resultado y la hora. Las rechazadas por superar el límite o por venir de
  un programa sin alta se anotan como máximo una vez por minuto y cliente o persona. Las escrituras MUST indicar además qué registro cambiaron
  y constar en el rastro inalterable de la app.
- **FR-031**: Administración MUST poder saber qué clientes automáticos están de alta, con qué permisos y cuándo se usaron
  por última vez.

### Key Entities

- **Contrato de la API**: descripción publicada de todas las operaciones, con su versión.
- **Cliente automático**: agente o servicio dado de alta, con responsable, finalidad, permisos, límite y estado.
- **Permiso por área**: autorización de lectura o de escritura, por separado, sobre un grupo de datos (por ejemplo,
  existencias o recepciones).
- **Acto reservado**: operación con efecto legal o irreversible que solo hace una persona en la app.
- **Identidad de la petición**: quién llama y, si es un agente, en nombre de quién.
- **Clasificación de campo**: si un dato del contrato es personal o no.
- **Apunte de acceso**: constancia de una lectura o de una petición de un cliente automático, sin nombres ni otros datos
  personales directos; la persona consta por su identificador interno.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: El 100 % de las operaciones tiene descritos respuesta, errores y permiso (hoy, ninguna).
- **SC-002**: Alguien ajeno al proyecto consigue su primera consulta correcta en menos de 30 minutos usando solo el
  contrato y un acceso ya dado de alta.
- **SC-003**: El 100 % de las operaciones fuera de la lista de excepciones rechaza una petición sin identificar.
- **SC-004**: En una prueba con datos personales conocidos en todos los campos, ninguno aparece en ninguna respuesta a un
  cliente automático ni en registros técnicos o errores.
- **SC-005**: El 100 % de los intentos de actos reservados por agentes y servicios se deniega, con cualquier rol y
  cualquier permiso.
- **SC-005b**: Repetir 100 veces la misma creación deja un solo registro.
- **SC-005c**: El 100 % de los cambios de clientes automáticos se puede atribuir a un cliente y, si es un agente, a la
  persona representada.
- **SC-006**: El 100 % de las lecturas de datos del propietario se puede atribuir a una persona concreta.
- **SC-007**: Ninguna persona con acceso tiene que cambiar nada para seguir trabajando el día de la activación.
- **SC-008**: Con un cliente automático al máximo de su límite, las pantallas del mostrador responden igual de rápido
  que sin él (diferencia inferior al 10 %).
- **SC-009**: Un cliente dado de baja deja de obtener datos en 15 minutos o menos en todas las pruebas.

## Assumptions

- **OAuth con el proveedor actual.** «Implementar OAuth como parte del sistema» se entiende como que la API lo exige y
  comprueba, con Microsoft Entra ID como emisor. La autenticación propia ya se descartó en ADR-06.
- **Escritura con actos reservados.** «Permitir también escribir» se aplica a todo lo que se puede deshacer. Lo reservado
  sale de la constitución y de SPEC §9.3 (las decisiones legales son del motor de reglas y de la persona). Que un agente
  pudiera dispensar o finalizar exigiría cambiar antes la constitución.
- **Sin datos personales para agentes y servicios.** SPEC §9.2 prohíbe enviarlos a servicios no declarados, y lo que lee
  un agente llega a su proveedor de IA. Se excluyen también los datos del veterinario y del personal.
- **Un agente siempre representa a una persona.** Un programa de IA que funcione solo se da de alta como servicio.
- «Otros servicios del mismo sistema» son los de la empresa en su Azure. Los trabajos internos de la app siguen como
  están y no pasan por la API.
- Los psicótropos se pueden consultar con su permiso de área, siempre sin la identidad de quien los retira. Ese permiso
  se exige en todas las áreas: si no, bastaría con mirar la trazabilidad para saltárselo.
- Administración da de alta y de baja los clientes con una operación de la propia API, con doble factor; no hace falta
  una pantalla en esta versión.
- La API existente se completa; no se crea otra en paralelo ni se cambia lo que usa hoy la pantalla.

**Fuera de alcance**: actos reservados hechos por agentes o servicios, un servidor MCP u otro conector específico para agentes, acceso
a terceros ajenos a la empresa, un servidor de identidad propio, avisos automáticos a otros sistemas y una pantalla para
gestionar clientes.

## Dependencias

- **Protección de datos**: el Registro de Actividades de Tratamiento MUST revisarse antes de activar agentes en
  producción. Aunque no reciban campos personales, los registros quedan asociados a identificadores internos.
- **specs/023** (en otra rama, sin fusionar al redactar esto): vía controlada para el DNI completo. FR-026 la da por
  hecha.
- **specs/024** (en otra rama): búsqueda de recetas pendientes de pedido. La planificación MUST comprobar si la consulta
  de recetas de FR-018 puede compartirla.
- **Entra ID**: hace falta que quien administra la cuenta de la empresa registre los agentes y servicios.
- **Documentos por actualizar**: SPEC.md §7 y §9, ADR-06 (o una ADR nueva) y el glosario.
