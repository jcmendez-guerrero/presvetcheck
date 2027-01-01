# Feature Specification: Trazabilidad de medicamentos por lote (origen, destino, informe y vista gráfica)

**Feature Branch**: `022-medicine-lot-traceability`

**Created**: 2026-12-19

**Status**: Draft

**Input**: User description: "I want to implement a tracebility feature so we can check easy where a medicine came from,
where it goes with reports and search features so if any report within the 5 years legal hold and also a visual way to
check it"

## Contexto

La app ya guarda por separado lo necesario para seguir un medicamento: las entradas con su proveedor y albarán, las
dispensaciones con y sin receta, las bajas, las retiradas y los registros anteriores importados. Pero responder a
«¿de dónde vino este lote y a dónde ha ido?» obliga hoy a sacar varios registros por periodos y cruzarlos a mano.

Esta funcionalidad reúne esos datos **por medicamento y lote**, en todo el tiempo que se conservan (5 años), en tres
formas: una búsqueda, una vista gráfica del recorrido y un informe para entregar. Es de **solo consulta**: no crea,
corrige ni borra ningún registro.

**Límite con specs/020** (tabla de registros navegable): su ficha muestra un medicamento _dentro del periodo elegido_.
Aquí se sigue _un lote de principio a fin_, sin elegir periodo, con su origen, sus destinos y su informe.

## Clarifications

### Session 2026-12-19

- Q: ¿Quién puede consultar la lista de contactos de un lote? → A: también el personal empleado, además de la veterinaria
  responsable y administración. Se mantienen el motivo obligatorio y la auditoría.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Buscar un lote y ver de dónde vino y a dónde fue (Priority: P1)

Llega una inspección, una alerta sanitaria o una pregunta de un cliente sobre un envase. La persona abre
«Trazabilidad», escanea el envase o escribe lo que sabe (lote, código nacional, nombre, albarán, receta…) y ve el
recorrido completo: de qué proveedor y albarán entró, y cada salida con su fecha, unidades y referencia.

**Why this priority**: es la necesidad principal. Por sí sola ya sustituye el cruce manual de registros.

**Independent Test**: con un lote que tiene una entrada de 10 envases, una salida con receta de 2, una venta sin receta
de 1 y una retirada de 3, buscarlo y comprobar el proveedor, el albarán, las tres salidas y un saldo de 4.

**Acceptance Scenarios**:

1. **Given** un lote recibido en la app, **When** se busca por su número, **Then** se ven el medicamento, la caducidad,
   y cada entrada con su proveedor, número de albarán, fecha y unidades.
2. **Given** ese lote con salidas, **When** se abre su recorrido, **Then** se ven todas las dispensaciones con receta,
   las ventas sin receta (presenciales y online), las retiradas y las demás bajas, con fecha, unidades y referencia.
3. **Given** un envase con código que incluye lote, **When** se escanea, **Then** se abre directamente el recorrido de
   ese medicamento y lote.
4. **Given** un número de lote que existe en dos medicamentos distintos, **When** se busca, **Then** la app muestra los
   dos y pide elegir; nunca mezcla sus movimientos.
5. **Given** el número de un albarán, una receta o una retirada, **When** se busca, **Then** se listan los lotes que
   figuran en ese documento y se puede abrir el recorrido de cada uno.
6. **Given** un movimiento del recorrido, **When** se pulsa su referencia, **Then** se abre el documento de origen
   (recepción, receta o retirada) si el perfil de la persona puede verlo.
7. **Given** una búsqueda sin resultados, **When** termina, **Then** la app dice que no consta en los registros
   conservados, desde qué fecha se conservan y qué otros datos se pueden probar.

---

### User Story 2 - Informe de trazabilidad para entregar (Priority: P1)

La persona responsable recibe un requerimiento sobre un lote de los últimos 5 años. Desde el recorrido genera un
informe que puede imprimir o descargar y entregar a la autoridad o al proveedor, sin datos personales salvo que los
pida expresamente.

