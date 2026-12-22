# Tasks: Nuevo estilo visual según Stitch y menú lateral plegable

**Input**: documentos de `/specs/023-stitch-ui-collapsible-menu/`: [plan.md](./plan.md), [spec.md](./spec.md),
[research.md](./research.md) (decisiones D1 a D15), [data-model.md](./data-model.md), [contracts/ui.md](./contracts/ui.md),
[quickstart.md](./quickstart.md)

**Tests**: incluidas. La constitución (principio II) y SC-005 a SC-007 las exigen.

**Organization**: por historia de usuario. Las entregas (PR 1, 2 y 3) están en «Implementation Strategy».

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (ficheros distintos, sin depender de tareas pendientes)
- **[Story]**: historia de usuario de la spec
- Rutas desde la raíz del repositorio; `src/` y `e2e/` sin prefijo significan `apps/web/src/` y `apps/web/e2e/`

## Reglas para todas las tareas

- Node 22 y pnpm 9. Sin dependencias nuevas.
- No cambia ningún `data-testid`, `role`, `id`, nombre accesible ni texto visible existente, salvo que la tarea lo diga.
- «Migrar» un fichero significa: aplicar la tabla de sustituciones de `contracts/ui.md` §2 con criterio, quitar los `dark:`
  que el token ya resuelve, subir la letra a los mínimos (14 px lectura, campos y tablas; 12 px rótulos), usar las piezas
  comunes, también `Cargando` y `Mensaje` para carga, vacío, error y éxito (FR-015), y revisar la pantalla en claro y en
  oscuro. El texto de lectura en `text-xs` se sube a mano: la auditoría solo mide 14 px en campos y tablas. No se toca lógica, consultas ni permisos.
- Impresos: el `<article>` de `src/paginas/retirada-albaran.tsx` no se toca; el de `src/paginas/trazabilidad.tsx` solo cambia en
  pantalla (`not-print:`) y se imprime igual que antes.
- Al cerrar cada fase: `pnpm lint && pnpm typecheck && pnpm test` y `pnpm test:e2e`.

---

## Phase 1: Setup

**Purpose**: partir de una base conocida y poder comparar

- [X] T001 Actualizar la rama con `origin/main` y comprobar si `claude/amazing-bardeen-f5aeb8` y `claude/youthful-boyd-6721e8` ya están fusionadas, y en qué punto están specs/025 (tablas) y specs/026 (página `/analisis` y opción de menú nueva); anotar en `specs/023-stitch-ui-collapsible-menu/plan.md` (Riesgos) lo que siga pendiente
- [X] T002 Ejecutar `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm test:e2e` sin cambios y anotar cualquier fallo previo en `specs/023-stitch-ui-collapsible-menu/plan.md` (Riesgos)
- [X] T003 Guardar fuera del repositorio, con datos de prueba, los PDF de un albarán de retirada (`src/paginas/retirada-albaran.tsx`) y de un recorrido con avisos (`src/paginas/trazabilidad.tsx`), y capturas de todas las rutas en claro y en oscuro a 1280 px, como referencia de «antes»

---

## Phase 2: Foundational

**Purpose**: lo que necesitan el menú y los diálogos

**⚠️ CRITICAL**: bloquea todas las historias

- [X] T004 [P] Crear `src/lib/preferencias.ts` con `leerPreferencia(clave, valores, porDefecto)` y `guardarPreferencia(clave, valor)`, que nunca lanzan (almacenamiento bloqueado, ausente o valor desconocido), y su prueba `src/lib/preferencias.test.ts` con esos tres casos
- [X] T005 [P] En `src/lib/a11y.ts`, guardar `alCerrar` en una referencia y sacarla de las dependencias del efecto de `useFocusTrap` (D10); comprobarlo en `e2e/foco-visible.spec.ts`: escribir varias letras en un diálogo no saca el foco del campo
- [X] T006 Usar `src/lib/preferencias.ts` para el tema (`mmx-tema-ui`) en `src/componentes/layout.tsx`, sin cambiar su comportamiento (depende de T004)

