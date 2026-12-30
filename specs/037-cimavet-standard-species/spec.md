# Feature Specification: Especies de destino según el estándar de CIMAVet

**Feature Branch**: `037-cimavet-standard-species`

**Created**: 2026-12-29

**Status**: Draft

**Input**: User description: "es necesario conciliar las especies a las que está dirigido para que sean standard conforme
a la especificacion de cimavet"

## Contexto

CIMAVet publica un diccionario de especies de destino: cada especie tiene un código y un nombre, y cada medicamento
indica para cuáles está autorizado. `SPEC.md` §4.1 ya pide normalizar la especie de la receta contra ese diccionario,
pero la app lo cumple a medias. Diagnóstico (código y diccionario descargado; no se han consultado datos del entorno):

- **La revisión de la receta** ofrece diez especies fijas. Sus códigos y nombres son correctos, pero el diccionario
  tiene 371 y los medicamentos usan 138. Burros, cobayas, pavos o gallinas no se pueden elegir.
- **El comparador del vademécum** ofrece otra lista, escrita a mano («Perro», «Equino», «Aves»…). «Equino» existe en el
  diccionario, pero ningún medicamento lo usa: los de caballo están autorizados para «Caballos». La comparación dice «no
  autorizado» aunque lo esté.
- **Al comparar desde el resultado de una receta** sin texto de especie, se supone «Perro» sin avisar.
- **La venta sin receta** admite cualquier texto como especie.
- **La lectura de la receta** solo propone especie para perros y gatos.
- **El registro de salidas** guarda el texto, no el código. «Perro», «Perros» y «Canina» son la misma especie, pero salen
  distintas en el registro y se cuentan por separado en Análisis. Lo mismo pasa con las salidas importadas.

## Clarifications

### Session 2026-12-29

- Q: ¿Qué muestra la columna ESPECIE de las salidas anteriores? → A: El nombre estándar de CIMAVet, con el texto original
  en una columna interna al final.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Elegir cualquier especie de CIMAVet en la receta (Priority: P1)

Quien revisa la receta busca la especie escribiendo parte del nombre y la elige del diccionario de CIMAVet. Las más
habituales salen primero. La comprobación de si el medicamento está autorizado usa esa especie.

**Why this priority**: De la especie dependen la autorización, la sustitución y el uso en cascada. Hoy, si la especie no
está entre las diez, no se puede registrar bien.

**Independent Test**: Revisar una receta para un burro, elegir «Burros», y comprobar que la app dice correctamente si el
medicamento está autorizado y que el registro muestra «Burros».

**Acceptance Scenarios**:

1. **Given** una receta en revisión, **When** se escribe «cob» en la especie, **Then** se ofrece «Cobayas» y se puede
   elegir.
2. **Given** una receta con «CANINA» como texto leído, **When** se abre la revisión, **Then** se propone «Perros», se ve
   el texto leído al lado y la persona puede cambiarlo.
3. **Given** un texto leído que no corresponde a una única especie, **When** se abre la revisión, **Then** no se propone
   ninguna y se pide elegirla.
4. **Given** una especie de la que la app no sabe si es productora de alimentos, **When** se elige, **Then** la persona
   debe responder sí o no antes de confirmar; la app no lo supone.
5. **Given** la especie «Perras gestantes» y un medicamento autorizado para «Perros», **When** se muestra el medicamento,
   **Then** aparece como autorizado y no se propone uso en cascada.

---

### User Story 2 - La misma especie en todas las pantallas (Priority: P1)

En el comparador, la comparación desde una receta, la venta sin receta y el asistente se usa la misma lista de especies y
se obtiene la misma respuesta para el mismo animal y medicamento.

**Why this priority**: Hoy el comparador puede decir que un medicamento no está autorizado cuando sí lo está.

**Independent Test**: Comparar dos medicamentos autorizados para «Caballos» y comprobar que la especie coincide en el
comparador, en la receta y en el asistente.

**Acceptance Scenarios**:

1. **Given** dos medicamentos autorizados para «Caballos», **When** se comparan eligiendo «Caballos», **Then** la especie
   figura como coincidente.
2. **Given** una receta sin especie identificada, **When** se compara una alternativa, **Then** la app pide la especie en
   vez de suponer «Perros».
3. **Given** una venta sin receta, **When** se indica la especie, **Then** se elige de la lista de CIMAVet.
4. **Given** una venta sin receta en la que no se indica especie, **When** se registra, **Then** se anotan las especies
   autorizadas del medicamento, como hasta ahora.