**Why this priority**: los registros se conservan precisamente para ponerlos a disposición de las autoridades.

**Independent Test**: generar el informe de un lote con entradas, salidas y una anulación, y comprobar que sus líneas y
totales coinciden con los registros de entradas, salidas y bajas, y que no lleva datos del propietario.

**Acceptance Scenarios**:

1. **Given** el recorrido de un lote, **When** se pide el informe, **Then** se obtiene un documento imprimible y una
   hoja de cálculo con medicamento, lote, caducidad, entradas, salidas, bajas, totales y saldo.
2. **Given** un informe, **When** se lee, **Then** indica quién lo generó, cuándo, qué se buscó, desde qué fecha hay
   registros y los avisos del recorrido (p. ej. «No consta la entrada»).
3. **Given** un movimiento de hace 4 años y 11 meses, **When** se genera el informe de su lote, **Then** aparece igual
   que uno reciente.
4. **Given** un informe pedido sin más opciones, **When** se genera, **Then** no contiene ningún dato del propietario.

---

### User Story 3 - Ver el recorrido de forma gráfica (Priority: P2)

En lugar de leer una lista, la persona ve un esquema de izquierda a derecha: proveedor y albarán → lote → destinos
(con receta, sin receta, online, retiradas, otras bajas y lo que queda según los registros), con las unidades de cada
tramo. Puede pulsar un grupo para ver los movimientos que lo forman.

**Why this priority**: lo pide expresamente el usuario y hace evidente lo que falta o no cuadra, pero necesita los datos
de la historia 1.

**Independent Test**: abrir el esquema del lote de la historia 1 y comprobar que las unidades de cada tramo coinciden
con la lista, y que al pulsar «Con receta» se ven sus movimientos.

**Acceptance Scenarios**:

1. **Given** un lote con una entrada y varios tipos de salida, **When** se abre la vista gráfica, **Then** cada origen y
   cada tipo de destino aparece con sus unidades, y el total de cada tramo coincide con la lista.
2. **Given** un lote con cientos de salidas, **When** se abre, **Then** las salidas aparecen agrupadas por tipo y el
   esquema sigue siendo legible; al pulsar un grupo se ve su detalle.
3. **Given** un lote con salidas pero sin entrada registrada, **When** se abre, **Then** el origen aparece como «No
   consta la entrada», distinguible sin depender del color.
4. **Given** una persona que usa teclado o lector de pantalla, **When** consulta el recorrido, **Then** obtiene la misma
   información en forma de lista.

---

### User Story 4 - Localizar a quién se entregó un lote afectado (Priority: P2)

> **Sustituido por [specs/036](../036-traceability-recipient/spec.md)** (2026-12-29): el recorrido de un lote muestra a la
> persona destinataria sin pedir un motivo, y cada acceso queda apuntado. También sustituye FR-019 a FR-021 y SC-006.

Ante una alerta sanitaria, el personal necesita avisar a las personas que recibieron envases del lote.
Desde el recorrido pide los datos de contacto, indica el motivo y obtiene la lista de entregas con contacto conocido y
las que no lo tienen.

**Why this priority**: es el caso más urgente para la salud animal, pero poco frecuente y con datos personales, por lo
que va separado de la consulta normal.

**Independent Test**: con un lote de tres entregas, dos con contacto, pedir la lista con un motivo y comprobar que salen
las dos con sus datos, que la tercera consta como «Sin datos de contacto» y que la consulta queda en la auditoría.

**Acceptance Scenarios**:

1. **Given** un lote con entregas, **When** una persona empleada, la veterinaria responsable o administración pide los
   contactos e indica el motivo, **Then** ve nombre y teléfono de cada persona propietaria que consta, junto a la fecha y las unidades.