**Checkpoint**: base lista; `e2e/tema.spec.ts` sigue pasando

---

## Phase 3: User Story 1 - Plegar el menú lateral para ganar espacio (Priority: P1) 🎯 MVP

**Goal**: menú de 256 px que se pliega a 72 px, recuerda la elección y no estorba al escaneo

**Independent Test**: a 1280 px, plegar, navegar desde un icono, recargar (sigue plegado) y desplegar

### Tests for User Story 1

> Escribirlas primero y comprobar que fallan

- [X] T007 [US1] Crear `e2e/menu-plegable.spec.ts` con los seis escenarios de la historia 1: ancho ≤ 80 px y contenido ≥ 170 px más ancho a 1280 px (SC-001); recarga y navegación conservan el estado; nombre visible junto a su icono (±2 px) con ratón, con Tab y con el menú desplazado en una ventana de 500 px de alto; Escape oculta el nombre; formulario a medias intacto; cajón con textos a 900 px y vuelta al estado guardado a 1280 px; con un rol sin opciones en un grupo no queda rótulo ni separador suelto; el aviso de modo demostración se ve en ambos estados; a 500 px de alto el botón sigue visible
- [X] T008 [US1] Añadir a `e2e/menu-plegable.spec.ts`: escribir en un campo, pulsar «Plegar menú» con el ratón y seguir escribiendo sin perder el foco (FR-007); con teclado el foco se queda en el botón y `aria-expanded` cambia; plegado, cada opción de «Navegación principal» se encuentra por su nombre y lleva a su pantalla con una pulsación (SC-002)

### Implementation for User Story 1

- [X] T009 [US1] En `src/componentes/layout.tsx`, añadir el estado del menú con clave `mmx-menu-lateral` y valores `plegado`/`desplegado` leído en el estado inicial (D6), pasarlo a `Sidebar` y subir el máximo del contenido de `max-w-6xl` a `max-w-7xl` (D9)
- [X] T010 [US1] En `src/componentes/sidebar.tsx`, extraer la lista de grupos y opciones, hoy duplicada, para que la compartan el menú fijo y el cajón
- [X] T011 [US1] En `src/componentes/sidebar.tsx`, implementar el estado plegado según `contracts/ui.md` §4: 256/72 px con transición de 200 ms solo al accionar, isotipo `/favicon.png`, separador entre grupos con el rótulo disponible para el lector (solo entre grupos con alguna opción permitida), y opción actual con `aria-current`, fondo, negrita y barra lateral
- [X] T012 [US1] En `src/componentes/sidebar.tsx`, añadir el botón «Plegar menú»/«Desplegar menú» en la cabecera del menú, fuera de la zona desplazable, de 44 × 44 px, con `aria-expanded`, `aria-controls` y `mousedown` sin acción por defecto (D8)
- [X] T013 [US1] En `src/componentes/sidebar.tsx`, convertir el texto de cada opción en etiqueta emergente al plegar: posición fija con la altura medida al pasar el ratón, enfocar y desplazar; Escape la oculta sin mover el foco (D7). No poner `transform` ni `backdrop-filter` en el `<aside>`
- [X] T014 [P] [US1] Explicar cómo plegar el menú en `src/paginas/ayuda.tsx`
- [X] T015 [US1] Ajustar `e2e/sidebar-navegacion.spec.ts` y `src/componentes/layout-adversarial.test.tsx` a los anchos nuevos, sin quitar comprobaciones de comportamiento

**Checkpoint**: historia 1 completa y publicable sola (PR 1)

---

## Phase 4: User Story 2 - Trabajar con el estilo nuevo en toda la app (Priority: P1)

**Goal**: una única definición de estilo aplicada a todas las rutas de `src/main.tsx` (21 al planificar; `/analisis` si specs/026 entra antes), en claro y en oscuro

**Independent Test**: recorrer todas las pantallas en ambos temas y contrastarlas con la tabla de rasgos de la spec

### Tests for User Story 2

