# Feature Specification: Panel de análisis de entradas y salidas de medicamentos

**Feature Branch**: `026-medicine-analytics-dashboard`

**Created**: 2026-12-22

**Status**: Draft

**Input**: User description: "I want to implement a dashboard with data based on the entries and exits of medicines like for example most prescribed medicines, top veterinary centers, top prescrivers, distribution across species, city distributionwhere the end user is coming from, and so on, apply any recommendation in terms of dashboards from big data and also please do not include PII in any of the dashboards from the end users, professionals is allowed according to current law"

## Context

La app guarda cada entrada y cada salida de medicamentos, pero solo las enseña como listados (**Registros y
reportes**) o en el reporte semanal. Para saber qué se receta más, qué centros traen más recetas o de dónde vienen
los clientes hay que exportar y contar a mano.

Esta funcionalidad añade un **panel de análisis** de solo lectura con cifras agregadas. No cambia los registros
oficiales, sus exportaciones ni el reporte semanal, y no toma decisiones de dispensación.

Tres hechos de los datos actuales condicionan el panel:

- **La localidad del cliente no se guarda como dato propio.** Solo existe dentro de la dirección, que es un dato
  personal protegido, y en la venta presencial es opcional. La distribución por localidad será **parcial**, y el
  panel debe decirlo.
- **El centro veterinario es texto libre.** El mismo centro puede estar escrito de varias formas.
- **En la venta sin receta, la especie puede no ser la del animal**: si el cliente no la indica, se anotan todas las
  especies autorizadas del medicamento.

## Clarifications

### Session 2026-12-22 (tras implementar)

- **Protección de datos**: el cumplimiento de la LOPDGDD está por encima de cualquier otro objetivo del panel. Se retiran
  las clasificaciones y los filtros por profesional y por centro, que pedía la descripción inicial «according to current
  law». La persona usuaria aportó una guía que los desaconseja.
- **Datos anónimos**: no hay que quitarlos. Se permite filtrar por localidad del cliente y por localidad del centro.
- **Mínimo por mes** (tras el análisis de coherencia): el mínimo de FR-031 se exige en cada mes con datos y también para nombrar la
  localidad del cliente. Se verán menos localidades, sobre todo en periodos largos, a cambio de que comparar periodos no
  descubra un mes oculto.
- **Registros oficiales**: no cambian; la ley y la trazabilidad exigen conservarlos completos.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Ver de un vistazo la actividad y los medicamentos más recetados (Priority: P1)

La veterinaria responsable abre el panel, elige un periodo y ve las cifras principales (recetas atendidas, envases
que han salido y que han entrado, retiradas), cómo se comparan con el periodo anterior, su evolución y la lista de
medicamentos más recetados y más dispensados.

**Why this priority**: es la primera pregunta del usuario y ayuda a decidir compras. Por sí sola ya sustituye el
recuento manual.

**Independent Test**: con un periodo de datos de prueba conocidos, comprobar que las cifras y el orden de la lista
coinciden con los recuentos hechos sobre el registro de ese periodo.

**Acceptance Scenarios**:

1. **Given** un periodo con movimientos, **When** se abre el panel, **Then** se ven las cifras principales, la
   variación respecto al periodo anterior de igual duración y la evolución en el tiempo.
2. **Given** una receta en la que se prescribió el medicamento A y se entregó el B por sustitución, **When** se
   consultan las listas, **Then** A suma en «Más recetados» y B en «Más dispensados».
3. **Given** una salida anulada, **When** se consulta el panel, **Then** no suma en ninguna cifra.
4. **Given** una entrega registrada hoy con fecha original del mes pasado, **When** se consulta el mes pasado,
   **Then** suma en ese mes y no en el actual, como en el registro.
5. **Given** un periodo sin movimientos, **When** se abre el panel, **Then** cada bloque dice que no hay datos, sin
   gráficos vacíos ni errores.
6. **Given** un periodo anterior sin datos, **When** se muestra la variación, **Then** pone «Sin datos anteriores» y
   no un porcentaje.
