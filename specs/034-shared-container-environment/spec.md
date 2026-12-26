# Feature Specification: Mover la aplicación al entorno de contenedores compartido

**Feature Branch**: `034-shared-container-environment`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "Move presvetcheck from its own Container Apps environment into the shared one, so the old environment can be deleted. No functional change to the app." (La petición completa incluye identificadores reales de recursos; aquí no se copian porque el repositorio es público. Están en el fichero local de parámetros y en Confluence.)

## Clarifications

### Session 2026-12-26

- Q: ¿Cómo accede la aplicación nueva al almacén de imágenes? → A: Se admite la subred del entorno compartido en el cortafuegos del almacén.
- Q: ¿Cuándo pasan los horarios y las publicaciones al entorno nuevo? → A: En la ventana del dominio. Hasta entonces funcionan los dos juegos de tareas.

## Contexto

La aplicación y sus 11 tareas (7 programadas y 4 manuales) se ejecutan en un entorno propio. Ya existe un entorno
compartido, y mantener los dos no aporta nada. Ni la aplicación ni las tareas pueden cambiar de entorno: hay que crear
otras nuevas con otro nombre, comprobarlas y después mover el dominio.

Situación comprobada en modo lectura el 2026-12-26:

| Aspecto                           | Hoy                                                                                             |
| --------------------------------- | ----------------------------------------------------------------------------------------------- |
| Almacén de recetas y albaranes    | Solo admite la red del entorno antiguo y una IP. El entorno compartido **no tiene acceso**      |
| Inicio de sesión                  | Solo están registradas la dirección del dominio propio y la de la aplicación antigua            |
| Escritura de entradas en Siweb360 | **Encendida**, con fecha de corte. Si no se indica al desplegar, la plantilla la apaga          |
| Fichero local de parámetros       | Le faltan los dominios (obligatorio) y dos opciones que ya están en la plantilla de ejemplo     |
| Dominio propio                    | Apunta a la aplicación antigua. El entorno compartido todavía no tiene certificados gestionados |

## User Scenarios & Testing _(mandatory)_

### User Story 1 - La aplicación funciona igual en el entorno compartido (Priority: P1)

La persona responsable del sistema abre la aplicación nueva en la dirección propia del entorno compartido, inicia sesión
y trabaja con los mismos datos. Mientras tanto, el personal sigue usando la aplicación antigua en el dominio de siempre.

**Why this priority**: sin una aplicación nueva comprobada no se puede mover el dominio ni borrar nada.

**Independent Test**: abrir la dirección nueva, iniciar sesión, consultar un registro existente y abrir la imagen de una
receta ya guardada.

**Acceptance Scenarios**:

1. **Given** la aplicación nueva desplegada, **When** se abre su dirección sin sesión, **Then** pide iniciar sesión y, al completarlo, muestra la aplicación con el rol de la persona.
2. **Given** una sesión iniciada en la aplicación nueva, **When** se consulta un registro existente, **Then** se ven los mismos datos que en la antigua.
3. **Given** una receta con imagen guardada, **When** se abre desde la aplicación nueva, **Then** la imagen se muestra.
4. **Given** la aplicación nueva en marcha, **When** el personal entra por el dominio de siempre, **Then** sigue llegando a la antigua sin interrupción.
5. **Given** las dos configuraciones, **When** se comparan, **Then** solo difieren el nombre, el entorno, la dirección, el dominio propio y las diferencias sin efecto admitidas en FR-005a.

---

### User Story 2 - Las tareas se ejecutan en el entorno compartido (Priority: P1)

Las 11 tareas existen en el entorno compartido con el mismo horario, identidad y configuración, y ningún trabajo
programado se pierde. Mientras convivan los dos juegos, la ejecución doble no altera el stock ni los registros.

**Why this priority**: las tareas envían entradas de stock a Siweb360 y borran datos caducados. Un hueco o una ejecución
doble afecta a datos reales.

**Independent Test**: ejecutar una tarea programada en el entorno compartido, ver que termina bien y revisar qué juego de
tareas tiene el horario activo.

**Acceptance Scenarios**:

1. **Given** las tareas nuevas desplegadas, **When** se comparan con las antiguas, **Then** coinciden las 11 en horario, identidad, orden, límites y configuración, salvo lo admitido en FR-005a.
2. **Given** una tarea programada nueva, **When** se ejecuta, **Then** termina correctamente y su registro se puede consultar.
3. **Given** los dos juegos de tareas, **When** llega la hora de una programación, **Then** se ejecutan los dos hasta la ventana del dominio, sin enviar dos veces ninguna entrada de stock.
4. **Given** el dominio ya movido, **When** llega la hora de una programación, **Then** solo se ejecuta la tarea nueva.