- [X] T016 [P] [US2] Ampliar `src/estilos.test.ts` con todos los pares de `contracts/ui.md` §1 (4,5:1 texto, 3:1 `borde-campo`) y los cinco estados regulatorios sobre `fondo` y `superficie` nuevos, en ambos temas
- [X] T017 [P] [US2] Añadir a `e2e/helpers.ts` la función `auditarPantalla(page)` (D13): contraste, letra de 12 px o más en general y de 14 px o más en campos y celdas de tabla, controles de 44 × 44 px (en casillas y opciones, la unión con su etiqueta; exentos los enlaces dentro de un texto y lo desactivado en contraste) y desbordamiento horizontal, reutilizando `contrastRatio` y `compositeColor`; devuelve la lista de incumplimientos con su selector
- [X] T018 [US2] Crear `e2e/estilo-pantallas.spec.ts` con la lista de rutas en ambos temas a 1280 px usando `auditarPantalla`; cada ruta se añade a la lista al migrarla (depende de T017)

### Base común

- [X] T019 [US2] Actualizar en `src/estilos.css` los tokens claros y oscuros de `contracts/ui.md` §1, incluidos los nuevos `menu`, `accion`, `accion-hover`, `sobre-accion`, `secundario` y `borde-campo`; no tocar los estados regulatorios ni las primitivas `mmx-*` (D1 a D3)
- [X] T020 [US2] En un commit propio, mover en `src/estilos.css` las reglas de color de `input, select, textarea` a `@layer base`, dejando fuera la altura mínima (D5); revisar los formularios de `src/paginas/revision.tsx`, `src/paginas/alta-manual.tsx`, `src/paginas/recepciones.tsx`, `src/paginas/retiradas.tsx`, `src/paginas/venta.tsx` y `src/paginas/admin.tsx` en ambos temas
- [X] T021 [US2] Añadir en `src/estilos.css` `min-width: 44px` a la regla de `button`, la variable `--altura-cabecera` a 56 px y la clase `.tabla` dentro de `@layer components`, para que las utilidades de cada tabla y las filas alternas de specs/025 le ganen (D4, D11, D12)
- [X] T022 [US2] Restilizar en `src/componentes/ui.tsx` `Boton`, `Tarjeta`, `Campo` (error y «Revisar» visibles en borde y fondo), `Etiqueta`, `Info`, `Mensaje` con icono que no se imprime y `Cargando`, sin cambiar sus propiedades, y adaptar `src/componentes/ui.test.tsx`
- [X] T023 [US2] Añadir `Dialogo` y `Pildora` a `src/componentes/ui.tsx` según `contracts/ui.md` §3, con prueba en `src/componentes/ui.test.tsx` (rol, nombre, pie y que sin `alEscape` no se ofrece cierre)
- [X] T024 [US2] Añadir `descripcion` opcional a `Pagina` y el título de 24 px en `src/componentes/layout.tsx`
- [X] T025 [P] [US2] Usar la forma de `Pildora` en `src/componentes/estado.tsx`, conservando `data-decision`, textos, iconos y colores de estado
- [X] T026 [P] [US2] Migrar `src/componentes/sidebar.tsx` al token `menu` y adaptar en el mismo cambio las clases que comprueba `src/componentes/layout-adversarial.test.tsx`
- [X] T027 [P] [US2] Migrar `src/componentes/topbar.tsx`: 56 px de alto, buscador más ancho, selector de tema con opciones de 44 px y las mismas acciones
- [X] T028 [P] [US2] Migrar `src/componentes/bandas.tsx` y colocar las bandas debajo de la cabecera con `--altura-cabecera` (D12)
- [X] T029 [P] [US2] Migrar `src/componentes/visor-receta.tsx` con el mismo ajuste de posición
- [X] T030 [P] [US2] Pasar `src/componentes/forzado.tsx` a `Dialogo` sin Escape; la casilla, el motivo y el botón no principal quedan igual
- [X] T031 [P] [US2] Pasar `src/componentes/ticket-multi-rx.tsx` a `Dialogo` sin Escape y su tabla a `.tabla`
- [X] T032 [P] [US2] Pasar `src/componentes/movil-pc.tsx` a `Dialogo`, manteniendo el portal a `body` y el fondo blanco del código QR
- [X] T033 [P] [US2] Pasar `src/componentes/dialogo-copia.tsx` a `Dialogo` con Escape
- [X] T034 [P] [US2] Pasar `src/componentes/sesion-caducada.tsx` a `Dialogo` con rol `alertdialog` y sin Escape
- [X] T035 [P] [US2] Migrar `src/componentes/escaner.tsx` y añadirle `useFocusTrap`, manteniendo el velo negro de la cámara
- [X] T036 [P] [US2] Migrar `src/componentes/comando-buscar.tsx` y `src/componentes/estado-busqueda.tsx`
- [X] T037 [P] [US2] Migrar `src/componentes/asistente.tsx`, con su tabla a `.tabla`
- [X] T038 [P] [US2] Migrar `src/componentes/ficha-medicamento.tsx`, `src/componentes/relacionar-siweb.tsx`, `src/componentes/lotes-vendidos.tsx` y `src/componentes/tras-dispensar.tsx`
- [X] T039 [P] [US2] Migrar `src/componentes/tabla-registro.tsx` a `.tabla` con celdas de 14 px, sin tocar columnas, orden ni columna fija

