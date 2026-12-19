# Feature Specification: Albarán de retirada de medicamentos

**Feature Branch**: `018-medicine-withdrawal-note`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "There is no way to register the medicines that are removed for example because are
returned, sanitary alert or expired, it exist as registry, but not as way to do it. Furthermore this registry is like a
delivery note so it need to have Quantity, Name of the Medicine (according to cimavet), Expiration, lot, Codigo
Nacional, Reason to retire it and the provider which it comes from if known that from the entries register."

## Contexto

Hoy el **registro de bajas** existe (specs/011, FR-009d), pero solo se llena de forma indirecta: alguien da una salida
de stock a mano en Siweb360, la conciliación nocturna la deja en la bandeja «Movimientos sin justificar» y otra persona
la justifica con un motivo. No hay ningún sitio en la app donde el personal **inicie** una retirada (devolución a
proveedor, alerta sanitaria, caducado…), y la baja resultante no lleva ni la caducidad ni el proveedor de origen.

Esta feature añade la **retirada** como documento propio, con forma de albarán: una cabecera y una o varias líneas,
cada una con cantidad, nombre del medicamento según CIMAVet, código nacional, lote, caducidad, motivo y proveedor de
origen cuando se conozca por el registro de entradas.

## Clarifications

### Session 2026-12-16

- Q: ¿Quién descuenta el stock en Siweb360 al registrar una retirada? → A: Es opcional por línea, como en las
  recepciones: una casilla «Actualizar stock en Siweb360». Marcada, la app da la salida en Siweb360; desmarcada, la
  persona la da a mano y la conciliación la vincula. Exige enmendar la constitución (ver Dependencias).
- Q (2026-12-19): ¿Hasta cuándo se vincula una salida dada a mano? → A: sin límite después de registrar la retirada (el
  aviso de «pendiente» sale al acabar el plazo, así que quien lo atiende llega más tarde); antes de registrarla, solo
  dentro del plazo.
- Q (2026-12-19): ¿Qué pasa con los movimientos de Siweb360 de una retirada anulada? → A: la salida que escribió la app se
  vincula igual por su referencia, y la entrada dada a mano después de anular se vincula a la misma línea. Así ninguna
  de las dos necesita un motivo que las cuente otra vez en los registros.
- Q: ¿Cómo se registran las retiradas hechas fuera de la app? → A: También se pueden importar desde un fichero, como
  las entradas y salidas anteriores a la app.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Registrar una retirada con su albarán (Priority: P1)

Una persona del equipo tiene en la mano envases que deben salir del stock: caducados, afectados por una alerta
sanitaria o que se devuelven al proveedor. En la app abre «Nueva retirada», escanea o teclea el código nacional de cada
envase, elige el lote, indica cuántos envases retira y el motivo, deja marcada o desmarca la casilla «Actualizar stock
en Siweb360» de cada línea y confirma. La app le muestra el albarán de retirada
con un número propio, listo para imprimir o descargar y entregar con la mercancía.

**Why this priority**: es lo que hoy falta. Sin esto, la única vía para que una retirada conste es hacer el ajuste en
Siweb360 y esperar a que alguien lo justifique después, sin caducidad ni proveedor.

**Independent Test**: con un medicamento recibido en la app (lote y caducidad conocidos), registrar una retirada de
2 envases por «Caducado» y comprobar que el albarán muestra cantidad, nombre CIMAVet, código nacional, lote, caducidad,
motivo y proveedor, y que el registro de bajas del día incluye la línea.

**Acceptance Scenarios**:

1. **Given** un código nacional que existe en CIMAVet, **When** la persona lo escanea o lo teclea, **Then** la línea
   muestra el nombre del medicamento tal como figura en CIMAVet y no se puede editar a mano.
2. **Given** el registro de entradas tiene ese código nacional con uno o varios lotes, **When** la persona elige un
   lote, **Then** la caducidad y el proveedor se rellenan solos con los de la entrada de ese lote.
3. **Given** el lote no aparece en el registro de entradas, **When** la persona lo teclea, **Then** debe teclear también
   la caducidad, y el proveedor queda como «Desconocido» (puede elegir uno de la lista de proveedores si lo sabe).
4. **Given** un albarán con todas sus líneas completas, **When** la persona confirma, **Then** recibe un número de
   retirada, el albarán queda guardado con su autor y fecha y puede imprimirlo o descargarlo.