7. **Given** una persona con rol de empleado, **When** intenta abrir el panel o pedir sus datos directamente, **Then**
   se le deniega.
8. **Given** recetas con antibióticos, sin ellos y de medicamentos sin clasificar, **When** se ve el porcentaje de
   antibióticos, **Then** se calcula sobre las clasificadas y se dice cuántas faltan por clasificar.
9. **Given** un bloque con filtros, **When** se descarga su tabla, **Then** contiene las mismas cifras que la pantalla
   y la descarga queda en la auditoría.
10. **Given** salidas importadas cuya cantidad es un texto («1 caja 20 comprimidos»), **When** se ven los envases
    dispensados, **Then** no suman envases y se indica cuántas son, sin contarlas como cero en silencio.

---

### User Story 2 - Saber de qué localidades son los centros que recetan, sin identificar a nadie (Priority: P2)

La persona ve cuántas recetas llegan de centros de cada localidad y puede limitar el panel a una de ellas. No ve qué
veterinario ni qué centro receta.

**Why this priority**: da la visión geográfica de las recetas sin tratar datos personales de los profesionales. Sustituye
a la clasificación de centros y prescriptores, descartada por protección de datos (ver Clarifications).

**Independent Test**: con una localidad de 5 veterinarios, 5 centros y 5 clientes y otra con un solo veterinario, comprobar
que solo la primera se nombra y se puede filtrar, y que ningún nombre o número de colegiado sale del servidor.

**Acceptance Scenarios**:

1. **Given** una localidad cuyos centros reúnen el mínimo de FR-031, **When** se abre el bloque, **Then** aparece con su
   número de recetas y su porcentaje.
2. **Given** una localidad con un solo veterinario y muchas recetas, **When** se abre el panel, **Then** ni se nombra ni se
   ofrece como filtro, tampoco como localidad del cliente.
3. **Given** una localidad elegida, **When** se aplica, **Then** cifras, medicamentos y especies se limitan a sus recetas de
   meses completos, y lo que no reúne el mínimo sale en «Agrupados por privacidad» o no se muestra.
4. **Given** otros filtros activos, **When** se elige una localidad, **Then** los demás se quitan; y al revés.
5. **Given** un enlace a una localidad que no reúne el mínimo en el periodo, **When** se abre o se descarga, **Then** se
   explica que no hay datos suficientes, sin dar ninguna cifra.
6. **Given** cualquier vista, descarga o enlace, **When** se revisa, **Then** no aparece ningún nombre, número de colegiado,
   centro o dato de contacto de un profesional.

---

### User Story 3 - Ver la distribución por especies (Priority: P2)

La persona ve qué parte de las recetas corresponde a cada especie y qué medicamentos se recetan más en cada una.

**Why this priority**: orienta el surtido y usa un dato que casi todas las recetas ya tienen.

**Independent Test**: con recetas de tres especies y ventas sin receta, comprobar que los porcentajes salen solo de
las recetas.

**Acceptance Scenarios**:

1. **Given** recetas de varias especies, **When** se abre el bloque, **Then** se ven ordenadas de mayor a menor, con
   número y porcentaje.
2. **Given** ventas sin receta, **When** se calcula la distribución, **Then** no suman, y el bloque indica que solo
   incluye salidas con receta.
3. **Given** una especie elegida, **When** se aplica, **Then** «Más recetados» muestra los de esa especie.

---

### User Story 4 - Saber de qué localidades vienen los clientes, sin datos personales (Priority: P3)

La persona ve cuántas entregas corresponden a cada localidad, sin poder saber quién es ningún cliente. Cada medicamento
entregado cuenta como una entrega: una visita con tres medicamentos cuenta tres.

**Why this priority**: es útil, pero es el bloque con datos menos completos y mayor riesgo para la privacidad.

**Independent Test**: con localidades de 2, 5 y 20 titulares distintos, con veterinarios y centros distintos, comprobar que la de 2 nunca aparece con
su nombre y que nada de lo que recibe el navegador contiene datos de titulares.

