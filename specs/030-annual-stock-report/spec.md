# Feature Specification: Informe anual de existencias de medicamentos veterinarios

**Feature Branch**: `030-annual-stock-report`

**Created**: 2026-12-23

**Status**: Draft

**Input**: User description: "there is an anual form that is needed to be created that need to have: ammount of initial
medicines in stock at the begining of the year, entries of the year, exist of the year, total medicines in inventory. No
conformes that are the ones we label retired: expired, broken, retired from market. Attached is the report from the
pharmaceutical garante. We need to include that kind of report of a registry that can be generated"

## Contexto

El farmacéutico garante ha entregado el modelo «Inspección anual de medicamentos veterinarios», que cita el Real
Decreto 666/2023 (art. 23.7) y el Reglamento (UE) 2019/6. Hoy habría que rellenarlo a mano sumando varios registros.

La app ya registra las entradas, las salidas y las retiradas (`specs/018`), pero le faltan tres datos del modelo:

- **Las existencias a 1 de enero.** Los registros guardan movimientos, no un inventario de partida.
- **Las existencias reales a fin de año, confirmadas por una persona**, sin las que no se puede afirmar si hay diferencias.
- **Los datos del establecimiento** (nombre, NIF, dirección y población).

### De dónde sale cada dato

- **Las cifras del informe salen solo del registro propio de la app**: entradas, dispensaciones, retiradas y movimientos de
  Siweb360 que una persona ha confirmado en la app con un motivo. Es la fuente de verdad.
- **Un movimiento de Siweb360 sin confirmar en la app nunca suma.**
- **El inventario de Siweb360 es la lista de partida para confirmar las existencias** por lote y caducidad.

### Contenido del modelo del garante

| Apartado                           | Contenido                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Identificación del establecimiento | Nombre, NIF, dirección y población                                                                     |
| Balance anual de existencias       | Existencias iniciales a 1 de enero, entradas, salidas (\*) y total a 31 de diciembre, en unidades      |
| (\*) MV no conformes               | Caducados, rotos/deteriorados, retirados del mercado y su total. Ya están **incluidos** en las salidas |
| Destino de los no conformes        | Texto fijo: entrega a gestor de residuos autorizado o devolución a proveedores autorizados             |
| Resultado y firma                  | «Existen / no existen diferencias», su detalle, lugar, fecha y firma del representante legal           |

A la tabla de no conformes del modelo se le **añaden dos líneas**: devoluciones a proveedor y errores de dispensación
(devoluciones de clientes). También se añade un **apartado informativo** con las salidas fraccionadas del año.

**Límite con otras funcionalidades**: el panel de análisis (`specs/026`) da cifras orientativas y la trazabilidad
(`specs/022`) sigue un lote. Este es el documento anual para firmar y no cambia ningún registro.

## Clarifications

### Session 2026-12-23

- Q: ¿Pueden los no conformes (rotos, alerta sanitaria…) salir de movimientos de Siweb360? → A: No por sí solos. La
  fuente de verdad es el registro final hecho en la app: un movimiento de Siweb360 solo suma si se ha confirmado dentro
  de la app.
- Q: ¿Cómo se comprueban las existencias antes del informe? → A: En un paso previo y provisional que trae el inventario
  de Siweb360; la persona confirma las existencias por lote y caducidad y justifica lo que no exista.
- Q: ¿Las devoluciones a proveedor son no conformes? → A: Sí, en una línea adicional del informe.
- Q: ¿Cómo cuenta un envase fraccionado? → A: Se cuenta la caja entera.
- Q: ¿Deben identificarse las salidas fraccionadas? → A: Sí, en otro apartado del documento que diga cuántas hubo.
- Q: ¿Y las devoluciones de clientes? → A: Solo pueden deberse a un error de dispensación. Van a no conformes, como «Error de
  dispensación».
- Q: ¿Qué existencias iniciales lleva el primer informe? → A: 0 a 1 de enero.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Generar el informe del año con el modelo del garante (Priority: P1)

La veterinaria responsable abre «Informe anual» en «Registros y Consultas», elige el año
y, tras confirmar las existencias (User Story 2), obtiene el documento del garante con las entradas, las salidas, el total y los no conformes ya calculados.

**Why this priority**: es la obligación que hay que cumplir y elimina el recuento a mano. Sin la confirmación puede verse como borrador.

