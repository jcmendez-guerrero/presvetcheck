# Feature Specification: Nuevo estilo visual según el diseño de Stitch y menú lateral plegable

**Feature Branch**: `023-stitch-ui-collapsible-menu`

**Created**: 2026-12-22

**Status**: Draft

**Input**: User description: "please implement the ui ux style as described in the stich project 8484333022148978254 including all the moder ui standards and for the lateral menu add collapsable capabilities"

## Context

El proyecto de Stitch 8484333022148978254 («Mundo Mascotix Design System») contiene un sistema de diseño y cinco
pantallas de escritorio, cada una en claro y en oscuro: portal de inicio, punto de venta, historias clínicas,
inventario y lotes, y recepción de albaranes.

La app ya comparte con ese diseño la marca, las tipografías, el modo claro y oscuro y la estructura de menú lateral más
cabecera (specs/007). Cambian sobre todo la densidad, las superficies, la jerarquía, las tablas, las etiquetas de
estado y los diálogos. El menú lateral actual ocupa siempre su ancho completo en escritorio: no se puede plegar.

El diseño no se puede copiar tal cual por dos motivos:

- **Enseña módulos que la app no tiene**: DermoSpa, asesoría nutricional, cobro en caja, historias clínicas,
  temperatura de neveras, selector de sede. De esas pantallas se toma el estilo, no las funciones ni los datos.
- **Incumple en parte las normas del proyecto** (SPEC §8): usa textos de 10 px, botones de 28 a 32 px y algún color sin
  contraste suficiente (el ámbar de aviso sobre su fondo da 3,1:1 y el mínimo es 4,5:1). Donde chocan, gana la norma.

### Rasgos del diseño que se adoptan

| Elemento             | Referencia en Stitch                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| Lienzo y superficies | Fondo blanco hielo con tarjetas blancas; en oscuro, azul noche con tarjetas algo más claras                 |
| Tarjetas             | Esquinas de 12 px, sombra muy suave y separación compacta y regular                                         |
| Menú lateral         | Unos 256 px, grupos con rótulo pequeño en mayúsculas, icono más texto y botón de plegar arriba              |
| Cabecera             | Una sola barra baja y fija, con buscador ancho, tema y persona conectada                                    |
| Encabezado de página | Título en azul petróleo, frase de apoyo y acciones a la derecha                                             |
| Botones              | Principal en azul petróleo, secundario en gris azulado claro y peligro en rojo                              |
| Etiquetas de estado  | Píldora de fondo suave con icono y texto                                                                    |
| Tablas               | Cabecera tenue en mayúsculas, dato principal en negrita, dato de apoyo debajo, lotes y cifras de ancho fijo |
| Diálogos             | Cabecera con icono y título, cuerpo desplazable y pie fijo con las acciones                                 |

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Plegar el menú lateral para ganar espacio (Priority: P1)

Quien trabaja en el mostrador o en recepción pliega el menú lateral para dejar más sitio a la receta o a la tabla. El
menú se queda en una franja de iconos desde la que se sigue navegando, y la app recuerda la elección.

**Why this priority**: es la única capacidad nueva que se pide de forma expresa y aporta valor sin el resto.

**Independent Test**: en una pantalla de escritorio, plegar el menú, ir a otra pantalla desde un icono, recargar y
comprobar que sigue plegado; volver a desplegarlo.

**Acceptance Scenarios**:

1. **Given** el menú desplegado en escritorio, **When** la persona pulsa «Plegar menú», **Then** queda una franja con
   solo los iconos y el contenido ocupa el espacio liberado.
2. **Given** el menú plegado, **When** pulsa «Desplegar menú», **Then** vuelven los textos y los rótulos de los grupos.
3. **Given** el menú plegado, **When** pasa el ratón por un icono o llega a él con el teclado, **Then** ve el nombre de
   la pantalla sin que se corte ni quede tapado.
4. **Given** el menú plegado, **When** navega a otra pantalla o recarga, **Then** el menú sigue plegado y la pantalla
   actual queda señalada.