**Acceptance Scenarios**:

1. **Given** una localidad de clientes que reúne el mínimo de FR-031, **When** se abre el bloque, **Then**
   aparece con su número de entregas y su porcentaje.
2. **Given** una localidad que no lo reúne, **When** se abre el bloque, **Then** se suma a «Otras localidades» sin
   nombrarla.
3. **Given** que «Otras localidades» tampoco lo reúne, **When** se abre el bloque, **Then** solo se dice
   que hay localidades ocultas por privacidad, sin su cifra ni un total que permita deducirla.
4. **Given** entregas sin dirección o con una localidad no reconocible, **When** se abre el bloque, **Then** se
   indica «Localidad conocida en el X % de las entregas» (salvo si hay localidades ocultas, FR-021) y no se atribuye la localidad del centro veterinario.
5. **Given** un filtro cualquiera, **When** se consulta el bloque, **Then** el
   filtro no se le aplica y el bloque lo dice claramente.
6. **Given** una localidad que reúne el mínimo de FR-031, **When** se filtra por ella como localidad del cliente, **Then** el
   panel se limita a sus recetas con las mismas protecciones que en la US2.

---

### User Story 5 - Comparar entradas, salidas y retiradas (Priority: P3)

La persona ve, por medicamento, cuántos envases han entrado, salido y se han retirado, los proveedores con más
entradas y los motivos de retirada.

**Why this priority**: completa la visión de entradas pedida y ayuda a detectar compras excesivas y caducados.

**Independent Test**: con una recepción finalizada, otra descartada y una retirada anulada, comprobar que solo cuenta la recepción finalizada y que la retirada anulada no suma.

**Acceptance Scenarios**:

1. **Given** entradas, salidas y retiradas, **When** se abre el bloque, **Then** se ven los envases de cada tipo por
   medicamento y el texto «Esta diferencia no es el stock actual».
2. **Given** una recepción abierta o descartada, **When** se calculan las entradas, **Then** no suma.
3. **Given** una retirada anulada, **When** se calculan las retiradas, **Then** no suma.

### Edge Cases

- **Entrega fraccionada** (p. ej. 10 comprimidos sueltos): cuenta como receta atendida, pero no suma envases; se
  indica aparte cuántas hay.
- **Salida importada con la cantidad en texto**: cuenta como receta atendida, pero no suma envases; se indica aparte
  cuántas hay, también si están en el periodo anterior, porque afectan a la variación.
- **Receta con varios medicamentos o entregada en varias veces**: cuenta una vez en las recetas atendidas y una vez
  por cada medicamento distinto. Se sitúa en la fecha de su primera entrega vigente dentro del periodo.
- **Medicamento sin código nacional** en datos importados: se agrupa por nombre y se marca como «Sin código nacional».
- **Datos importados** de antes de la app: cuentan, salvo que la importación esté anulada. Como no indican si hubo
  sustitución, el medicamento entregado se toma como recetado.
- **Mismo número de receta** de distinto profesional: son recetas distintas. Una receta importada sin número cuenta
  como una por fila.
- **Periodo en curso**: se compara con el mismo número de días inmediatamente anteriores y se marca «Periodo en curso».
- **Enlace guardado con un filtro sin datos en el periodo**: el filtro se ve como «Filtro sin datos en este periodo» y se
  puede quitar.
- **Empates** en una clasificación: orden alfabético, para que la lista no cambie entre consultas.
- **Datos de más de 5 años**: al eliminarse de los registros dejan de contar también aquí.
- **Fallo de carga**: los bloques afectados avisan y permiten reintentar. Actividad, entradas y retiradas, y localidades cargan por separado: el fallo de un grupo no afecta a los otros.
- **Dirección con datos personales en el lugar de la localidad**: si no coincide con un municipio conocido, cuenta
  como «desconocida»; el texto original nunca se muestra.

## Requirements _(mandatory)_

### Functional Requirements

**Acceso y periodo**