**Independent Test**: primer informe, con 150 unidades de entrada, 40 dispensadas (1 devuelta por error de dispensación), 3
caducadas, 2 rotas, 1 retirada del mercado y 4 devueltas a proveedor. Comprobar que salen 0, 150, 50 y 100, con 11 no
conformes.

**Acceptance Scenarios**:

1. **Given** los datos de la prueba anterior, **When** se genera el informe, **Then** las salidas son 50 (40 + 3 + 2 + 1 + 4),
   el total es 100 y los no conformes son 3, 2, 1, 4 y 1: la unidad devuelta por el cliente ya estaba entre las 40 y no se
   suma otra vez.
2. **Given** un informe generado, **When** se imprime o se guarda en PDF, **Then** tiene los apartados, el orden y los
   textos del modelo, con el año elegido y espacio para lugar, fecha y firma.
3. **Given** una dispensación o una retirada anulada dentro del mismo año, **When** se genera el informe, **Then** no
   cuenta como salida ni como no conforme.
4. **Given** una categoría sin movimientos, **When** se genera el informe, **Then** aparece con 0, no en blanco.
5. **Given** el primer informe, **When** se abre, **Then** las existencias iniciales son 0.
6. **Given** una salida de Siweb360 de 1 unidad sin confirmar en la app, **When** se genera el informe, **Then** no suma en
   ninguna cifra y se avisa de ella; **When** una persona la confirma en la app con el motivo «Rotura», **Then** suma 1 en
   salidas y 1 en rotos/deteriorados.
7. **Given** una entrega de 10 comprimidos de una caja, **When** se genera el informe, **Then** suma 1 caja en salidas; si otra
   entrega sale de la misma caja, sigue sumando 1. El apartado de salidas fraccionadas indica 2 entregas y 1 caja.
8. **Given** una persona con rol de empleado, **When** intenta abrir el informe o pedir sus datos directamente,
   **Then** se le deniega.

---

### User Story 2 - Confirmar las existencias por lote antes del informe (Priority: P1)

Antes de generar el informe definitivo, la persona abre «Confirmar existencias». La app trae de Siweb360 la lista de
medicamentos con su lote, caducidad y unidades. La persona comprueba cada línea en la farmacia, la confirma o escribe las
unidades que hay, y justifica las que faltan o sobran. Puede dejarlo a medias y seguir después.

**Why this priority**: el modelo obliga a declarar si hay diferencias y esa declaración se firma. Debe apoyarse en lo
que hay de verdad en la farmacia.

**Independent Test**: con un lote A de 5 unidades y un lote B de 10 en Siweb360, confirmar B, indicar 3 en A y comprobar que
A exige justificación y que las existencias confirmadas son 13.

**Acceptance Scenarios**:

1. **Given** medicamentos con stock en Siweb360, **When** se abre la confirmación, **Then** cada lote aparece en una línea
   con medicamento, código nacional, lote, caducidad y unidades, sin confirmar.
2. **Given** una línea de 5 unidades, **When** se indica que hay 3 o ninguna, **Then** no se puede confirmar sin un
   motivo.
3. **Given** un lote que está en la farmacia y no en la lista, **When** se añade a mano, **Then** exige medicamento, lote,
   caducidad, unidades y motivo.
4. **Given** una confirmación a medias, **When** se vuelve a abrir, **Then** conserva lo ya confirmado y dice cuántas
   líneas faltan.
5. **Given** líneas sin confirmar, **When** se intenta terminar, **Then** no se permite y se indica cuáles son.
6. **Given** un total calculado de 104 y unas existencias confirmadas de 104, **When** se genera el documento, **Then**
   dice «NO EXISTEN DIFERENCIAS».
7. **Given** un total calculado de 104 y unas existencias confirmadas de 102, **When** se genera el documento, **Then**
   dice «EXISTEN DIFERENCIAS», indica que faltan 2 unidades e incluye su explicación.
8. **Given** una confirmación hecha el 3 de enero y 2 unidades del lote dispensadas el día 2, **When** se confirman 8,
   **Then** las existencias a 31 de diciembre de ese lote son 10 y la pantalla explica el ajuste.
9. **Given** que falta una unidad por rotura sin registrar, **When** se justifica, **Then** la app avisa de que no contará
   como no conforme hasta que se registre su retirada, y permite abrir ese registro.

---

### User Story 3 - Guardar el informe definitivo y continuar el año siguiente (Priority: P2)