5. **Given** un formulario a medio rellenar, **When** pliega o despliega el menú, **Then** no se pierde ningún dato.
6. **Given** una pantalla de menos de 1024 px, **When** abre el menú, **Then** aparece el cajón actual con iconos y
   textos, aunque en escritorio lo tuviera plegado.

---

### User Story 2 - Trabajar con el estilo nuevo en toda la app (Priority: P1)

El personal ve la app con el estilo de Stitch de forma coherente: el mismo menú, cabecera, tarjetas, botones, campos,
etiquetas y diálogos en todas las pantallas, tanto en claro como en oscuro.

**Why this priority**: es el núcleo de la petición. Aplicado a medias daría dos estilos mezclados.

**Independent Test**: recorrer todas las pantallas en claro y en oscuro y contrastarlas con la tabla de rasgos.

**Acceptance Scenarios**:

1. **Given** cualquier pantalla de la app, **When** se abre, **Then** aplica los rasgos de la tabla y no quedan
   elementos con el estilo anterior.
2. **Given** el tema claro, oscuro o del sistema, **When** se cambia, **Then** toda la pantalla cambia, con el logotipo
   legible.
3. **Given** una persona con un rol concreto, **When** abre el menú, **Then** ve las mismas opciones que hoy, con los
   mismos nombres y destinos.
4. **Given** una línea dispensable, sustituible, no conforme, para pedir o de psicótropo, **When** se muestra,
   **Then** conserva su significado de color y lleva siempre icono y texto.

---

### User Story 3 - Leer y actuar más rápido en las pantallas de trabajo (Priority: P2)

En inicio, resultado, dispensación, recepciones, retiradas, pendientes y registros, la persona localiza de un vistazo lo
importante y la acción principal, con la jerarquía que propone el diseño.

**Why this priority**: lleva el diseño a la composición de cada pantalla. Necesita la base de la historia 2.

**Independent Test**: completar receta → dispensación y una recepción, y comprobar en cada paso que hay una sola acción principal destacada por pantalla, diálogo o tarjeta de línea y que los datos clave se ven sin desplazarse.

**Acceptance Scenarios**:

1. **Given** el inicio, **When** se abre, **Then** los contadores que ya existen aparecen como tarjetas de cifra
   destacada, seguidos de los accesos a las operaciones.
2. **Given** una tabla de recepciones, retiradas o registros, **When** se consulta, **Then** sigue el estilo de tabla del
   diseño y mantiene sus filtros, orden, paginación y columnas.
3. **Given** la dispensación, **When** se abre, **Then** el lote recomendado, su caducidad y su ubicación destacan y el
   cursor sigue en el campo de escaneo.
4. **Given** un diálogo con mucho contenido, **When** se desplaza, **Then** el título y las acciones siguen visibles.

---

### User Story 4 - Usar la app con teclado, lector de pantalla o tableta (Priority: P2)

Cualquier persona usa el estilo nuevo con teclado, lector de pantalla, texto ampliado o pantalla táctil sin perder nada.

**Why this priority**: la accesibilidad AA es un requisito del proyecto y el diseño de partida no la cumple entero.

**Independent Test**: recorrer el flujo principal solo con teclado y ejecutar las comprobaciones de contraste, tamaño
táctil y desbordamiento en ambos temas.

**Acceptance Scenarios**:

1. **Given** el menú, **When** se usa con teclado, **Then** se pliega y despliega, el foco se queda en el mismo botón y
   el lector de pantalla anuncia si está desplegado o plegado.
2. **Given** el menú plegado, **When** un lector de pantalla recorre los iconos, **Then** anuncia el nombre de cada uno.
3. **Given** la preferencia de movimiento reducido, **When** se pliega el menú o se abre un diálogo, **Then** el cambio
   es inmediato, sin animación.
4. **Given** el texto ampliado al 200 %, **When** se usa cualquier pantalla, **Then** no se pierden contenidos ni
   acciones.

### Edge Cases

- Si no se puede guardar o leer la preferencia del menú, aparece desplegado y se puede plegar durante la sesión.
- Al estrechar la ventana por debajo de 1024 px con el menú plegado se pasa al cajón; al ensancharla vuelve plegado.
- En pantallas de poca altura, la franja de iconos se desplaza y el botón de desplegar sigue visible.
- Si el rol no tiene ninguna opción de un grupo, no queda ni el rótulo ni un separador suelto.
- Los nombres largos de medicamento, los lotes largos y las tablas anchas no desbordan la página: la tabla se desplaza
  dentro de su tarjeta.