### Pantallas

Cada tarea añade sus rutas a `e2e/estilo-pantallas.spec.ts`; las rutas con identificador se auditan dentro de un flujo real.

- [X] T040 [P] [US2] Migrar `src/paginas/nueva-receta.tsx`, `src/paginas/alta-manual.tsx` y `src/paginas/registro.tsx`
- [X] T041 [P] [US2] Migrar `src/paginas/revision.tsx`
- [X] T042 [P] [US2] Migrar `src/paginas/resultado.tsx` y pasar la sustitución manual a `Dialogo` sin Escape
- [X] T043 [P] [US2] Migrar `src/paginas/dispensacion.tsx` y `src/paginas/venta.tsx`
- [X] T044 [P] [US2] Migrar `src/paginas/sustitucion.tsx`
- [X] T045 [P] [US2] Migrar `src/paginas/recepciones.tsx`, `src/paginas/recepciones-tabla.tsx` y `src/paginas/aviso-coste-proveedor.tsx`
- [X] T046 [P] [US2] Migrar `src/paginas/retiradas.tsx` y solo los controles no impresos de `src/paginas/retirada-albaran.tsx`; comparar el PDF con el de T003
- [X] T047 [P] [US2] Migrar `src/paginas/inicio.tsx` y adaptar `src/paginas/inicio.test.tsx` y `src/paginas/inicio-adversarial.test.tsx` a los tokens
- [X] T048 [P] [US2] Migrar `src/paginas/pendientes.tsx`
- [X] T049 [P] [US2] Migrar `src/paginas/registros.tsx`, `src/paginas/trazabilidad.tsx` y `src/paginas/vademecum.tsx`; en trazabilidad, dejar el «⚠» escrito a mano de los avisos solo para el impreso, porque `Mensaje` ya trae icono en pantalla, y comparar el PDF con el de T003
- [X] T050 [P] [US2] Migrar `src/paginas/admin.tsx`
- [X] T051 [P] [US2] Migrar `src/paginas/asistente-historico.tsx` y `src/paginas/ayuda.tsx`
- [X] T052 [P] [US2] Migrar `src/paginas/movil.tsx` y `src/componentes/pagina-acceso.tsx`, comprobando el móvil a 360 px
- [X] T053 [US2] Añadir a `src/estilos.test.ts` la prueba que prohíbe colores de paleta, `bg-white`, hexadecimales y letra menor de 12 px en `src/**/*.tsx` y `src/lib/`, con las excepciones de `contracts/ui.md` §1 (depende de T025 a T052)
- [X] T054 [US2] Actualizar los selectores de `e2e/tarjetas-elevacion.spec.ts`

**Checkpoint**: no queda ninguna pantalla con el estilo anterior

---

## Phase 5: User Story 3 - Leer y actuar más rápido en las pantallas de trabajo (Priority: P2)