---

### User Story 3 - Mover el dominio en la ventana elegida (Priority: P2)

La persona responsable recibe los registros DNS exactos y las órdenes, en orden, para mover el dominio y su certificado
cuando quiera, con comprobaciones y una marcha atrás.

**Why this priority**: es el paso que ve el personal. Depende de las historias 1 y 2 y lo ejecuta la persona responsable.

**Independent Test**: revisar que cada paso indica qué se ejecuta, qué resultado se espera y cómo se deshace.

**Acceptance Scenarios**:

1. **Given** la aplicación nueva comprobada, **When** se entrega el procedimiento, **Then** incluye los registros DNS actuales y nuevos, las órdenes en orden, la interrupción prevista y la marcha atrás.
2. **Given** el dominio ya movido, **When** el personal entra por la dirección de siempre, **Then** llega a la aplicación nueva con certificado válido e inicia sesión.
3. **Given** un fallo durante la ventana, **When** se sigue la marcha atrás, **Then** el dominio vuelve a la aplicación antigua, que sigue existiendo.

---

### User Story 4 - Repetir el despliegue desde la documentación (Priority: P3)

Quien mantiene el sistema puede desplegar desde cero o repetir el despliegue con la documentación, sin crear un entorno
ni una subred, y la publicación automática actualiza la aplicación y las tareas correctas.

**Why this priority**: evita que un despliegue posterior vuelva a crear lo que se quiere eliminar.

**Independent Test**: seguir la documentación con una simulación del despliegue y ver que no propone crear entorno ni subred.

**Acceptance Scenarios**:

1. **Given** la documentación actualizada, **When** se simula el despliegue, **Then** no aparecen ni un entorno ni una subred nuevos.
2. **Given** las variables de publicación actualizadas, **When** se publica una versión, **Then** se actualizan la aplicación y las 11 tareas nuevas.

### Edge Cases

- **Ejecución doble durante la convivencia** (según el código, 2026-12-26):
  - Envíos a Siweb360: cada operación la toma una sola tarea, así que no se duplica.
  - Datos de CIMAVet y borrado por retención: repetirlos no cambia el resultado.
  - Conciliación diaria de ventas: si las dos coinciden, puede quedar repetida alguna discrepancia.
  - Reporte semanal: aparece dos veces en el historial, con el mismo fichero.
  - Conciliación semanal de contactos: si coinciden, una de las dos termina con error porque ya hay otra en curso.
- **Otras aplicaciones en la subred compartida**: el cambio de FR-007 modifica cómo llegan todas ellas al almacenamiento. Antes de aplicarlo hay que comprobar que ninguna depende de un almacén que solo la admite por su IP pública.
- **Almacén inaccesible**: la aplicación puede arrancar, iniciar sesión y leer la base de datos aunque no llegue al almacén. Por eso la comprobación debe abrir una imagen guardada.
- **Opciones activas sin indicar**: si falta alguna, se apagaría sin aviso (por ejemplo, la escritura de entradas). La simulación debe compararse con la configuración activa.
- **Nombres demasiado largos**: las tareas admiten 32 caracteres. Con los nombres actuales, el sufijo nuevo puede tener 3 como máximo.
- **Versiones distintas**: si se publica una versión con cambios en la base de datos mientras conviven las dos aplicaciones, la que no se actualiza puede fallar.
- **Certificado aún no emitido**: si tarda durante la ventana, el dominio puede mostrar un aviso de seguridad. El procedimiento debe reducir ese tiempo y decir cuándo volver atrás.
- **Móviles emparejados**: un código QR generado antes de mover el dominio puede apuntar a la dirección anterior y habría que generar otro.
- **Borrado posterior**: el grupo de recursos del proyecto contiene también la base de datos y los registros que usa el entorno compartido. No se puede borrar el grupo entero.

## Requirements _(mandatory)_

### Functional Requirements

**Despliegue**