5. **Given** un albarán confirmado, **When** alguien intenta modificar una línea, **Then** no puede: solo puede anularlo
   con un motivo, y la anulación queda como un movimiento nuevo.
6. **Given** una línea nueva, **When** se añade, **Then** la casilla «Actualizar stock en Siweb360» aparece marcada por
   defecto, con la misma ayuda que en las recepciones, y la persona puede desmarcarla.

---

### User Story 2 - La retirada llega sola a los registros y a la conciliación (Priority: P1)

La retirada debe constar en el registro de bajas (y, si es psicótropo, en el de psicótropos) y el stock de Siweb360
debe bajar sin que el movimiento acabe también en «Movimientos sin justificar».

**Why this priority**: sin esto, cada retirada aparecería dos veces (registrada en la app y como movimiento sin
justificar) y el personal tendría trabajo doble.

**Independent Test**: con un historial simulado de Siweb360 que contiene una salida de 2 envases del mismo código
nacional y lote que una línea de retirada, ejecutar la conciliación y comprobar que el movimiento queda vinculado y no
llega a la bandeja.

**Acceptance Scenarios**:

1. **Given** una línea con «Actualizar stock en Siweb360» marcada y la escritura de retiradas activada, **When** se
   confirma la retirada, **Then** la app da la salida de esas unidades de ese lote en Siweb360 con la referencia de la
   retirada, y la conciliación la vincula sola por esa referencia.
2. **Given** una línea con la casilla desmarcada y una salida en Siweb360 del mismo código nacional, lote y número de
   envases posterior a la retirada o anterior dentro del plazo de vinculación, **When** se ejecuta la conciliación, **Then** el movimiento queda vinculado a la línea y
   no aparece en la bandeja.
3. **Given** una línea de retirada sin salida en Siweb360 pasado el plazo de vinculación, **When** se ejecuta la
   conciliación, **Then** la retirada aparece como «pendiente de dar de baja en Siweb360» en la bandeja y en el informe
   semanal.
4. **Given** una retirada confirmada, **When** se consulta el registro de bajas del periodo, **Then** aparece como
   «BAJA» con fecha, código nacional, nombre, lote, caducidad, unidades, motivo, proveedor y número de retirada.
5. **Given** una retirada de un psicótropo, **When** se consulta el registro de psicótropos, **Then** aparece como
   salida y el saldo del lote se reduce en esas unidades.
6. **Given** una retirada anulada, **When** se consultan los registros, **Then** aparecen la baja original y su
   «ANULACIÓN BAJA»; nunca se edita ni se borra la original.
7. **Given** el envío a Siweb360 de una línea marcada no obtiene respuesta clara, **When** pasa el tiempo de espera,
   **Then** la línea queda «pendiente de comprobar en Siweb360», nunca se reenvía sola y sigue el mismo tratamiento que
   las entradas (búsqueda de la referencia en el historial y bandeja si no aparece una sola vez).
8. **Given** la escritura de retiradas desactivada, **When** se confirma una línea marcada, **Then** la retirada se
   guarda, la app avisa de que no se ha actualizado el stock y muestra el recordatorio para darlo a mano.

---

### User Story 3 - Consultar y reimprimir retiradas (Priority: P2)

La persona responsable necesita encontrar una retirada pasada, por ejemplo para responder a una alerta sanitaria o a
una reclamación del proveedor, y volver a imprimir su albarán.

**Why this priority**: útil y esperado, pero el valor principal (registrar y que conste) ya lo dan US1 y US2.

**Independent Test**: con tres retiradas de distintos motivos y proveedores, filtrar por motivo «Alerta sanitaria» y
por proveedor y comprobar que solo salen las que corresponden y que el albarán reimpreso coincide con el original.

**Acceptance Scenarios**:

1. **Given** varias retiradas, **When** se filtran por fechas, motivo, proveedor, código nacional o lote, **Then** se listan
   solo las que cumplen el filtro, con su número y estado (vigente, anulada, pendiente en Siweb360).
2. **Given** una retirada pasada, **When** se reimprime, **Then** el albarán tiene los mismos datos que el original,
   con la marca «Copia» y, si está anulada, la marca «Anulada». El original es el albarán que se abre justo al
   confirmar; cualquier apertura posterior (desde la lista o el enlace) es una copia.

---

### User Story 4 - Importar retiradas desde un fichero (Priority: P2)