La persona da el informe por definitivo. Queda guardado con sus cifras, puede volver a descargarse igual y sus
existencias confirmadas se proponen como existencias iniciales del año siguiente.

**Why this priority**: hace falta para firmar el primer informe, porque hasta entonces lleva la marca «Borrador» (FR-026). Va
después de las otras dos porque se apoya en ellas y el borrador ya sirve para revisar las cifras con el garante.

**Independent Test**: dar por definitivo un año, registrar después un movimiento con fecha de ese año y comprobar que
el informe guardado no cambia y que el siguiente propone las existencias confirmadas.

**Acceptance Scenarios**:

1. **Given** un informe definitivo de 2026 con 102 unidades confirmadas, **When** se abre el de 2027, **Then** propone 102 como
   existencias iniciales e indica de dónde salen.
2. **Given** un informe definitivo, **When** se registra o anula después un movimiento que cambia sus cifras, **Then**
   el guardado no cambia y la app avisa de la diferencia.
3. **Given** un informe definitivo con un error, **When** se corrige, **Then** se crea una versión nueva con su motivo
   y la anterior se conserva.
4. **Given** un año que no ha terminado, **When** se intenta dar por definitivo, **Then** no se permite; solo puede
   verse como borrador.

### Edge Cases

- **Primer año en la app**: si los registros empiezan después del 1 de enero, se avisa de la fecha desde la que hay
  datos. Pueden importarse los movimientos anteriores con la función existente.
- **Envases fraccionados**: la caja cuenta entera al abrirla y lo que quede en ella no es existencia: al confirmar las
  existencias no se cuenta, y la pantalla lo dice. Si no consta el número de
  serie, no se puede saber si dos entregas salieron de la misma caja: cada una cuenta como una caja y se avisa.
- **Importaciones con la cantidad en texto**: cuentan las cajas o envases que indique el texto o, si no indica ninguno, uno.
  «4 jeringas» o «10 sobres» cuentan como 1, porque pueden ser parte de una caja. Se avisa de cuántas hay.
- **Existencias compradas antes del primer informe**: como se parte de 0, lo que ya hubiera a 1 de enero aparece como
  diferencia y hay que explicarlo.
- **Envase devuelto por un cliente**: nunca vuelve a las existencias, aunque Siweb360 lo sume a su stock: al
  confirmar las existencias no se cuenta, y la pantalla lo dice. Si después se
  registra su retirada, no cuenta otra vez.
- **Error de dispensación devuelto al año siguiente**: su salida ya contó en el año anterior. En el año de la devolución
  suma 1 en entradas y 1 en salidas como no conforme, sin cambiar el total.
- **Movimientos de Siweb360 sin confirmar en la app**: no suman en ninguna cifra. Se muestran junto a su lote porque suelen
  explicar una diferencia, y pueden confirmarse desde ahí.
- **Movimiento de Siweb360 que corresponde a una entrada, dispensación o retirada ya registrada**: cuenta una sola vez, por
  ese registro.
- **Confirmación de un movimiento sustituida por otra**: solo cuenta la vigente.
- **Revisiones de inventario, lote o caducidad**: aunque estén confirmadas, no son entradas ni salidas. Se muestran aparte
  porque pueden explicar una diferencia; sumarlas la ocultaría.
- **Envase caducado o roto que sigue en la farmacia**: cuenta como existente hasta que se registra su retirada.
- **Retirada de este año sin registrar cuando el año ya ha terminado**: una retirada nueva lleva la fecha del día y cuenta
  en el año nuevo. Para que cuente en el año del informe se usa la importación de retiradas anteriores.
- **Siweb360 no responde**: se avisa y se puede reintentar. Lo ya confirmado se conserva, y no se puede terminar con una
  lista incompleta.
- **El stock cambia mientras se confirma**: al actualizar la lista se conserva lo confirmado y se marcan para revisar las
  líneas que han cambiado.
- **Producto de Siweb360 sin relacionar con un medicamento, sin lote o sin caducidad**: aparece señalado para
  completarlo o indicar que no es un medicamento; no se omite en silencio.
- **Stock ilimitado o negativo en Siweb360**: la línea aparece sin cantidad válida y la persona escribe las unidades. Los
  productos ilimitados sin relacionar con un medicamento no salen como líneas; se indica cuántos son, para revisarlos.
- **Lote con saldo en el registro que no está en Siweb360**: aparece como línea con 0 unidades en Siweb360, para
  confirmarlo.