- **FR-001**: El despliegue MUST usar un entorno existente, indicado como parámetro, para la aplicación y las 11 tareas.
- **FR-002**: El despliegue MUST NOT crear ni modificar un entorno de contenedores ni la subred del entorno antiguo.
- **FR-003**: La aplicación y las tareas nuevas MUST crearse con nombres distintos, en el mismo grupo de recursos y sin cambiar las antiguas al crearlas.
- **FR-004**: La aplicación nueva MUST conservar identidad, secretos, inicio de sesión, rutas públicas, reglas de escalado, recursos, sondas y opciones **activas** de la antigua.
- **FR-005**: Cada tarea nueva MUST conservar tipo, horario, identidad, orden, límites y opciones de la antigua.
- **FR-005a**: Solo se admiten diferencias de opciones sin efecto en el funcionamiento, y MUST quedar justificadas una a una en [research.md](./research.md) (R4). Cualquier otra diferencia detiene el despliegue.
- **FR-006**: Antes de cualquier despliegue MUST mostrarse el resultado de la simulación a la persona responsable y esperar su aprobación.
- **FR-007**: La aplicación nueva MUST leer y guardar imágenes de recetas y albaranes. Para ello se autoriza la subred del entorno compartido en el cortafuegos del almacén, sin retirar los accesos actuales y sin abrirlo a otras redes.
- **FR-008**: El inicio de sesión MUST admitir la dirección de la aplicación nueva sin retirar las ya registradas.

**Convivencia**

- **FR-009**: Hasta la ventana del dominio MUST seguir activos los dos juegos de tareas programadas, y las publicaciones automáticas MUST seguir yendo a la aplicación y las tareas antiguas.
- **FR-009a**: En la ventana del dominio MUST pasar las publicaciones a la aplicación y las tareas nuevas y MUST quedar detenidos los horarios antiguos, sin borrar esas tareas.
- **FR-009b**: Antes de mover el dominio, la aplicación y las tareas nuevas MUST tener la misma versión que las antiguas. Si se ha publicado algo durante la convivencia, se igualan primero.
- **FR-010**: La aplicación, las tareas, el entorno y la subred antiguos MUST NOT borrarse en este trabajo.
- **FR-011**: La base de datos, el almacén de claves y el entorno compartido MUST NOT cambiar al desplegar. El único cambio de red autorizado es el de FR-007: habilitar el acceso al almacenamiento en la subred compartida y admitirla en el almacén, conservando el resto de su configuración. El certificado del dominio, que se guarda en el entorno compartido, lo crea la persona responsable en su ventana.

**Dominio y documentación**

- **FR-012**: El dominio propio MUST seguir en la aplicación antigua hasta que la persona responsable ejecute el procedimiento.
- **FR-013**: El procedimiento MUST incluir registros DNS exactos, órdenes en secuencia, comprobaciones, interrupción prevista y marcha atrás. Los valores reales MUST entregarse fuera del repositorio.
- **FR-014**: La documentación MUST recoger el parámetro nuevo, los nombres nuevos, las variables de publicación y la primera puesta en marcha.
- **FR-015**: Ningún fichero versionado MUST contener identificadores ni nombres reales de recursos. El fichero de ejemplo usa marcadores.
- **FR-016**: Al terminar MUST entregarse un informe con lo que ha cambiado, lo que no se ha podido comprobar y los pasos del dominio.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Una persona autorizada inicia sesión en la dirección nueva y consulta un registro y una imagen existentes al primer intento.
- **SC-002**: El 100 % de las opciones activas de la aplicación y de las 11 tareas coincide entre lo antiguo y lo nuevo, salvo las diferencias previstas.
- **SC-003**: Al menos una tarea programada termina correctamente en el entorno compartido.
- **SC-004**: El personal no sufre ninguna interrupción antes de la ventana del dominio.
- **SC-005**: Ninguna entrada de stock se envía dos veces ni se pierde por la convivencia, y tras la ventana solo queda activo un juego de horarios.
- **SC-006**: La simulación del despliegue propone cero entornos nuevos, cero subredes nuevas y cero borrados.
- **SC-007**: Una revisión de los ficheros versionados encuentra cero identificadores o nombres reales nuevos.
- **SC-008**: Confirmado el cambio, el entorno antiguo se puede borrar sin que la aplicación nueva deje de funcionar.

## Assumptions

- «Sin cambios funcionales» incluye las imágenes de recetas y albaranes, aunque la petición solo cite la base de datos y las claves.
- La referencia es la configuración activa en Azure, no los valores por defecto de la plantilla.
- La aplicación nueva arranca con la misma versión que esté activa en la antigua.
- Añadir la dirección nueva al registro de inicio de sesión forma parte del trabajo. Se pedirá confirmación antes de hacerlo.
- Los registros técnicos de la aplicación nueva irán al destino del entorno compartido. La telemetría conserva su destino actual.
- La convivencia será corta. Las discrepancias o reportes repetidos que deje se aceptan y se revisan a mano.
- La persona responsable ejecuta el movimiento del dominio y los borrados.
- El despliegue genérico de `infra/main.bicep` (dev/prod) queda fuera del alcance.