- El aviso de modo demostración, la banda de sustitución, la de psicótropo y la sesión caducada siguen visibles con el
  menú en cualquiera de los dos estados.
- Los impresos (albarán de retirada y recorrido de trazabilidad) no cambian: no llevan menú, cabecera ni fondo oscuro.
- Plegar el menú con el cursor en el campo de escaneo no hace que se pierda una lectura posterior.

## Requirements _(mandatory)_

### Functional Requirements

**Menú lateral plegable**

- **FR-001**: En pantallas de 1024 px o más, el menú DEBE poder plegarse y desplegarse con un botón siempre visible en
  el propio menú, rotulado «Plegar menú» o «Desplegar menú» según el estado.
- **FR-002**: Plegado, el menú DEBE ocupar como máximo 80 px, mostrar el icono de cada opción permitida y el isotipo de
  la marca, y mantener una separación visible entre grupos.
- **FR-003**: Plegado, cada opción DEBE mostrar su nombre al pasar el ratón y al recibir el foco, y ese nombre DEBE estar
  disponible para los lectores de pantalla.
- **FR-004**: El contenido DEBE ocupar el espacio liberado, sin quedar tapado ni provocar desplazamiento horizontal de
  la página.
- **FR-005**: El estado DEBE recordarse en ese navegador entre pantallas, recargas y sesiones. La primera vez, el menú
  DEBE aparecer desplegado. Al cargar no DEBE verse un salto de un estado a otro.
- **FR-006**: Por debajo de 1024 px DEBE mantenerse el cajón actual, siempre con textos e independiente de la
  preferencia de escritorio.
- **FR-007**: Plegar o desplegar no DEBE recargar la pantalla, perder datos ni mover el foco a otro control. Si se
  acciona con el ratón o el dedo, el foco DEBE quedarse donde estaba: en el campo de escaneo si se estaba escaneando.
- **FR-008**: La pantalla actual DEBE quedar señalada en ambos estados con algo más que el color.

**Estilo visual**

- **FR-009**: Todas las pantallas DEBEN aplicar los rasgos de la tabla del Contexto, incluidos acceso, sesión caducada,
  ayuda, administración, asistente y las páginas para el teléfono.
- **FR-010**: Colores, tamaños de letra, espacios, esquinas y sombras DEBEN salir de una única definición común; ninguna
  pantalla define los suyos.
- **FR-011**: Si el sistema de diseño y las pantallas de Stitch no coinciden (por ejemplo, fondo blanco o blanco hielo),
  DEBEN prevalecer las pantallas.
- **FR-012**: Los temas claro y oscuro DEBEN seguir sus pantallas de referencia, y DEBE mantenerse el selector Claro,
  Oscuro y Sistema con su preferencia guardada.
- **FR-013**: Los estados regulatorios (dispensar, sustituir, no conforme, pedir, psicótropo) DEBEN conservar su
  significado de color, distinguirse entre sí y llevar icono y texto.
- **FR-014**: Cada pantalla, diálogo o tarjeta de línea DEBE destacar como máximo una acción principal; las destructivas
  DEBEN distinguirse de ella. En resultado, cada línea conserva la suya (SPEC §8.4).
- **FR-015**: Los estados de carga, vacío, error, desactivado y éxito DEBEN tener un aspecto común en toda la app.

**Accesibilidad y uso**

- **FR-016**: Si el diseño choca con la accesibilidad AA o con SPEC §8, DEBE prevalecer la norma, con el ajuste visual
  más pequeño posible.
- **FR-017**: El texto DEBE tener un contraste mínimo de 4,5:1 (3:1 si es grande, y también en iconos y bordes que
  transmiten información) en ambos temas.
- **FR-018**: Los controles DEBEN medir al menos 44 × 44 px; en casillas y opciones cuenta la zona pulsable con su
  etiqueta, y quedan exentos los enlaces dentro de un texto. El texto de lectura, los campos y las tablas DEBEN tener al
  menos 14 px, y los rótulos y notas al menos 12 px.