- **Entrega registrada en enero con fecha original de diciembre**: cuenta en el año de su fecha original.
- **Retirada de un año anulada en el siguiente**: cuenta como retirada en el primero y se descuenta en el segundo, como
  en el registro. Si una cifra queda negativa, se muestra con un aviso.
- **Total calculado negativo**: se muestra con un aviso; no se corrige ni se oculta.
- **Año sin movimientos**: el informe se genera con ceros y el total es igual a las existencias iniciales.
- **Corrección de un año cuando el siguiente ya es definitivo**: se avisa de que puede afectar a sus existencias
  iniciales; no se cambian solas.

## Requirements _(mandatory)_

### Functional Requirements

**Acceso y generación**

- **FR-001**: La app MUST ofrecer un «Informe anual» dentro de «Registros y Consultas», para un año natural en hora de
  Madrid.
- **FR-002**: Solo la veterinaria responsable y administración MUST poder verlo, generarlo y darlo por definitivo. La
  restricción MUST aplicarse a los datos, no solo al menú.
- **FR-003**: El documento MUST poder imprimirse y guardarse en PDF con los apartados, el orden y los textos del modelo
  del garante, cambiando solo el año y los datos y añadiendo las dos líneas de FR-012 y el apartado de
  FR-034.
- **FR-004**: El nombre, el NIF, la dirección y la población del establecimiento MUST poder indicarse una vez y
  reutilizarse. Sin ellos el informe MUST quedar en borrador. Los valores reales MUST NOT incluirse en el repositorio.

**Balance**

- **FR-005**: Las cantidades MUST expresarse en envases y referirse solo a medicamentos veterinarios; los demás productos no
  cuentan. Un envase fraccionado MUST contar como uno entero, una sola vez aunque se dispense en varias entregas.
- **FR-006**: Las **existencias iniciales** MUST ser 0 en el primer informe y, después, las existencias confirmadas del
  informe definitivo del año anterior. Cambiar ese valor MUST exigir un motivo.
- **FR-007**: Las **entradas** MUST ser las del registro de entradas de la app en el año, más las entradas de Siweb360
  confirmadas en la app con un motivo, salvo las revisiones de FR-010 y las devoluciones de clientes (FR-014).
- **FR-008**: Las **salidas** MUST ser las dispensaciones vigentes, con y sin receta, presenciales y online, más las
  retiradas registradas en la app y las salidas de Siweb360 confirmadas en la app con un motivo, salvo las revisiones de
  FR-010. Cada unidad MUST contarse una sola vez. Las entregas de un cliente que se opone a las estadísticas (specs/026,
  FR-033) MUST contarse también: es un registro oficial.
- **FR-009**: El **total de existencias** MUST ser existencias iniciales + entradas − salidas.
- **FR-010**: Un movimiento de Siweb360 sin confirmar en la app MUST NOT sumar en ninguna cifra. Los confirmados como
  revisión de inventario, de lote o de caducidad MUST NOT sumar en entradas ni salidas, y MUST mostrarse aparte.
- **FR-011**: Las cifras MUST usar las fechas y criterios de los registros de la app, incluidas las importaciones
  vigentes de registros anteriores.

**No conformes**

- **FR-012**: Los no conformes MUST clasificarse según el motivo de las retiradas registradas en la app y de las salidas de
  Siweb360 confirmadas en ella:

  | Motivo en la app               | Línea del informe                        |
  | ------------------------------ | ---------------------------------------- |
  | Caducado                       | Caducados                                |
  | Rotura                         | Rotos/deteriorados                       |
  | Alerta sanitaria               | Retirados del mercado                    |
  | Devolución a proveedor         | Devoluciones a proveedor (línea añadida) |
  | Devolución de cliente (FR-014) | Error de dispensación (línea añadida)    |
  | Robo o pérdida                 | Solo en salidas                          |
  | Otro                           | Solo en salidas                          |

- **FR-013**: El total de no conformes MUST ser la suma de sus cinco líneas y MUST estar incluido en las salidas, sin
  restarse dos veces. La pantalla MUST mostrar aparte las unidades de robo o pérdida y de otros motivos.
- **FR-014**: Una devolución de cliente MUST admitirse solo por error de dispensación, y la persona MUST confirmarlo al
  registrarla en la app. El envase MUST NOT volver a las existencias y MUST contar una sola vez en salidas: la de su
  dispensación, que pasa a ser no conforme, o la de la devolución si esa dispensación se anuló. Si la dispensación es de un
  año anterior, MUST sumar 1 en entradas y 1 en salidas del año de la devolución.