2. **Given** una venta sin receta sin datos de la persona, **When** se muestra la lista, **Then** aparece como «Sin
   datos de contacto», con sus unidades, para saber cuánto queda sin localizar.
3. **Given** una persona que pide los contactos sin indicar el motivo, **When** lo intenta, **Then** no los obtiene, ni
   desde la pantalla ni por otra vía de esta funcionalidad.
4. **Given** una consulta de contactos, **When** se realiza, **Then** queda en la auditoría quién, cuándo, de qué lote y
   por qué, sin copiar en ella los datos personales.

### Edge Cases

- **Mismo lote en varias entradas o de varios proveedores**: se muestran todas como orígenes posibles. La app no
  atribuye una salida a una entrada concreta, salvo que el número de serie del envase conste en ambas.
- **Salida sin entrada** (compras anteriores a la app sin importar, o entrada ya eliminada por antigüedad): se muestra
  la salida y el aviso «No consta la entrada en los registros conservados». Nunca se supone un proveedor.
- **Entrada o salida sin lote o sin código nacional** (p. ej. importadas): no se asigna a ningún lote por parecido. Se
  encuentra por los datos que tenga, el recorrido del lote avisa de que los hay y el del medicamento los incluye
  (FR-007b).
- **Más salidas que entradas**: el saldo negativo se muestra con un aviso; no se corrige ni se oculta.
- **Anulaciones** (y ajustes de entrada, cuando el registro los incluya): se ven la línea original y su corrección; los totales cuentan el resultado final.
- **Importaciones anuladas y recepciones abiertas o descartadas**: no cuentan ni aparecen como entradas.
- **Retirada con su movimiento de stock vinculado**: cuenta una sola vez.
- **Dispensación fraccionada**: las fracciones se indican aparte y no se convierten en envases completos.
- **Altas manuales y entregas registradas con posterioridad**: aparecen en la fecha en que ocurrieron, con su marca.
- **Sustitución**: el recorrido es el del medicamento entregado; se indica cuál era el prescrito.
- **Distinta caducidad para el mismo medicamento y lote**: se muestra un aviso con las caducidades encontradas.
- **Lote escrito con otras mayúsculas o con espacios alrededor**: se considera el mismo. Cualquier otra diferencia (0/O,
  guiones) es otro lote, que puede ofrecerse como parecido pero nunca se une solo.
- **Datos de más de 5 años**: la búsqueda solo encuentra lo que se conserva; lo ya eliminado no se reconstruye.

## Requirements _(mandatory)_

### Functional Requirements

**Búsqueda**

- **FR-001**: La app MUST ofrecer una página «Trazabilidad» con un único buscador que admita lote, código nacional,
  nombre del medicamento, número de serie, proveedor y número de albarán, de receta o de retirada.
- **FR-002**: El buscador MUST admitir el escaneo del código del envase y, si contiene medicamento y lote, MUST abrir su
  recorrido directamente.
- **FR-003**: La búsqueda MUST abarcar todos los registros conservados sin obligar a elegir periodo, y MUST permitir
  acotar los resultados por fechas.
- **FR-004**: La búsqueda MUST ignorar mayúsculas y espacios sobrantes en todos los campos, y tildes en los nombres.
- **FR-005**: Los resultados MUST agruparse por medicamento y lote, con caducidad, primer y último movimiento y saldo; un
  mismo número de lote en medicamentos distintos MUST aparecer como resultados distintos.
- **FR-006**: La app MUST NOT ofrecer la búsqueda por datos del propietario.

**Recorrido**

- **FR-007**: El recorrido de un medicamento y lote MUST incluir las entradas (con sus ajustes, cuando el registro de entradas los incluya), las dispensaciones con y sin
  receta, las retiradas, las demás bajas justificadas y los registros importados vigentes.