La persona responsable tiene retiradas hechas antes de la app, o anotadas en papel o en una hoja de cálculo, y quiere
que consten en el registro de bajas sin teclearlas una a una. Sube un fichero Excel o CSV, ve una vista previa con los
errores y avisos de cada fila y, si no hay errores, lo importa.

**Why this priority**: completa el registro histórico y evita teclear a mano, pero el día a día se cubre con US1.

**Independent Test**: importar un fichero con 5 filas (una con un código nacional que no existe en CIMAVet) y comprobar
que la vista previa marca esa fila como error, que tras corregirla se importan las 5 como retiradas marcadas
«importado» y que aparecen en el registro de bajas.

**Acceptance Scenarios**:

1. **Given** un fichero Excel o CSV con columnas de fecha, código nacional, lote, caducidad, cantidad, motivo y
   proveedor, **When** se analiza, **Then** la app muestra las columnas reconocidas, una muestra y los errores y avisos
   por fila, sin guardar nada.
2. **Given** filas sin caducidad o sin proveedor cuyo lote está en el registro de entradas, **When** se analiza,
   **Then** se completan con los de esa entrada y se avisa en la fila.
3. **Given** un análisis sin errores, **When** se importa, **Then** cada fila se guarda como línea de retirada con el
   nombre de CIMAVet (no el del fichero), marcada «importado», y aparece en los registros.
4. **Given** una importación hecha, **When** se anula con motivo, **Then** todas sus retiradas quedan anuladas y los
   registros muestran las anulaciones; nada se borra.
5. **Given** cualquier importación, **When** se importa, **Then** no se toca el stock de Siweb360 ni se espera una
   salida que vincular (son retiradas pasadas).

---

### Edge Cases

- Un código nacional que no está en CIMAVet: no se puede añadir la línea; el mensaje dice que solo se pueden retirar
  medicamentos registrados. Un medicamento dado de baja en CIMAVet sí se puede retirar y se muestra su nombre.
- El mismo lote se recibió de dos proveedores: la persona elige cuál; si no lo sabe, queda «Desconocido».
- La cantidad supera el stock que Siweb360 indica para ese lote: se avisa pero se permite (el stock puede estar
  desfasado); el aviso queda en la línea.
- Siweb360 no responde al consultar el stock: la retirada se registra igualmente, con el aviso de que no se ha podido
  comprobar.
- Motivo «Alerta sanitaria»: la referencia de la alerta (número o fecha de la comunicación) es obligatoria.
- Motivo «Devolución a proveedor»: el proveedor es obligatorio y todas las líneas del albarán deben ser del mismo
  proveedor, porque el albarán viaja con la mercancía.
- Motivo «Otro»: la nota es obligatoria.
- Caducidad con día `00` o solo mes/año: se guarda como último día del mes, igual que en las entradas.
- Una salida de Siweb360 que coincide con dos líneas de retirada iguales: se vincula a la más antigua sin vincular; la
  otra sigue pendiente.
- Dos personas confirman retiradas a la vez: cada una recibe un número distinto, sin huecos ni repetidos.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: La app MUST permitir crear una retirada al personal de tienda, a la veterinaria responsable y a
  administración (los mismos perfiles que hoy justifican movimientos de Siweb360): un documento con cabecera (número,
  fecha, autor, nota opcional) y una o varias líneas. Consultarlas lo pueden hacer los perfiles que ven los registros;
  importarlas, solo la veterinaria responsable y administración.
- **FR-002**: Cada línea MUST tener: cantidad (envases, entero mayor que cero), código nacional, nombre del medicamento
  según CIMAVet, lote, caducidad, motivo y proveedor de origen (o «Desconocido»).
- **FR-003**: El nombre del medicamento MUST tomarse de CIMAVet a partir del código nacional y MUST NOT poder editarse
  a mano.
- **FR-004**: Al elegir un lote que figura en el registro de entradas, la app MUST rellenar la caducidad y el proveedor
  con los de esa entrada. Si el lote figura con varios proveedores, la persona MUST elegir uno (o «Desconocido»).
- **FR-005**: Si el lote no figura en el registro de entradas, la caducidad MUST teclearse y el proveedor MUST quedar
  como «Desconocido» salvo que la persona elija uno de la lista de proveedores existentes.
- **FR-006**: Los motivos de retirada MUST ser: Caducado, Alerta sanitaria, Devolución a proveedor, Rotura, Robo o
  pérdida, Otro. «Alerta sanitaria» es un motivo nuevo y MUST exigir la referencia de la alerta; «Otro» MUST exigir
  una nota.