**Salidas fraccionadas**

- **FR-034**: El documento MUST incluir, separado del balance y de los no conformes, un apartado «Salidas fraccionadas» con
  el número de entregas fraccionadas vigentes del año y el número de cajas que suponen. MUST indicar que esas cajas ya
  están incluidas en las salidas y MUST NOT sumarlas otra vez. Si no hubo ninguna, MUST mostrar 0.

**Confirmación de existencias**

- **FR-015**: Antes del informe definitivo, la app MUST ofrecer un paso de confirmación provisional con el inventario de
  medicamentos de Siweb360, una línea por medicamento, lote y caducidad.
- **FR-016**: Cada línea MUST mostrar las unidades de Siweb360 y, como referencia, el saldo según el registro de la app,
  avisando si ese saldo es incompleto porque faltan registros anteriores.
- **FR-017**: La persona MUST confirmar cada línea, o indicar las unidades que hay, y MUST poder corregir lote y caducidad y
  añadir lotes que falten. Ninguna línea MUST darse por confirmada sola.
- **FR-018**: Toda línea cuyas unidades no coincidan con las de Siweb360, comparadas ambas a 31 de diciembre (FR-021), y
  toda línea añadida, MUST exigir una justificación: un motivo de lista y, si es «Otro», una nota.
- **FR-019**: Justificar una línea MUST NOT modificar por sí solo las cifras del informe. Si las unidades faltan por
  un motivo de no conformidad, la app MUST avisar de que hace falta registrar la retirada o confirmar el
  movimiento de Siweb360 que corresponda, y permitir abrirlo.
- **FR-020**: La confirmación MUST guardarse a medias y MUST indicar cuándo se trajo la lista, quién confirmó cada línea y
  cuándo.
- **FR-021**: Las existencias confirmadas MUST referirse al 31 de diciembre. Si una línea se confirma después, la app MUST
  descontar las entradas y sumar las salidas de ese lote registradas desde el 1 de enero hasta ese momento, y mostrar
  el ajuste.
- **FR-022**: La confirmación MUST poder prepararse antes de fin de año, pero solo MUST poder terminarse cuando el año
  haya acabado y tras actualizar la lista. Las líneas cuyas unidades de Siweb360 a 31 de diciembre hayan cambiado desde que se
  confirmaron MUST revisarse de nuevo; una venta o entrada posterior ya registrada en la app no obliga a hacerlo.

**Diferencias**

- **FR-023**: La app MUST comparar el total de existencias (FR-009) con las existencias confirmadas y elegir «EXISTEN» o
  «NO EXISTEN DIFERENCIAS»; esa elección MUST NOT poder contradecir las cifras.
- **FR-024**: Si hay diferencias, MUST exigirse una explicación, que se imprime en el documento. La app MUST proponerla a
  partir de las justificaciones por lote, y la persona puede editarla. La pantalla MUST pedir que no se escriban datos de
  clientes.
- **FR-025**: Antes de dar el informe por definitivo, la app MUST avisar de lo que pueda falsear las cifras: registros que
  empiezan después del 1 de enero, envases fraccionados sin número de serie, cantidades en texto y movimientos de Siweb360 sin confirmar.
  Los avisos informan; no impiden continuar.

**Informe definitivo**

- **FR-026**: Un informe MUST poder darse por definitivo solo si el año ha terminado y constan los datos del
  establecimiento, las existencias iniciales, la confirmación terminada y, si procede, la explicación. Hasta entonces el documento
  MUST llevar la marca «Borrador».
- **FR-027**: El informe definitivo MUST conservar sin cambios sus datos y la confirmación por lote. Una corrección MUST crear una versión nueva
  con motivo, conservando la anterior.
- **FR-028**: La app MUST avisar si los registros actuales ya no coinciden con el informe definitivo.
- **FR-029**: Terminar la confirmación, dar por definitivo y corregir MUST quedar en la auditoría, con quién y cuándo.
- **FR-030**: Los informes definitivos MUST conservarse 5 años desde el fin del año al que se refieren y después MUST
  borrarse, junto con su confirmación de existencias, porque el NIF puede ser un dato personal.

**Datos y textos**