5. **Given** una pregunta al asistente sobre un término ambiguo, como «ave», **When** responde, **Then** pide concretar la
   especie y no elige por su cuenta.

---

### User Story 3 - Conciliar las especies ya registradas (Priority: P2)

La veterinaria responsable ve las salidas anteriores e importadas agrupadas por especie estándar, y una lista de los
textos que la app no ha podido relacionar, para asignarles su especie una sola vez.

**Why this priority**: Corrige registros y estadísticas ya existentes, pero no bloquea el trabajo diario.

**Independent Test**: Con salidas «Perro», «Perros», «CANINA» y «conejillo», comprobar que las tres primeras se cuentan
juntas como «Perros» y que la cuarta queda pendiente hasta que se le asigna especie.

**Acceptance Scenarios**:

1. **Given** salidas con receta «Perro», «PERROS» y «canina», **When** se abre Análisis, **Then** aparece una sola fila
   «Perros» con la suma.
2. **Given** un texto sin correspondencia, **When** la veterinaria responsable le asigna una especie, **Then** todas las
   salidas con ese texto pasan a contarse en ella y queda anotado quién lo hizo y cuándo.
3. **Given** una asignación equivocada, **When** la veterinaria responsable la cambia, **Then** se aplica la nueva y se
   conserva la anterior en el historial.
4. **Given** cualquier conciliación, **When** se consulta una salida anterior, **Then** sigue disponible el texto que se
   guardó en su día.
5. **Given** una salida anterior con «canina», **When** se exporta el registro, **Then** ESPECIE muestra «Perros» y la
   columna interna del final muestra «canina».
6. **Given** una salida anterior con un texto sin correspondencia, **When** se exporta el registro, **Then** ESPECIE
   muestra ese mismo texto.

---

### Edge Cases

- **Nombres repetidos**: el diccionario tiene nombres iguales con códigos distintos («Pavos», «Cabras», «Ovejas
  gestantes»). Se ofrece una sola opción, la que usan los medicamentos.
- **Entradas que no son un animal concreto**: «Sin especificar», «Instalaciones ganaderas», «Humanos» o «Todas las
  especies» no se ofrecen para una receta ni una venta.
- **Uso alimentario en el nombre**: «Caballos» y «Caballos no destinados a consumo humano» son especies distintas. No se
  unen ni se cambia una por otra.
- **Texto con varias especies** (venta sin receta sin especie indicada): se reconoce cada una, sin contarlas como una
  especie nueva. Análisis sigue calculando la distribución solo con recetas.
- **Especie retirada o renombrada por CIMAVet**: los registros anteriores conservan la suya; en recetas nuevas se ofrece
  la vigente.
- **Diccionario no disponible**: se usa la última copia local. Si no hay ninguna, se avisa y no se inventa una lista.
- **Borrador anterior al cambio** con especie sin código: al abrirlo se propone la correspondencia o se pide elegirla.
- **Receta con una especie que el diccionario no recoge**: la persona elige la más próxima que sea correcta o deja la
  receta con el defecto de especie, que sigue las reglas de forzado actuales.

## Requirements _(mandatory)_

### Functional Requirements

**Lista única**

- **FR-001**: Toda especie que se elija en la app MUST proceder del diccionario de especies de destino de CIMAVet, con su
  código y su nombre oficial. No MUST quedar ninguna lista de especies escrita a mano en las pantallas.
- **FR-002**: La lista MUST actualizarse con la sincronización habitual de CIMAVet, sin cambiar la app.
- **FR-003**: La persona MUST poder buscar por parte del nombre, sin distinguir mayúsculas ni tildes, y ver primero las
  especies habituales de la farmacia.
- **FR-004**: Las entradas repetidas MUST mostrarse una vez y las que no designan un animal MUST NOT ofrecerse.

**Correspondencia de textos**

- **FR-005**: El sistema MUST relacionar un texto con una especie cuando coincida con su nombre oficial, en singular o
  plural, o con un sinónimo aprobado (por ejemplo, «canina» → «Perros»).
- **FR-006**: Los sinónimos MUST estar en una lista versionada aprobada por la veterinaria responsable.
- **FR-007**: Si un texto no corresponde a una sola especie, el sistema MUST dejarlo sin asignar y pedir que se elija. MUST
  NOT suponer una especie por defecto en ninguna pantalla.
- **FR-008**: El mismo texto MUST dar la misma especie en la lectura de recetas, la revisión, el comparador, la venta, el
  asistente y las importaciones.