- **FR-001**: El panel MUST estar disponible solo para la veterinaria responsable y administración. La restricción
  MUST aplicarse a los datos, no solo al menú.
- **FR-002**: El panel MUST ser de solo lectura y estar desactivado por defecto hasta la confirmación de protección de datos.
- **FR-003**: Se MUST poder elegir mes actual, mes anterior, últimos 3 meses, último año o fechas libres, siempre en
  hora de Madrid. Por defecto, últimos 3 meses; como máximo, 2 años.
- **FR-004**: Se MUST poder filtrar por medicamento, especie, tipo de salida (con receta, sin receta presencial,
  online), localidad del cliente y localidad del centro, estas dos con las reglas de FR-030 a FR-032. Los filtros activos MUST estar visibles y poder quitarse uno a uno o todos.
- **FR-005**: Cada bloque MUST indicar qué filtros no le afectan cuando estén activos.

**Cifras y recuento**

- **FR-006**: El panel MUST mostrar recetas atendidas, envases dispensados, envases recibidos y envases retirados,
  con la variación respecto al periodo anterior de igual duración, salvo con filtro de localidad (FR-032). Las entregas fraccionadas y las salidas importadas sin
  una cantidad de envases contable MUST indicarse aparte, cada una con su número, con la misma excepción.
- **FR-007**: El panel MUST mostrar la evolución de entradas y salidas, por días, semanas o meses según la duración.
- **FR-008**: Las cifras MUST seguir los criterios del registro oficial: fecha original en las entregas pasadas,
  fecha de recepción en las entradas (la de compra si falta), importaciones vigentes incluidas y anulaciones excluidas.
- **FR-009**: El panel MUST distinguir «Más recetados» (lo prescrito, por número de recetas) de «Más dispensados» (lo
  entregado, por número de envases). Solo cuentan recetas con al menos una entrega vigente.
- **FR-010**: Las clasificaciones MUST mostrar los diez primeros, el resto agrupado en «Otros» y el porcentaje de
  cada uno, y permitir ver la lista completa.
- **FR-011**: La lista de medicamentos MUST mostrar el porcentaje acumulado, para ver cuántos concentran la mayor
  parte de la actividad.
- **FR-012**: El panel MUST mostrar el porcentaje de recetas con sustitución y con antibióticos, indicando cuántas no
  se han podido clasificar. Las importadas no cuentan en el de sustitución.

**Profesionales, centros y especies**

- **FR-013**: Ni la pantalla, ni los datos que recibe el navegador, ni las descargas, ni los enlaces, ni los registros
  técnicos MUST contener nombre, número de colegiado, colegio, contacto o dirección de un profesional, ni el nombre de su
  centro. No MUST existir ninguna clasificación ni filtro por profesional o por centro.
- **FR-014**: El número de colegiado y el centro solo MUST usarse dentro del servidor, para contar cuántos distintos hay. Ante
  la duda, dos escritos de forma parecida MUST contarse como uno.
- **FR-015**: Los registros oficiales, sus consultas y sus exportaciones MUST NOT cambiar: se conservan completos por
  obligación legal y trazabilidad.
- **FR-016**: La distribución por especies MUST calcularse solo con salidas con receta.

**Entradas y retiradas**

- **FR-017**: El panel MUST mostrar, por medicamento, los envases recibidos, dispensados y retirados, y avisar de que su
  diferencia no es el stock actual. Solo cuentan recepciones finalizadas, entradas importadas vigentes y retiradas o bajas justificadas no anuladas.
- **FR-018**: El panel MUST mostrar los proveedores por envases recibidos y los motivos de retirada por envases.

**Privacidad de los clientes**

- **FR-019**: Ni la pantalla, ni los datos que recibe el navegador, ni las descargas, ni los enlaces, ni los registros
  técnicos MUST contener nombre, teléfono, DNI/NIE, dirección o código postal del titular, identificación del animal,
  código de explotación, número de receta o imagen, ni ningún identificador que lleve a un titular.