- **FR-031**: El informe MUST NOT incluir datos de propietarios, veterinarios ni recetas. El nombre del representante
  legal no se guarda: se escribe al firmar en papel. Los DNI y NIE que alguien escriba en una nota, un motivo o la
  explicación MUST taparse antes de guardarlos (specs/023, FR-012). Excepción: el NIF del establecimiento
  MUST salir completo, en pantalla, impreso y en las versiones definitivas, aunque sea el DNI de su titular.
- **FR-032**: Confirmar existencias y generar el informe MUST NOT modificar ningún registro ni el stock de Siweb360.
- **FR-033**: Los textos MUST estar en castellano claro, y los términos nuevos MUST añadirse al glosario.

### Key Entities

- **Informe anual**: año, versión, estado (borrador o definitivo), cifras del balance, de los no conformes y de las salidas fraccionadas,
  existencias confirmadas, explicación de diferencias, autor y fecha.
- **Existencias iniciales**: envases a 1 de enero, con su origen (0 en el primer informe o confirmadas el año anterior).
- **Confirmación de existencias**: trabajo provisional de un año, con la fecha en que se trajo la lista, su estado y sus
  líneas. Al dar el informe por definitivo queda fijada con él.
- **Línea de confirmación**: medicamento, lote, caducidad, unidades en Siweb360, unidades confirmadas, ajuste a 31 de
  diciembre, justificación, y quién y cuándo confirmó.
- **Medicamento no conforme**: envase caducado, roto o deteriorado, retirado del mercado, devuelto a proveedor o
  devuelto por un cliente por error de dispensación.
- **Datos del establecimiento**: nombre, NIF, dirección y población.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Con las existencias confirmadas, la persona obtiene el informe listo para firmar en menos de 5 minutos.
- **SC-002**: En el 100 % de los casos de prueba, las cifras coinciden con las sumas de entradas, dispensaciones, retiradas y
  movimientos confirmados en la app ese año, y ningún movimiento de Siweb360 sin confirmar las cambia. Las entregas fraccionadas se
  comparan por cajas (FR-005) y las cantidades en texto, por las cajas o envases que indican.
- **SC-003**: En el 100 % de los informes, iniciales + entradas − salidas = total, y las cinco líneas de no conformes suman su
  total.
- **SC-004**: Un informe definitivo descargado de nuevo muestra las mismas cifras, aunque los registros hayan cambiado.
- **SC-005**: El garante acepta el documento sin pedir cambios de formato ni datos añadidos a mano, salvo lugar, fecha
  y firma.
- **SC-006**: Ningún informe contiene datos personales de clientes ni de veterinarios.
- **SC-007**: En el 100 % de los informes definitivos, cada lote está confirmado por una persona, y toda diferencia con
  Siweb360 tiene su justificación.
- **SC-008**: En el 100 % de los casos de prueba, el número de salidas fraccionadas del documento coincide con las entregas
  fraccionadas vigentes del registro de salidas de ese año.

## Assumptions

- El modelo recibido es el formato válido, y su texto y sus referencias legales son los que indica el garante. No se
  han contrastado con la norma.
- El modelo pide **totales de unidades**, no un desglose por medicamento. Para el detalle ya existen las exportaciones
  de Registros con las fechas del mismo año.
- **Retirado del mercado** equivale al motivo «Alerta sanitaria» de la app, el único que recoge una retirada
  oficial.
- Las devoluciones, los envases fraccionados y las existencias iniciales siguen las decisiones de la sesión del 2026-12-23
  (ver Clarifications).
- Las devoluciones de cliente ya confirmadas en la app se consideran errores de dispensación, el único caso admitido.
- El garante no usa la app (DUDA-28): recibe el documento impreso o en PDF.
- Siweb360 solo da el stock del momento, no el de una fecha pasada; por eso se ajusta al 31 de diciembre (FR-021).
- Las diferencias con Siweb360 se corrigen allí a mano si hace falta; este paso solo las documenta.
- **Fuera de alcance**: desglose por medicamento o lote en el documento firmado, firma electrónica, envío a la
  administración, corrección automática del stock de Siweb360 y registro de la entrega al gestor de residuos.

### Dependencias

- Registros de entradas y salidas, importación de registros anteriores y retiradas (`specs/018`).
- Lectura del stock de Siweb360 por lote y caducidad, y relación de sus productos con los medicamentos.
- Movimientos de Siweb360 y su confirmación con motivo (`specs/011-siweb-stock-entries-enable`).