- **FR-007**: Un albarán con alguna línea «Devolución a proveedor» MUST tener un único proveedor conocido en todas sus
  líneas.
- **FR-008**: Al confirmar, la app MUST asignar un número de retirada único y correlativo, guardar el documento con
  autor y fecha y dejarlo disponible para imprimir y descargar.
- **FR-009**: Una retirada confirmada MUST NOT modificarse ni borrarse. Solo se puede anular entera, con motivo; la
  anulación MUST quedar como movimiento nuevo con autor y fecha en la auditoría.
- **FR-010**: Cada línea MUST tener una casilla «Actualizar stock en Siweb360», marcada por defecto, igual que en las
  recepciones. Marcada y con la escritura de retiradas activada, al confirmar la app MUST dar la salida de esas
  unidades de ese lote en Siweb360 por la misma vía controlada que las entradas (una sola vez, con la referencia de la
  retirada, sin reintentos automáticos ante una respuesta dudosa). Desmarcada, o con la escritura desactivada, la app
  MUST NOT tocar Siweb360 y MUST recordar a la persona que dé la salida a mano con código nacional, lote y unidades.
- **FR-010a**: La escritura de retiradas MUST poder activarse y desactivarse por configuración, por separado de la de
  entradas, desactivada por defecto, y solo MUST poder activarse en producción tras superar una prueba de escritura de
  salida equivalente a la de entradas. Anular una retirada cuyo stock escribió la app MUST NOT devolver el stock sola:
  la app MUST recordar que hay que dar la entrada a mano en Siweb360.
- **FR-011**: La conciliación nocturna MUST vincular automáticamente por su referencia las salidas que escribió la app y,
  para las líneas cuya salida no dio la app (desmarcadas, con la escritura desactivada o con el envío fallido o resuelto a
  mano), cada salida de Siweb360 con la línea de retirada no vinculada más antigua del mismo código nacional, lote y
  número de envases, si el movimiento es posterior a la retirada o, como mucho, N días anterior (N configurable, por
  defecto 7). El movimiento vinculado MUST NOT llegar a la bandeja de
  movimientos sin justificar. Anular la retirada no cambia el vínculo por referencia de la salida que escribió la app. Si
  la salida de una línea anulada está vinculada, la primera entrada de Siweb360 posterior a la anulación con el mismo
  código nacional, lote y número de envases MUST vincularse a esa línea (una sola vez), salvo que sea una compra o una
  devolución de cliente.
- **FR-012**: Una línea de retirada sin salida vinculada pasado ese plazo MUST aparecer en la bandeja y en el informe
  semanal como «pendiente de dar de baja en Siweb360». Si su salida sigue en la cola de la app, MUST decir que está en
  cola y que no se dé a mano.
- **FR-013**: Cada línea de retirada vigente MUST aparecer en el registro de bajas como «BAJA» con fecha, código
  nacional, nombre, lote, caducidad, unidades, motivo, proveedor y número de retirada; una anulación MUST aparecer como
  «ANULACIÓN BAJA». El registro de bajas MUST añadir las columnas de caducidad y proveedor (vacías en las bajas que
  vienen de justificar un movimiento de Siweb360).
- **FR-014**: Una salida de Siweb360 vinculada a una línea de retirada MUST NOT generar una segunda «BAJA» en el
  registro.
- **FR-015**: Las retiradas de psicótropos MUST aparecer en el registro de psicótropos como salidas, con su efecto en
  el saldo del lote.
- **FR-016**: La app MUST avisar, sin bloquear, si la cantidad supera el stock que Siweb360 indica para ese lote o si
  el stock no se ha podido consultar; el aviso MUST quedar guardado en la línea.
- **FR-017**: La app MUST listar las retiradas con filtros por fechas, motivo, proveedor, código nacional y lote, con
  su estado (vigente, anulada, pendiente en Siweb360), y MUST permitir reimprimir cualquiera, marcada como «Copia».
  Solo el albarán que se abre justo al confirmar es el original; cualquier apertura posterior es copia.
- **FR-018**: El albarán y los registros MUST NOT contener datos personales de clientes (la retirada no está ligada a
  ninguna receta ni propietario).
- **FR-019**: Los textos de la pantalla y del albarán MUST estar en español claro («Código nacional», no «CN»).
- **FR-020**: La app MUST permitir importar retiradas desde un fichero Excel o CSV en dos pasos, como la importación de
  entradas y salidas existente: analizar (sin guardar: columnas reconocidas, muestra, errores y avisos por fila) e
  importar (solo si no hay errores).