- **FR-020**: Una entrega es una salida vigente de un medicamento. Una localidad de clientes solo MUST nombrarse si reúne el mínimo de FR-031. Las entregas
  con el mismo DNI o, si falta, el mismo nombre y teléfono son del mismo titular; las que no permiten distinguirlo
  no ayudan a llegar al mínimo.
- **FR-021**: Las localidades por debajo del mínimo MUST agruparse en «Otras localidades». Si ese grupo no alcanza el
  mínimo, su cifra MUST ocultarse junto con cualquier total que permita calcularla: en ese caso los porcentajes se
  calculan solo sobre las localidades nombradas y la cobertura se sustituye por el aviso de localidades ocultas.
- **FR-022**: Los bloques de localidades MUST admitir solo meses naturales completos y ningún otro filtro. Si el periodo
  elegido incluye meses incompletos, MUST usar los meses completos que contenga e indicarlo; si no hay ninguno, MUST
  decir que el periodo es demasiado corto.
- **FR-023**: La localidad MUST obtenerse de la dirección ya registrada, dentro del sistema y sin enviarla a ningún
  servicio externo. Solo MUST mostrarse el nombre oficial del municipio, nunca calle ni código postal.
- **FR-024**: El panel MUST NOT pedir ni guardar datos nuevos del cliente, salvo para registrar su oposición (FR-033), ni permitir pasar de una cifra a la lista
  de entregas que la forman.

**Localidad como filtro y localidad del centro**

- **FR-030**: Se MUST poder ver las recetas por localidad del centro y filtrar por localidad del cliente o del centro. La del
  centro MUST obtenerse de su dirección ya registrada, con las reglas de FR-023. Solo cuentan recetas de meses completos.
- **FR-031**: Una localidad del centro, y cualquier cifra obtenida con un filtro de localidad, solo MUST mostrarse si detrás hay
  al menos **5 titulares, 5 veterinarios y 5 centros distintos en cada mes con datos**. Se exigen los tres: las recetas de los clientes de un pueblo
  con un solo veterinario describirían a ese veterinario. Las filas que no lo cumplan MUST agruparse en «Agrupados por
  privacidad»; si juntas tampoco lo cumplen, MUST agruparse también las siguientes más pequeñas hasta cumplirlo. La misma agrupación MUST aplicarse a las
  localidades que se nombran, de clientes y de centros, y a las que se ofrecen como filtro. Lo que no pueda verse en un mes MUST NOT
  verse en ningún periodo que lo incluya: restar dos periodos descubriría ese mes. La evolución
  y los porcentajes de FR-012 se muestran enteros o no se muestran.
- **FR-032**: El filtro de localidad MUST NOT combinarse con ningún otro, y con él MUST NOT mostrarse la variación, el
  porcentaje cubierto ni las cifras aparte de FR-006: permitirían deducir por resta una cifra oculta.

**Derecho de oposición** (añadido el 2026-12-25)

- **FR-033**: Se MUST poder registrar y retirar la oposición de un cliente a las estadísticas, con su nombre y teléfono y, si se tiene, su DNI.
  Sus entregas, pasadas y futuras, MUST NOT contar en ninguna cifra del panel; los registros oficiales no cambian. Se le reconoce si coincide el
  DNI, o el nombre y el teléfono. Al registrarla se MUST indicar cuántas entregas dejan de contar. MUST NOT guardarse ningún dato legible, y
  ambas acciones quedan en la auditoría.

**Presentación**

- **FR-025**: Cada bloque MUST explicar en una frase sencilla qué cuenta y qué deja fuera, y el panel MUST indicar la
  fecha y hora de los datos.
- **FR-026**: Los bloques con datos incompletos (localidad y especie) MUST indicar qué porcentaje cubren: de las recetas
  atendidas en especie y localidad del centro, y de las entregas en localidad del cliente, con las excepciones de FR-021 y
  FR-032.
- **FR-027**: Cada gráfico MUST poder consultarse también como tabla, no depender solo del color, y cumplir el nivel
  de accesibilidad AA del resto de la app. Las comparaciones por categorías MUST usar barras ordenadas que empiecen
  en cero.