**Receta y autorización**

- **FR-009**: La especie propuesta desde la lectura MUST mostrarse junto al texto original y confirmarla una persona.
- **FR-010**: Al elegir una especie, el sistema MUST proponer si es productora de alimentos solo cuando conste en la
  configuración aprobada; si no consta, MUST exigir una respuesta expresa.
- **FR-011**: La indicación «autorizado / no autorizado para esta especie» MUST ser la misma en todas las pantallas y en
  el motor de reglas, incluidas las subcategorías cubiertas por su especie base.
- **FR-012**: Esta función MUST NOT ampliar las autorizaciones: que una especie quede cubierta por otra solo cambia
  mediante las reglas aprobadas por la veterinaria responsable.

**Registro e histórico**

- **FR-013**: Cada salida nueva MUST guardar el código y el nombre oficial de la especie. En ventas sin receta sin especie
  indicada MUST guardar las especies autorizadas del medicamento.
- **FR-014**: Las dispensaciones y salidas ya registradas MUST NOT modificarse. La conciliación MUST guardarse aparte y
  conservar el texto original.
- **FR-015**: Análisis MUST agrupar y filtrar por especie estándar, también las salidas anteriores e importadas. Los textos
  sin correspondencia MUST aparecer como «Sin identificar», con su número.
- **FR-016**: La veterinaria responsable MUST poder ver los textos sin correspondencia y asignarles una especie. Cada
  asignación o cambio MUST quedar registrado con persona y fecha.
- **FR-017**: En el registro de salidas y sus exportaciones, la columna ESPECIE MUST mostrar el nombre estándar de
  CIMAVet, también en las salidas anteriores e importadas ya conciliadas. Si el texto no tiene correspondencia, MUST
  mostrar el texto original.
- **FR-018**: El texto original MUST mostrarse en una columna interna añadida al final, sin cambiar el nombre ni el orden
  de las columnas obligatorias (`SPEC.md` §4.8).

### Key Entities

- **Especie de destino**: especie del diccionario de CIMAVet. Código, nombre oficial, si está vigente y si se ofrece al
  elegir.
- **Sinónimo de especie**: texto habitual y la especie a la que equivale. Lista versionada y aprobada.
- **Conciliación de especie**: texto ya registrado, especie asignada, quién la asignó y cuándo. No altera la salida.
- **Salida registrada**: dispensación, venta sin receta o salida importada. Conserva su texto original; las nuevas añaden
  el código de especie.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: El 100 % de las salidas nuevas con especie indicada queda con un código de especie de CIMAVet.
- **SC-002**: Las 138 especies que hoy usan los medicamentos de CIMAVet se pueden elegir en la revisión, salvo las
  excluidas expresamente por no designar un animal concreto.
- **SC-003**: Para un mismo medicamento y especie, revisión, comparador, asistente y motor de reglas coinciden en el 100 %
  de los casos de prueba.
- **SC-004**: En Análisis ninguna especie aparece en más de una fila por diferencias de escritura reconocidas.
- **SC-005**: Una persona encuentra y elige una especie poco habitual en menos de 10 segundos.
- **SC-006**: Ninguna salida anterior cambia: el texto original de todas ellas es idéntico antes y después.

## Assumptions

- «Especies a las que está dirigido» son las especies de destino del medicamento y, por tanto, la especie del animal en
  recetas, ventas y registros.
- El estándar es el diccionario de especies de destino de CIMAVet que la app ya sincroniza. No hace falta otra fuente.
- Las cifras del contexto (371 y 138) son del diccionario descargado al redactar esta especificación y pueden cambiar.
- El diccionario no indica si una especie es productora de alimentos. Se mantienen las propuestas actuales para las diez
  especies de hoy; el resto requiere respuesta hasta que la veterinaria responsable las clasifique.
- «Equino» no se convierte solo en «Caballos»: también puede ser un burro o un poni. Se pide elegir, salvo que la
  veterinaria responsable apruebe el sinónimo.
- La lista inicial de sinónimos será corta (perros y gatos, como hoy) y crecerá con los textos pendientes.
- La severidad de los defectos de especie y las reglas de sustitución no cambian.
- Un registro exportado de nuevo puede mostrar en ESPECIE un nombre distinto del que figura en un fichero ya entregado. Se
  acepta; la columna interna permite cotejarlos.
- Fuera de alcance: normalizar formas, vías o indicaciones, y cambiar la especie en Siweb360.
