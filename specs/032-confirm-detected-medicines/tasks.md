# Tasks: Confirmar o quitar los medicamentos detectados en una receta

**Input**: Design documents from `specs/032-confirm-detected-medicines/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/api.md, quickstart.md

**Tests**: incluidos; los exige la constitución (II). Se escriben antes que el código de su fase y deben fallar primero.

- Dominio: `pnpm --filter @mmx/domain test`.
- API: `pnpm --filter @mmx/api exec vitest run test/medicamentos-detectados.test.ts`. Reutiliza las ayudas de
  `apps/api/test/entorno.ts` (`crearReceta`, `confirmar`, `recetaCorrecta`, `api`). Para simular dos operaciones a la vez,
  usa el truco de `apps/api/test/dispensacion-anulacion.test.ts`: colar una dentro de `db.transaction`.
- Navegador: `pnpm --filter @mmx/web exec playwright test e2e/medicamentos-detectados.spec.ts`.

**Organization**: por historia de usuario. Las tres son P1; se ordenan por dependencia.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (otro fichero, sin dependencias pendientes)
- **[Story]**: historia a la que pertenece (US1…US3)

---

## Phase 1: Setup

- [X] T001 Comprobar si specs/024 ya está en `main` (`git log origin/main -- apps/api/src/servicios/pedidos.ts`). Si lo está, integrar `main` y reutilizar `cancelarPedidos` y `LineaEvaluada.estado` en T008, T014 y T022 en lugar de crearlos; anotar el resultado en specs/032-confirm-detected-medicines/research.md (R9)
- [X] T002 [P] Crear la receta de ejemplo inventada con dos líneas y el mismo formato que `demo-compania-papel` (la primera, igual que en ella; la segunda, un medicamento distinto que exista en `fixtures/nomenclator/PrescripcionVET.sample.xml`) en fixtures/recetas/demo-dos-medicamentos.expected.json, y añadirla a `DEMOS` en apps/web/src/paginas/nueva-receta.tsx

---

## Phase 2: Foundational (bloquea todas las historias)

**Purpose**: estados nuevos, regla de cierre y mismo orden de bloqueo en todas las operaciones.

### Pruebas

- [X] T003 [P] Tabla `it.each` de `estadoRecetaSegunLineas` con cada fila de «Estado de la receta» de data-model.md, más: una `DISPENSADA` y una `NO_EN_RECETA`; una `DISPENSADA` y una `NO_QUERIDA`; una sola `NO_QUERIDA` con y sin entrega; todas `NO_QUERIDA` sin entrega; `DISPENSADA` y `PENDIENTE`; en packages/domain/test/varios.test.ts
- [X] T004 [P] Pruebas de `lineasRecetadas` y `lineasSinRespuesta` (una detectada → vacío; dos con una sin responder; una omitida; todas respondidas; `enReceta` ausente se lee como `null`) en packages/shared/test/receta-lineas.test.ts

### Implementación

- [X] T005 [P] Añadir `NO_EN_RECETA` y `NO_QUERIDA` a `EstadoLinea` en packages/shared/src/enums.ts
- [X] T006 [P] Añadir `enReceta: z.boolean().nullable().default(null)` a `RecetaLineaConfirmada` y exportar `lineasRecetadas` y `lineasSinRespuesta` según data-model.md en packages/shared/src/schemas/receta.ts
- [X] T007 [P] Añadir los cuatro códigos de contracts/api.md en packages/shared/src/errors.ts, sus mensajes en packages/shared/src/i18n/errores.es.json y 409 para `MEDICAMENTO_YA_ENTREGADO` y `MEDICAMENTO_NO_DISPENSABLE` en apps/api/src/plugins/errores.ts (los otros dos usan el 422 por defecto)
- [X] T008 Exportar `estadoRecetaSegunLineas(estados, hayEntrega)` en packages/domain/src/parcial.ts (depende de T005) y usarla en el método privado del mismo nombre de apps/api/src/servicios/dispensaciones.ts, que consulta además si hay alguna dispensación vigente de la receta. Moverlo a función exportada con `(tx, recetaId)` en apps/api/src/servicios/recetas.ts, para que la usen los dos servicios
- [X] T009 En `dispensarConReceta` y `anular`, bloquear la fila de `receta` (`for('update')`) antes que la de la línea, y dentro del bloqueo de dispensar rechazar con `MEDICAMENTO_NO_DISPENSABLE` si la línea está en `NO_EN_RECETA` o `NO_QUERIDA`; en apps/api/src/servicios/dispensaciones.ts (depende de T007 y T008)

**Checkpoint**: T003 y T004 pasan, y las pruebas existentes de la API siguen en verde: nada cambia para el usuario.

---

## Phase 3: User Story 1 - Quitar un medicamento detectado por error (P1) 🎯 MVP

**Goal**: responder por cada medicamento detectado y dejar fuera los que no están en la receta.

**Independent Test**: con `demo-dos-medicamentos`, quitar el segundo, dispensar el primero y comprobar que la receta queda
`DISPENSADA`.

### Pruebas

- [X] T010 [P] [US1] Pruebas de API en apps/api/test/medicamentos-detectados.test.ts: confirmar sin responder, y omitiendo una línea, → `MEDICAMENTOS_SIN_CONFIRMAR` con los órdenes, también con `registroDiferido`; un borrador sin responder → 200, y dispensar después → bloqueado; todas a `false` → `RECETA_SIN_MEDICAMENTOS`; quitar la 2 → `evaluar`, `comprobar` y `validez` no la mencionan, su fila queda en `NO_EN_RECETA` y dispensar la 1 cierra la receta; dispensarla, o iniciar o forzar su sustitución → rechazado; recuperarla conserva sus datos y la deja `PENDIENTE`; los `dudosos` y las correcciones de las demás no cambian de línea; `correcciones` guarda persona y hora de la respuesta
- [X] T011 [US1] Pruebas de API, en el mismo fichero y en un `describe` aparte, de recetas ya empezadas: quitar una línea con entrega vigente → `MEDICAMENTO_YA_ENTREGADO` sin guardar nada, también si la entrega se cuela durante la confirmación; receta anterior confirmada con `enReceta` a `null` (escrita directamente en la base de datos) se sigue dispensando; receta en `DISPENSADA_PARCIAL` con una línea sobrante pendiente → al quitarla y confirmar pasa a `DISPENSADA` y su pedido a `cancelado`; la misma respuesta en un borrador no cambia línea, pedido ni receta, y se puede revertir, pero en una línea con entrega vigente se rechaza igual; alta manual confirmada con una línea menos → la omitida queda en `NO_EN_RECETA` y no impide cerrar, y si tiene entrega vigente → `MEDICAMENTO_YA_ENTREGADO`; recuperar una línea quitada con otra ya entregada la deja en `PENDIENTE_ENTREGA`; en apps/api/test/medicamentos-detectados.test.ts
- [X] T012 [P] [US1] Recorrido en navegador: se lee «Se han detectado 2 medicamentos», ninguna opción marcada, la imagen de la receta sigue visible mientras se responde, al pulsar «Ver qué dispensar» se indica cuál falta y recibe el foco, se quita el 2 y el resultado solo muestra el 1; recargar la revisión conserva las respuestas; en apps/web/e2e/medicamentos-detectados.spec.ts

### Implementación

- [X] T013 [US1] En `confirmar`, con `comprobadoConOriginal` y origen distinto de `manual`, comparar con las líneas de la extracción guardada usando `lineasSinRespuesta` y rechazar con `MEDICAMENTOS_SIN_CONFIRMAR` o `RECETA_SIN_MEDICAMENTOS`, antes de abrir la transacción; en apps/api/src/servicios/recetas.ts
- [X] T014 [US1] En `sincronizarLineas` (que pasa a recibir el contexto de la petición), dentro de la transacción y con la línea bloqueada: `enReceta === false` → rechazar con `MEDICAMENTO_YA_ENTREGADO` si tiene entregas vigentes, también en borrador. El resto, solo con `comprobadoConOriginal`: `enReceta === false`, o línea guardada que no llega → `NO_EN_RECETA` (la omitida, con el mismo rechazo si tiene entregas vigentes) y cancelar sus pedidos `pendiente` o `recibido`; una línea en `NO_EN_RECETA` que vuelve a estar en la receta → `PENDIENTE_ENTREGA` si la receta tiene entregas vigentes y, si no, `PENDIENTE`. Un borrador no cambia estados, pedidos ni receta. No borrar filas. Después, al confirmar, si la receta estaba en `DISPENSADA_PARCIAL`, recalcular su estado con la función de T008; en apps/api/src/servicios/recetas.ts
- [X] T015 [US1] Usar `lineasRecetadas` en `validez` y en `evaluacionDocumental` (que devuelve la confirmación ya filtrada, y con ella `evaluar` y `comprobar`); en apps/api/src/servicios/recetas.ts
- [X] T016 [US1] Rechazar con `MEDICAMENTO_NO_DISPENSABLE` las líneas en `NO_EN_RECETA` o `NO_QUERIDA`: en `sustituirManual` de apps/api/src/servicios/recetas.ts, en `crear` de apps/api/src/servicios/sustituciones.ts y al principio de `dispensarConReceta`, antes de evaluar, en apps/api/src/servicios/dispensaciones.ts. En este último, ignorar esas líneas en `pendientes.lineas`, tanto al crear pedidos como en el resguardo
- [X] T017 [US1] En la revisión, si `extraido.lineas` tiene más de una y no es alta manual: aviso con el número de medicamentos detectados y, en cada `LineaForm`, un grupo de opciones (`fieldset` con `legend`) «Está en la receta» / «No está en la receta» sin valor inicial. La línea quitada se muestra plegada con su nombre y las opciones a la vista; no se puede quitar si su estado guardado es `DISPENSADA`. Al pulsar «Ver qué dispensar» con respuestas pendientes, indicar cuáles y llevar el foco a la primera, sin llamar a la API. Añadir `enReceta` a la clave de la consulta de validez; en apps/web/src/paginas/revision.tsx
- [X] T018 [US1] En `DatosRegistro`, no pintar las líneas con `enReceta === false`, conservando el índice original de las demás; en apps/web/src/paginas/revision.tsx (también la usa la pantalla de completar el registro)

**Checkpoint**: la historia 1 funciona entera y cierra también las recetas que hoy están atascadas por un sobrante.

---

## Phase 4: User Story 2 - Confirmar que todos están recetados (P1)

**Goal**: comprobar que el caso normal sigue igual, con una respuesta rápida por medicamento.

**Independent Test**: confirmar los dos medicamentos, y ver que se evalúan y dispensan por separado.

El código es el de la historia 1; esta fase asegura el recorrido normal.

- [X] T019 [US2] Pruebas de API: los dos a `true` → dos líneas en `evaluar`, entregar una deja `DISPENSADA_PARCIAL` y entregar la otra, `DISPENSADA`; con `demo-compania-papel` y con alta manual se confirma sin `enReceta`; en apps/api/test/medicamentos-detectados.test.ts
- [X] T020 [US2] Recorrido en navegador: confirmar los dos con el teclado y ver ambos en el resultado; con una receta de un solo medicamento no aparecen ni el aviso ni la pregunta; en apps/web/e2e/medicamentos-detectados.spec.ts

**Checkpoint**: las historias 1 y 2 cubren todo lo que se decide en la revisión.

---

## Phase 5: User Story 3 - El propietario solo quiere uno de los recetados (P1)

**Goal**: marcar un medicamento recetado como no querido, sin perder que se recetó, y cerrar la receta.

**Independent Test**: marcar el segundo, entregar el primero y comprobar que la receta queda `DISPENSADA` con los dos.

### Pruebas

- [X] T021 [US3] Pruebas de API en apps/api/test/medicamentos-detectados.test.ts: marcar y entregar la otra → `DISPENSADA`; entregar una, dejar pendiente la otra y marcarla → `DISPENSADA` y pedido `cancelado`; entregar parte de los envases y renunciar al resto → `DISPENSADA`; un problema propio de la no querida no impide la otra ni sale en `comprobar` ni en `resumen`; una no querida antimicrobiana mantiene la validez de 5 días; `evaluar` devuelve `estado` y `noQuerida` con persona y hora; deshacer antes y después de una entrega; anular la entrega de la otra reabre y conserva la marca; anular una entrega de la propia línea retira la marca; todas marcadas sin entrega → la receta no queda dispensada; cada rechazo de la tabla del contrato; repetir la petición no añade eventos; el evento no lleva datos personales; marcar mientras se entrega la otra termina en `DISPENSADA`; la sustitución de una línea marcada no cuenta como pendiente de aprobación

### Implementación

- [X] T022 [US3] Método `marcarNoQuerida(id, orden, noQuerida, c)` según contracts/api.md y data-model.md: permiso de alta manual si procede; transacción que bloquea la receta y luego la línea; estado nuevo, cancelación de pedidos, recálculo del estado de la receta si ya estaba en `DISPENSADA_PARCIAL`, y evento de auditoría; en apps/api/src/servicios/recetas.ts
- [X] T023 [US3] En `evaluar`, añadir a cada línea `estado` y `noQuerida` (último evento `linea_no_querida` de la línea, solo si está en `NO_QUERIDA`) y excluir las no queridas de `resumen`, salvo que lo sean todas. En `comprobar`, omitir sus incidencias propias, no las de la receta; en apps/api/src/servicios/recetas.ts
- [X] T024 [US3] Ruta `PUT /api/recetas/:id/lineas/:orden/no-querida` con cuerpo `{ noQuerida: boolean }` en apps/api/src/rutas/recetas.ts
- [X] T025 [P] [US3] Dejar de contar y listar como pendientes de aprobación las sustituciones en `PENDIENTE_AUTORIZACION_PREVIA` de líneas en `NO_QUERIDA` o `NO_EN_RECETA`; en apps/api/src/servicios/pendientes.ts y, si la lista sale de otra consulta, en ella
- [X] T026 [US3] Añadir `estado` y `noQuerida` a `LineaEvaluada` en apps/web/src/lib/tipos.ts y, en apps/web/src/paginas/resultado.tsx: botón «El propietario no lo quiere» si hay más de un medicamento o la línea está en `PENDIENTE_ENTREGA`, nunca en una ya entregada; `Dialogo` de confirmación que, en recetas en papel, avisa de que la receta queda retenida al entregar el resto y no servirá para recogerlo más adelante y, si es el último medicamento abierto de una receta entregada en parte, de que la receta se cerrará y no se podrá deshacer; tarjeta «No entregado: el propietario no lo quiere», con persona y fecha, sin acciones de dispensar, pedir, sustituir ni forzar, y con «Deshacer» mientras la receta no esté cerrada (la API lo rechaza si lo está); excluir las no queridas de `pendientes`
- [X] T027 [US3] Recorrido en navegador: marcar el segundo leyendo el aviso, deshacer, volver a marcar, entregar el primero y ver la tarjeta «No entregado»; en otra receta entregada en parte, marcar el pendiente muestra el aviso de cierre sin vuelta atrás; en apps/web/e2e/medicamentos-detectados.spec.ts (depende de T026)

**Checkpoint**: las tres historias funcionan por separado y juntas.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T028 [P] Explicar en la ayuda la pregunta de la revisión y «El propietario no lo quiere», y cuándo usar cada una, en packages/shared/src/ayuda/secciones.ts
- [X] T029 [P] Añadir «Medicamento detectado», «No está en la receta» y «No querido por el propietario» en docs/glosario.md, y actualizar §4.1.1 (revisión), §4.3 (cierre de la receta) y §6 (estados de `receta_linea`) en SPEC.md
- [X] T030 [P] Regenerar apps/api/openapi.json con `pnpm --filter @mmx/api openapi`
- [X] T031 Si specs/024 está integrada, aplicar el reparto de R9 en la lista de recetas a la espera: con la receta en `DISPENSADA_PARCIAL`, la acción es «El propietario no lo quiere» (ruta de T024); en apps/web/src/componentes/recetas-en-espera.tsx. Si no lo está, anotarlo como trabajo de specs/024 en specs/032-confirm-detected-medicines/research.md
- [X] T032 Recorrer los escenarios de specs/032-confirm-detected-medicines/quickstart.md, medir en el navegador que responder por dos medicamentos lleva menos de 15 segundos (SC-003), y ejecutar `pnpm lint && pnpm typecheck && pnpm test`

---

## Dependencies & Execution Order

- **Setup (T001–T002)**: sin dependencias. T002 hace falta para todas las pruebas de API y navegador.
- **Foundational (T003–T009)**: bloquea las tres historias. T005 → T008 → T009.
- **US1 (T010–T018)**: depende de Foundational. T013 → T014 → T015 en el mismo fichero; T017 → T018.
- **US2 (T019–T020)**: depende de US1, porque usa su pregunta y su validación. No añade código.
- **US3 (T021–T027)**: depende de Foundational, T002 y T016. Se puede desarrollar sin la pantalla de US1. T022 → T024; T023 → T026 → T027.
- **Polish (T028–T032)**: al final. T030 después de T006 y T024.

T010, T011, T019 y T021 comparten fichero de pruebas, igual que T012, T020 y T027: van una tras otra. Solo la primera de
cada fichero lleva [P].

## Parallel Example

```text
Foundational:  T003, T004, T005, T006 y T007 a la vez
US1:           T010 y T012 a la vez; después, T017 (web) a la vez que T013–T016 (API)
US3:           T025 a la vez que T022–T024
Polish:        T028, T029 y T030 a la vez
```

## Implementation Strategy

1. **MVP**: Setup, Foundational y US1. Resuelve el caso sin salida de hoy: un medicamento inexistente que impide cerrar.
2. **US2**: solo pruebas; se entrega en el mismo PR que US1.
3. **US3**: completa la petición. Conviene entregarla junto a la anterior: si solo existe «No está en la receta», alguien
   podría usarla para un medicamento que el propietario no quiere y el registro quedaría falso.

## Phase 7: Convergence

- [X] T033 Impedir en la revisión que se quite un medicamento con cualquier entrega vigente, también en parte: `GET /api/recetas/:id` indica en cada línea si tiene entregas (`entregada`) y la opción «No está en la receta» se desactiva con ese dato; hoy el borrador se rechaza sin avisar y se pierde lo que se escriba después; en apps/api/src/servicios/recetas.ts y apps/web/src/paginas/revision.tsx per FR-009 (partial)
- [X] T034 Mostrar quién quitó un medicamento y cuándo, con la última corrección guardada de su `enReceta`, en la tarjeta plegada de apps/web/src/paginas/revision.tsx per SC-004 (partial)

## Phase 8: Convergence

- [X] T035 Calcular `correcciones` con la receta ya bloqueada, para que dos personas que guardan a la vez no pierdan ni atribuyan mal una respuesta, con una prueba en apps/api/test/medicamentos-detectados.test.ts; en `confirmar`, apps/api/src/servicios/recetas.ts per FR-016 (partial)
- [X] T036 Usar `estadoRecetaSegunLineas` del dominio para el aviso de que la receta se cerrará, en apps/web/src/paginas/resultado.tsx per plan: cierre de la receta en una función pura (partial)
- [X] T037 Decidir en una sola función el estado al que vuelve un medicamento recuperado o con la marca deshecha, en apps/api/src/servicios/recetas.ts per Constitution I (partial)

## Phase 9: Convergence

- [X] T038 Avisar enseguida, con el motivo, cuando falle el guardado de un borrador, quitar el aviso al volver a guardar y conservar lo escrito para reintentarlo, con una prueba en apps/web/e2e/medicamentos-detectados.spec.ts; en apps/web/src/paginas/revision.tsx per FR-021 (missing)
- [X] T039 Guardar el nombre de quien responde o marca y mostrarlo en «Quitado por» y «Marcado por», o su código si no se conoce, con una prueba en apps/api/test/medicamentos-detectados.test.ts; en apps/api/src/servicios/recetas.ts, apps/web/src/paginas/revision.tsx, apps/web/src/paginas/resultado.tsx y contracts/api.md per FR-020 (missing)
- [X] T040 Quitar de plan.md y research.md (R6 y R7) lo que figura como pendiente del farmacéutico y ya está decidido per spec: Clarifications (contradicts)