- **FR-028**: Los textos MUST estar en español claro («Código nacional», no «CN»), y el panel MUST poder usarse en la
  tablet de la farmacia.
- **FR-029**: Se MUST poder descargar la tabla de cada bloque, incluidas las cifras principales y los porcentajes de FR-012, con las mismas cifras, filtros y reglas de privacidad que
  la pantalla. La descarga MUST quedar en la auditoría (quién, cuándo, bloque y periodo).

### Key Entities _(include if feature involves data)_

- **Salida**: entrega vigente de un medicamento, con fecha, medicamento, envases, tipo y, si la hay, su receta.
- **Entrada**: envases recibidos en una recepción finalizada o importada, con su proveedor y fecha.
- **Retirada**: envases dados de baja con motivo (con albarán de retirada o justificados en el registro de bajas), si no está anulada.
- **Medicamento**: identificado por su código nacional; nombre y si es antibiótico según el catálogo oficial.
- **Localidad agregada**: municipio del cliente (con entregas) o del centro (con recetas) y porcentaje; nunca enlaza con un
  titular, un profesional ni un centro.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: La veterinaria responsable averigua los cinco medicamentos más recetados del último mes en menos de 30
  segundos desde que abre el panel, sin exportar nada.
- **SC-002**: En el 100 % de los periodos de prueba, los envases y recetas del panel coinciden con los del registro
  oficial del mismo periodo, aplicando las definiciones de esta especificación.
- **SC-003**: Una revisión de pantallas, datos recibidos, descargas y registros técnicos encuentra 0 datos personales
  de clientes ni de profesionales.
- **SC-004**: En el 100 % de los casos de prueba, ninguna localidad ni fila por debajo de su mínimo aparece nombrada ni puede
  calcularse restando cifras de una misma vista o de dos periodos.
- **SC-005**: Con 50.000 salidas al año, el panel del último año, con su comparación con el año anterior, se muestra
  completo en menos de 3 segundos en el 95 % de las consultas.
- **SC-006**: Al menos 4 de cada 5 personas de prueba explican correctamente la diferencia entre «Más recetados» y
  «Más dispensados» leyendo solo el panel.
- **SC-007**: Todo el panel puede consultarse solo con teclado y con lector de pantalla.

## Assumptions

- **Acceso**: se limita a veterinaria responsable y administración porque el resto del personal no lo necesita
  para dispensar. Es más estricto que el acceso actual a Registros.
- **Datos de profesionales**: no se muestran. La presunción de interés legítimo del artículo 19 de la LOPDGDD se refiere a
  datos de contacto y función, para fines limitados; no se da por hecho que ampare una clasificación de prescriptores.
- **Dependencia antes de activar en producción**: la persona responsable de protección de datos confirma la base
  jurídica y añade esta finalidad al Registro de Actividades de Tratamiento, para obtener la localidad de clientes
  y centros a partir de su dirección y contar personas distintas, e informa de ello a los clientes. Esta especificación no es un dictamen legal.
- **Mínimo de 5** titulares, veterinarios y centros: valor prudente habitual en estadística, no un número fijado por ley. Puede subirse.
- **Riesgo residual aceptado**: un centro escrito con dos nombres muy distintos cuenta como dos, y una persona sin DNI con dos teléfonos también,
  así que el mínimo real puede ser algo menor. Se acepta porque no revela identidades y quienes ven el panel ya tienen acceso autorizado a los registros.
- **Recetas rechazadas o sin entrega** no cuentan: el panel mide salidas, no recetas presentadas.
- **Actualidad**: basta con datos de hace 15 minutos como máximo; no hace falta tiempo real.
- El nombre oficial de los municipios puede obtenerse de una lista pública incluida en el sistema.
- **Fuera de alcance**: stock actual, importes y márgenes, previsiones, rendimiento de empleados, mapas, paneles
  configurables, envío por correo, unión manual de centros con nombres distintos y herramientas externas de análisis.