- **FR-021**: Cada fila importada MUST validarse contra CIMAVet por su código nacional (si no existe, error de la fila)
  y guardarse con el nombre de CIMAVet. La caducidad y el proveedor que falten MUST completarse desde el registro de
  entradas cuando el lote figure en él, con aviso en la fila; si no figuran, la caducidad es error y el proveedor queda
  «Desconocido».
- **FR-022**: Los motivos del fichero MUST corresponder a los de FR-006 (con las mismas exigencias de referencia de
  alerta y nota, y la de FR-007: una fila «Devolución a proveedor» sin proveedor conocido es error de la fila); un
  motivo no reconocido es error de la fila.
- **FR-023**: Las retiradas importadas MUST marcarse «importado» en los registros, MUST NOT escribir stock en Siweb360
  ni esperar una salida que vincular, y la importación MUST poder anularse entera con motivo, sin borrar nada.

### Key Entities

- **Retirada**: documento con forma de albarán. Número correlativo, fecha, autor, nota opcional, estado (vigente o
  anulada) y, si está anulada, quién, cuándo y por qué.
- **Línea de retirada**: medicamento (código nacional y nombre CIMAVet), lote, caducidad, cantidad, motivo, referencia
  de alerta (si aplica), proveedor de origen o «Desconocido», origen de la caducidad y del proveedor (registro de
  entradas o tecleado), aviso de stock y movimiento de Siweb360 vinculado (si lo hay).
- **Proveedor**: el distribuidor tal como figura en el registro de entradas.
- **Registro de bajas**: el existente (specs/011), ampliado con caducidad, proveedor y número de retirada.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Una persona registra una retirada de 3 líneas de lotes recibidos en la app en menos de 2 minutos.
- **SC-002**: En el 100 % de las líneas cuyo lote está en el registro de entradas, la caducidad y el proveedor salen
  rellenos sin teclearlos.
- **SC-003**: Al menos el 95 % de las salidas de Siweb360 que corresponden a una retirada registrada se vinculan solas
  y no llegan a la bandeja de movimientos sin justificar.
- **SC-004**: Ninguna retirada aparece dos veces en el registro de bajas.
- **SC-005**: Ante una alerta sanitaria, la persona responsable encuentra todas las retiradas de un código nacional y
  lote en menos de 1 minuto.
- **SC-006**: Una importación de 100 filas se analiza y se importa en menos de 1 minuto, y el 100 % de las filas con
  error se señalan antes de guardar nada.
- **SC-007**: Ninguna línea con la casilla marcada da lugar a dos salidas en Siweb360.

## Dependencias

- **Constitución 1.2.0 y AGENTS.md** (hechas el 2026-12-16): admiten la excepción. Antes decían que la app nunca
  escribe salidas de stock en Siweb360; ahora la única excepción son las retiradas con la casilla marcada. Las
  dispensaciones siguen sin escribir stock (lo descuenta el ticket del TPV). Queda ampliar la configuración
  de escritura de stock (hoy `off | entries_only`) con la escritura de retiradas, documentada en `.env.example`.

## Assumptions

- «Devuelto» se entiende como **devolución al proveedor**. La devolución de un cliente (entrada) sigue fuera de
  alcance, como fijó specs/011 (DUDA-30).
- Las justificaciones de movimientos de Siweb360 existentes siguen funcionando igual; las retiradas son una vía nueva
  que convive con ellas en el mismo registro de bajas.
- Solo se retiran medicamentos con código nacional; los productos que no son medicamento quedan fuera.
- El formato del fichero de importación se define en el plan con una plantilla descargable; no hay un formato externo
  que respetar.
- El albarán se imprime desde el navegador o se descarga; no se envía por correo ni se firma digitalmente.
- El plazo de vinculación por defecto (7 días) es configuración y se puede ajustar sin cambiar código.
- Puede anular una retirada el mismo perfil que puede crearla (FR-001), que es el que hoy puede sustituir una
  justificación.
- Las retiradas importadas se numeran con el año en que se importan, no con el de su fecha: una retirada de 2024
  importada en 2026 lleva un número `RET-2026-…` y la fecha de 2024. El número garantiza unicidad y orden de registro,
  no orden por fecha.
- Se numera `018` porque `017` ya lo usa otra rama de trabajo (training mode).