- **FR-007b**: Como el lote no siempre consta, MUST poder verse también el recorrido de un medicamento completo, sin
  indicar lote: todos sus movimientos, también los que no lo tienen, y un resumen por lote con sus totales y saldo,
  desde el que se abre cada uno. Los movimientos sin lote MUST mostrarse aparte y no asignarse a ninguno. Escanear un
  envase sin lote MUST abrir este recorrido, y el informe de FR-017 MUST poder sacarse de él.
- **FR-008**: Cada movimiento MUST mostrar fecha, tipo, unidades, referencia, persona empleada que lo registró cuando
  conste y si es importado o anulado; las entradas MUST mostrar además el proveedor.
- **FR-009**: El recorrido MUST mostrar el total de entradas, salidas y bajas y el **saldo según los registros**, e
  indicar que no es el stock actual de la tienda.
- **FR-010**: Las anulaciones (y los ajustes, cuando el registro de entradas los incluya) MUST verse junto a su original y los totales MUST contar cada unidad una sola
  vez, con los mismos criterios que los registros oficiales de la app.
- **FR-011**: La app MUST relacionar entradas y salidas por medicamento y lote, y MUST afirmar que un envase concreto
  salió de una entrada concreta solo si su número de serie consta en ambas.
- **FR-012**: La app MUST avisar cuando no conste la entrada, el saldo sea negativo, haya caducidades distintas para el
  lote o existan movimientos del medicamento sin lote.
- **FR-013**: Desde cada movimiento MUST poder abrirse su documento de origen, con los permisos que ya tiene ese
  documento.

**Vista gráfica**

- **FR-014**: El recorrido MUST poder verse como un esquema origen → lote → destinos, con las unidades de cada tramo y
  los destinos agrupados por tipo; cada grupo MUST poder abrirse para ver sus movimientos.
- **FR-015**: El esquema y la lista MUST mostrar los mismos totales y avisos, y la lista MUST contener toda la
  información del esquema para quien no pueda usarlo.
- **FR-016**: Ningún dato ni aviso MUST depender solo del color, y todo MUST poder usarse con teclado.

**Informe**

- **FR-017**: Desde el recorrido MUST poder generarse un informe del lote imprimible y en hoja de cálculo, con los datos
  de FR-007 a FR-012.
- **FR-018**: El informe MUST indicar quién y cuándo lo generó, el medicamento y lote, y la fecha desde la que se
  conservan registros.
- **FR-019** _(sustituido por specs/036)_: El informe MUST NOT incluir datos del propietario. La lista de contactos (FR-020) es un documento aparte.

**Datos personales y permisos**

- **FR-020** _(sustituido por specs/036)_: El personal empleado, la veterinaria responsable y administración MUST poder consultar y descargar, para un lote, el nombre y
  el teléfono de las personas propietarias que constan en sus entregas, indicando antes un motivo; las entregas sin datos
  MUST aparecer contadas como tales. El DNI y la dirección MUST NOT incluirse.
- **FR-021** _(sustituido por specs/036)_: El permiso y el motivo de FR-020 MUST comprobarse en el sistema y no solo en la pantalla, y cada consulta MUST quedar
  en la auditoría con autor, fecha, lote y motivo, sin datos personales.
- **FR-022**: El resto de la funcionalidad MUST estar disponible para los perfiles que hoy pueden leer los registros.
- **FR-023**: Los datos personales MUST NOT aparecer en trazas, errores, telemetría ni direcciones de página.

**Conservación**

- **FR-024**: Todo movimiento dentro del plazo legal de 5 años MUST poder encontrarse e incluirse en el informe.
- **FR-025**: La funcionalidad MUST NOT alargar la conservación: no guarda copias de los recorridos, informes ni listas
  de contactos, y MUST NOT modificar ni borrar registros.

**Textos**

- **FR-026**: Los textos MUST estar en castellano claro para personal no técnico («Código nacional», no «CN»), y los
  términos nuevos MUST añadirse al glosario y a la Ayuda.

### Key Entities