**Goal**: jerarquía de Stitch en las pantallas de trabajo, con una sola acción principal por pantalla, diálogo o tarjeta de línea

**Independent Test**: completar receta → dispensación y una recepción; en cada paso hay una acción principal y los datos
clave se ven sin desplazarse a 1280 × 800

### Tests for User Story 3

- [X] T055 [US3] Añadir a `e2e/estilo-pantallas.spec.ts` que en inicio, resultado, dispensación, recepciones, retiradas, pendientes y registros hay como máximo una acción principal visible (elemento con la clase `bg-accion`) por pantalla, diálogo o tarjeta de línea (FR-014), y que a 1280 × 800 se ven sin desplazarse el estado y la acción de la primera línea en resultado, y el lote recomendado, su caducidad, su ubicación y el campo de escaneo en dispensación

### Implementation for User Story 3

- [X] T056 [P] [US3] En `src/paginas/inicio.tsx`, mostrar los contadores que ya existen como tarjetas de cifra destacada, seguidos de los accesos; ninguna cifra nueva (FR-024)
- [X] T057 [P] [US3] En `src/paginas/resultado.tsx`, ordenar cada línea como estado, medicamento, motivos y acción, sin ocultar motivos ni evidencias (FR-023)
- [X] T058 [P] [US3] En `src/paginas/dispensacion.tsx`, destacar lote recomendado, caducidad y ubicación; el foco sigue en `#campo-escaneo`
- [X] T059 [P] [US3] En `src/paginas/recepciones.tsx`, dejar una acción principal por paso y fijas las acciones de los formularios largos
- [X] T060 [P] [US3] En `src/paginas/retiradas.tsx`, `src/paginas/pendientes.tsx` y `src/paginas/registros.tsx`, dejar una acción principal y las demás como secundarias, con las destructivas en `peligro`
- [X] T061 [US3] Unificar carga, vacío y error con `Cargando` y `Mensaje` en `src/paginas/` (pantallas de T056 a T060), sin cambiar sus textos (FR-015)

**Checkpoint**: los flujos se completan con los mismos pasos o menos (SC-007)

---

## Phase 6: User Story 4 - Usar la app con teclado, lector de pantalla o tableta (Priority: P2)

**Goal**: AA en todas las pantallas, ambos temas y ambos estados del menú

**Independent Test**: flujo principal solo con teclado y auditoría completa sin incumplimientos

- [X] T062 [US4] Ampliar `e2e/estilo-pantallas.spec.ts` a 360, 768, 1024, 1280 y 1920 px con el menú en ambos estados, y a 640 px como equivalente del 200 % (SC-006, FR-021); medir a todos los anchos solo el desbordamiento y dejar contraste, letra y tamaño en uno de escritorio y otro de móvil para contener la duración
- [X] T063 [P] [US4] Añadir a `e2e/menu-plegable.spec.ts` la preferencia de movimiento reducido: plegar es inmediato (FR-020)
- [X] T064 [P] [US4] Añadir a `e2e/foco-visible.spec.ts` que cada diálogo pasado a `Dialogo` y la cámara retienen el foco y lo devuelven al cerrar, y que Escape no cierra forzado, ticket ni sustitución manual
- [X] T065 [P] [US4] Añadir a `e2e/humo.spec.ts` que la banda de sustitución queda debajo de la cabecera al desplazar, y que el foco no queda tapado por ella (FR-019)
- [X] T066 [US4] Corregir los incumplimientos que aparezcan en T062 a T065, en `src/estilos.css` o en la pieza común antes que en cada pantalla
- [ ] T067 [US4] Recorrer receta → dispensación solo con teclado y con VoiceOver, y anotar el resultado en `specs/023-stitch-ui-collapsible-menu/quickstart.md`