- **FR-019**: Todo DEBE poder usarse con teclado, con foco visible y no tapado por barras fijas; los diálogos DEBEN
  retener el foco, cerrarse con Escape cuando hoy lo permiten y devolverlo al cerrar.
- **FR-020**: Las transiciones DEBEN durar 250 ms o menos. Los indicadores de carga pueden repetirse mientras dure la
  espera. Todas las animaciones DEBEN desactivarse con la preferencia de movimiento reducido.
- **FR-021**: La app DEBE ser utilizable desde 360 px de ancho y con el texto al 200 %.

**Lo que no cambia**

- **FR-022**: No DEBEN cambiar las reglas de validación, permisos, bloqueos, datos guardados, registros, exportaciones,
  impresos ni escrituras en Siweb360.
- **FR-023**: No DEBE eliminarse ni ocultarse ningún aviso, motivo, dato regulatorio o acción que hoy se muestre.
- **FR-024**: No DEBEN aparecer módulos, cifras, estados ni textos de ejemplo de Stitch que la app no respalde con datos
  reales (por ejemplo «Frío 4.2 °C OK» o «Audit trail activo»).
- **FR-025**: Los textos nuevos DEBEN estar en español europeo claro, y las tipografías e iconos no DEBEN descargarse de
  servicios externos.

### Key Entities

- **Preferencia del menú lateral**: desplegado o plegado. Pertenece al navegador del puesto, no a la persona, y no
  contiene datos personales.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Con el menú plegado, el contenido gana al menos 170 px de ancho en una pantalla de 1280 px.
- **SC-002**: Desde el menú plegado se llega a cualquier opción permitida con una sola pulsación.
- **SC-003**: El estado del menú se conserva en el 100 % de las recargas y cambios de pantalla probados.
- **SC-004**: El 100 % de las pantallas cumple la tabla de rasgos en claro y en oscuro, según una revisión pantalla a
  pantalla.
- **SC-005**: Ningún texto ni control incumple los mínimos de contraste, tamaño de letra o tamaño táctil en las pantallas
  revisadas, en ambos temas.
- **SC-006**: Ninguna pantalla se desplaza en horizontal a 360, 768, 1024, 1280 y 1920 px, con el menú en ambos estados.
- **SC-007**: Los flujos de receta → dispensación, recepción y retirada se completan con los mismos pasos o menos que
  hoy, y todas las pruebas de comportamiento existentes siguen pasando.
- **SC-008**: La persona responsable de la farmacia da el visto bueno a inicio, resultado, dispensación y recepciones,
  en claro y en oscuro, antes de publicarlo.

## Assumptions

- «Implementar el estilo» significa adoptar el aspecto y la jerarquía del diseño, no construir los módulos que enseña.
  Quedan fuera DermoSpa, nutrición, cobro en caja, historias clínicas, temperatura, sedes y notificaciones.
- «Estándares modernos de UI» se concreta en accesibilidad AA (WCAG 2.2), diseño adaptable, modo oscuro, movimiento
  reducido, estados coherentes y uso completo con teclado.
- «Plegable» se refiere al menú entero, como el botón «Colapsar menú» del diseño. Plegar cada grupo por separado queda
  fuera: son 13 opciones y caben.
- El menú conserva sus grupos, nombres y destinos actuales; los de Stitch son de otra organización de módulos.
- El contador numérico junto a una opción del menú, que aparece en Stitch, queda fuera: la app no tiene definido qué
  suma cada opción.
- Stitch solo trae pantallas de escritorio. En móvil y tableta se aplica el mismo estilo sobre la disposición actual.
- Esta especificación actualiza el aspecto definido en specs/007; sus requisitos de accesibilidad siguen vigentes.
- El comportamiento de las tablas (filtros, orden, columnas fijas u ocultas, filas alternas) corresponde a specs/020 y
  specs/025. Aquí solo se define su aspecto; lo que ya esté hecho de ellas recibe también el estilo nuevo.
- La referencia es el proyecto de Stitch tal como estaba el 2026-12-22; los cambios posteriores no se incorporan solos.