- **Lote trazado**: un medicamento (código nacional) y un número de lote, con su caducidad. Es la unidad que se busca y
  se sigue; se calcula a partir de los registros y no se guarda.
- **Origen**: una entrada del lote: proveedor, albarán, fecha y unidades (con sus ajustes, cuando el registro de entradas los incluya).
- **Destino**: una salida del lote: dispensación con receta, venta sin receta presencial u online, retirada u otra baja.
- **Saldo según los registros**: entradas menos salidas y bajas vigentes, en envases completos.
- **Aviso de trazabilidad**: algo que falta o no cuadra en el recorrido (FR-012).
- **Informe de trazabilidad**: copia entregable del recorrido en un momento dado, sin datos personales.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Una persona que tiene el envase o su número de lote llega a su proveedor y a la lista de destinos en menos
  de 30 segundos.
- **SC-002**: El informe de cualquier lote con movimientos en los últimos 5 años se obtiene en menos de 2 minutos desde
  que se abre la página.
- **SC-003**: Con 5 años de registros, el 95 % de las búsquedas y recorridos se muestran en menos de 3 segundos.
- **SC-004**: En un conjunto de lotes de prueba que cubre todos los tipos de movimiento, los totales coinciden al 100 %
  con los registros de entradas, salidas y bajas del mismo intervalo.
- **SC-005**: En el 100 % de los casos en que no consta la entrada, el recorrido y el informe lo dicen; en ninguno se
  muestra un proveedor supuesto.
- **SC-006** _(sustituido por specs/036)_: Ningún informe de trazabilidad contiene datos del propietario, y el 100 % de las consultas de contactos
  queda en la auditoría.
- **SC-007**: En una prueba con el personal, al menos 4 de cada 5 personas responden sin ayuda a «¿de qué proveedor vino
  este lote y cuántos envases se han entregado?» usando la vista gráfica.

## Assumptions

- La frase sobre los 5 años se interpreta así: ante cualquier requerimiento, alerta o reclamación dentro del plazo legal
  de conservación, la app debe poder encontrar los datos y emitir el informe.
- «A dónde va» significa el tipo de salida y su documento (receta, venta, retirada, baja). Saber qué persona lo recibió
  es un caso aparte (historia 4), con permiso, motivo y auditoría.
- La lista de contactos está disponible para los mismos perfiles que leen los registros (decisión del 2026-12-19). Por ser
  una consulta de datos personales en bloque, exige un motivo y queda en la auditoría.
- El seguimiento es por medicamento y lote. El número de serie solo está en parte de los registros y se usa cuando
  consta.
- El plazo y el borrado a los 5 años siguen como están. Una entrada puede haberse eliminado cuando su salida aún se
  conserva; el recorrido lo indica como entrada que no consta.
- La app no permite hoy ajustar las unidades de una entrada finalizada. Cuando exista, el ajuste contará en el registro de
  entradas y, con él, en el recorrido.
- Las entradas de stock justificadas con un motivo (altas) se muestran aparte y suman en el saldo, pero no indican
  proveedor.
- Los datos salen de los registros de la app. Los movimientos de la tienda que aún no están justificados no cuentan como
  salidas, igual que en los registros actuales.

**Fuera de alcance**: avisar a las personas propietarias desde la app, iniciar retiradas desde el recorrido, recibir
alertas sanitarias de forma automática, comunicar datos a las autoridades por vía electrónica, mostrar el stock actual de
la tienda, seguir productos que no son medicamentos y programar informes periódicos de trazabilidad.

## Dependencias

- Registros de entradas, salidas, bajas, retiradas (specs/018) e importados, y sus criterios de cómputo.
- specs/020 (en otra rama, sin fusionar al redactar esto) agrupa movimientos por lote para su ficha. La planificación
  MUST comprobar si ese cálculo se puede compartir, para que ambas vistas den los mismos totales.