**Checkpoint**: SC-005 y SC-006 cumplidos

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T068 [P] Actualizar `SPEC.md` §2.1 (tokens nuevos y tamaños) y §8 (menú plegable)
- [X] T069 Buscar clases y código sin uso tras la migración en `src/estilos.css` y `src/componentes/`, y borrarlos
- [X] T070 Hacer el recorrido manual de `specs/023-stitch-ui-collapsible-menu/quickstart.md`, incluida la comparación de los dos impresos con los de T003
- [X] T071 Preparar capturas de todas las rutas en ambos temas junto a su referencia de Stitch y revisarlas contra la tabla de rasgos de `specs/023-stitch-ui-collapsible-menu/spec.md` (SC-004)
- [ ] T072 Obtener el visto bueno de la persona responsable de la farmacia a inicio, resultado, dispensación y recepciones, y anotarlo en `specs/023-stitch-ui-collapsible-menu/quickstart.md` (SC-008); bloquea la fusión en `main` de los PR 2 y 3
- [X] T073 Pasar `pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e` y `pnpm build` en la raíz del repositorio (`package.json`)

---

## Dependencies & Execution Order

```text
Setup (T001–T003) → Foundational (T004–T006) → US1 (T007–T015)
                                             ↘
                                    US1 → US2 (T016–T054) → US3 (T055–T061) → US4 (T062–T067) → Polish
```

- **US1** no depende de otras historias.
- **US2** va después de US1 porque ambas cambian `layout.tsx` y `sidebar.tsx`.
- **US3** necesita la base de US2. Cada una de sus tareas solo necesita migrada su propia pantalla.
- **US4** comprueba el resultado final. Sus defectos se detectan antes gracias a la auditoría de T018.
- Dentro de US2: T019 → T020 → T021 (mismo fichero) → T022 → T023 → T024. Después, T025 a T052 en paralelo. T053 y T054 al
  final.
- T042 necesita T023. T030 a T034 necesitan T005 y T023.
- Los `[P]` de pantallas comparten `e2e/estilo-pantallas.spec.ts`: solo añaden una línea a la lista de rutas.

## Parallel Example

```text
US1:  T014 junto a T010–T013
US2:  T016 y T017
      T030, T031, T032, T033, T034 (un diálogo cada una)
      T041, T042, T043, T045, T047, T050 (una pantalla cada una)
US3:  T056, T057, T058, T059, T060
US4:  T063, T064, T065
```

Playwright usa puertos fijos (3101, 3102 y 5174) y un solo proceso: no lanzar dos ejecuciones a la vez en la misma máquina,
tampoco desde otro worktree.

## Implementation Strategy

| Entrega  | Tareas                                                 | Publicable                       |
| -------- | ------------------------------------------------------ | -------------------------------- |
| **PR 1** | T001 a T015                                            | Sí. Es el MVP                    |
| **PR 2** | T016 a T039 (base común)                               | No: se publica junto con el PR 3 |
| **PR 3** | T040 a T073; se puede dividir por bloques de pantallas | Sí, tras el visto bueno de T072  |

1. Terminar el PR 1 y validarlo en el mostrador antes de seguir.
2. Cada fusión en `main` despliega sola en el entorno `dev` (`.github/workflows/ci.yml`). Por eso el PR 2 no se fusiona en
   `main` por separado: el PR 3 y sus bloques se abren contra la rama del PR 2, y esa rama entra en `main` una sola vez,
   con todas las pantallas migradas y el visto bueno de T072. Mientras tanto, traer `main` a esa rama a menudo.
3. Orden de pantallas: flujo de receta, recepciones y retiradas, inicio y pendientes, registros, administración y el resto.

## Phase 8: Convergence

- [X] T074 Dejar una sola acción principal por pestaña en `apps/web/src/paginas/admin.tsx`: pestaña elegida y botones repetidos por fila, sin el relleno de la principal per FR-014 (partial)
- [X] T075 Pasar a secundarias las acciones que compiten con la principal en `apps/web/src/paginas/revision.tsx` (Elegir), `apps/web/src/componentes/tras-dispensar.tsx` (simular cobro) y `apps/web/src/paginas/movil.tsx` (otra página) per FR-014 (partial)
- [X] T076 Dar a las dos tablas de `apps/web/src/paginas/trazabilidad.tsx` la cabecera del estilo nuevo solo en pantalla, sin cambiar el impreso per FR-009 (partial)
- [X] T077 Usar `Cargando` al preparar el código en `apps/web/src/componentes/movil-pc.tsx` per FR-015 (partial)
- [X] T078 Pasar a 8 px las esquinas de los botones de foto de `apps/web/src/paginas/movil.tsx` per contracts/ui.md §2 (partial)
- [X] T079 En ventanas de menos de 576 px de alto, desplazar el diálogo entero en `apps/web/src/componentes/ui.tsx`: el código QR de «Usar el móvil» no cabía entero per SC-007 (contradicts)

## Phase 9: Convergence

- [X] T080 Agrupar las bandas de psicótropo y de sustitución en un único contenedor fijo en `apps/web/src/paginas/dispensacion.tsx` y `apps/web/src/componentes/bandas.tsx`, manteniendo fija la de `apps/web/src/paginas/sustitucion.tsx`: hoy se fijan a la misma altura y la de sustitución tapa a la de psicótropo al desplazar; probarlo en Playwright con las dos a la vez per FR-023 (partial)
- [X] T081 Compactar las bandas en pantallas estrechas en `apps/web/src/componentes/bandas.tsx`, sin que dejen de estar fijas (SPEC §4.4.3) ni recortar los nombres, y ajustar `--altura-banda` en `apps/web/src/estilos.css` a su altura real, con una y con dos bandas: con nombres largos miden 180 px en escritorio y 376 px a 375 px de ancho, y se reservan 160 px; ampliar la prueba, ahora en `apps/web/e2e/bandas.spec.ts`, con nombres largos y 375 px de ancho per FR-019 (partial)
- [X] T082 Usar `descripcion` de `Pagina` para la frase de apoyo de `ayuda.tsx`, `vademecum.tsx`, `asistente-historico.tsx`, `revision.tsx` y `registro.tsx` en `apps/web/src/paginas/`, en lugar del párrafo escrito a mano: hoy ninguna pantalla la usa per FR-009 y contracts/ui.md §3 (partial)
- [X] T083 Colocar el nombre de la opción ya enfocada al plegar el menú con el ratón, llamando a `recolocar()` al activar `useEtiquetas` en `apps/web/src/componentes/sidebar.tsx`: hoy sale 18 px más arriba que su icono; añadir el caso a `apps/web/e2e/menu-plegable.spec.ts` per FR-003 (partial)
- [X] T084 Pasar `text-texto-muted` a `text-texto-atenuado` en `apps/web/src/paginas/trazabilidad.tsx` sin cambiar el impreso, y retirar `--color-texto-muted` y `--color-marca-hover` de `apps/web/src/estilos.css` y sus comprobaciones de `apps/web/src/estilos.test.ts` per FR-010 (partial)
- [X] T085 Compartir las clases de `Boton` desde `apps/web/src/componentes/ui.tsx` con los enlaces y selectores de fichero que las copian a mano en `dispensacion.tsx`, `nueva-receta.tsx`, `recepciones.tsx` e `inicio.tsx` de `apps/web/src/paginas/`: ya les falta el borde del botón secundario per FR-010 (partial)
- [X] T086 Dar al aviso «Leyendo lo enviado desde el móvil…» de `apps/web/src/componentes/movil-pc.tsx` el icono de carga común y `role="status"`, sin cambiar su texto ni su formato de franja per FR-015 (partial)
- [X] T087 Dejar hueco al final de la página en `apps/web/src/componentes/asistente.tsx` para que «Preguntar» no tape el último botón (inicio y dispensación); comprobarlo en `apps/web/e2e/estilo-pantallas.spec.ts` per FR-019 (partial)
- [X] T088 Usar `claseBoton` en «Leer el albarán o la factura» de la recepción abierta (`apps/web/src/paginas/recepciones.tsx`), que medía 36 px, y medir también los selectores de fichero en `auditarPantalla` de `apps/web/e2e/helpers.ts` per SC-006 (partial)
- [X] T089 Quitar el fondo blanco de `apps/web/public/logo-horizontal.png` y aclarar el logotipo en el tema oscuro en el menú, el acceso y el móvil per US2/AC2 (partial)
