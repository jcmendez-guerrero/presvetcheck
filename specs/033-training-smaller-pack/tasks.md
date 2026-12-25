# Tasks: Entregar o registrar un envase más pequeño del mismo medicamento

**Input**: Design documents from `specs/033-training-smaller-pack/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/presentaciones-elegibles.md, quickstart.md

**Tests**: incluidos; los exige la constitución (II). Se escriben antes que el código de su fase y deben fallar primero, salvo
las marcadas como **regresión**.

- API: `apps/api/test/dispensacion-formato.test.ts` usa datos reales de la muestra del Nomenclátor: CLAVUBAY `1868 ESP`, con
  envases de 10 (`570016`), 20 (`570017`), 25 (`570018`) y 100 comprimidos (`570019`). Recetar 1 de 100 y entregar de 10
  repite el caso de Banacep (1 de 140 y de 14). El reloj de pruebas marca 2026-10-14.
- Web: las pruebas pintan HTML estático, así que las reglas van en funciones puras y las pulsaciones se prueban con Playwright.

**Organization**: por historia. US1, US2 y US4 son P1; US3 y US5 son P2. US2 va en la fase 2 porque todas dependen de su máximo.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [x] T001 Generar la muestra con `pnpm nomenclator:fetch --si-falta`, ejecutar `pnpm lint && pnpm typecheck && pnpm test` y anotar que pasan antes de tocar nada; comprobar que la muestra trae `570017`, `570018` y `570019` en fixtures/nomenclator/PrescripcionVET.sample.xml

---

## Phase 2: Foundational (bloquea todas las historias)

**Purpose**: calcular el máximo por cantidad y ofrecer la lista de presentaciones.

### Pruebas

- [x] T002 [P] Tabla `it.each` de `envasesRestantes` (research R4): sin entregas (1 de 140 → 10 de 14; prescrito → 1); 2 de 140 con 1 de 140 entregado → 10 de 14; 1 de 140 con 3 de 14 → 7 de 14 y 0 de 140; 1 de 140 con 10 de 14 → 0; 1 de 28 y 1 de 14 sobre 140 → 7 de 14; menor concentración; fracción de 20 unidades de 100 → 0 de 100 y 8 de 10; sin cantidad normalizable: el prescrito cuenta envases y otro queda en 0; entregado sin datos de CIMAVet; nunca negativo; receta de 40 unidades sobre un envase de 100 → 4 de 10 y 1 del prescrito; en packages/domain/test/unidades-formato.test.ts
- [x] T003 [P] Pruebas de `evidencias.presentaciones` (data-model): `DISPENSAR` con el prescrito en existencias incluye el pequeño; orden y `porDefecto` (también cuando el prescrito ya no cabe); presentación mayor con `CANTIDAD_SUPERIOR`; `CANTIDAD_NO_NORMALIZABLE`; sin existencias → `disponible: 0`; `entregaPasada` → `disponible` y `lotes` en `null`; otro laboratorio ausente; alternativa de hoy con otro nombre comercial presente; `allowPackSizeChange: false` → solo la prescrita; ausente en `PEDIR`, `SUSTITUIR` y `NO_CONFORME`; alternativa con 0 restantes no propuesta (sigue con la siguiente o con el paso 4); en packages/domain/test/decision.test.ts

### Implementación

- [x] T004 Añadir `Entregado` y `envasesRestantes(prescrito, entregado, candidato, ctx, rules)` con `Decimal` según research R4, y exportarlos desde packages/domain/src/index.ts si hace falta; en packages/domain/src/formato.ts
- [x] T005 Ampliar `EntradaDecision` con `entregado?` y `entregaPasada?`; añadir `PresentacionElegible` y rellenar `evidencias.presentaciones` en `DISPENSAR` y `DISPENSAR_CON_AVISO`; limitar `alternativaFormato.envases` por los restantes y descartar en el paso 3 las que tengan 0; `tipo` correcto también en las que incumplen la regla; sin cambiar el orden de decisión; en packages/domain/src/decision.ts (depende de T004)
- [x] T006 [P] Crear `entregadoPorLinea(db, cimavet, recetaLineaIds)`: suma `unidades` y `unidades_forma` de las filas que cumplen `dispensacionVigente`, agrupadas por línea y `cn`, con su medicamento y presentación (`null` si faltan); en apps/api/src/servicios/entregado.ts
- [x] T007 En `evaluar`, pasar a `decidirLinea` lo entregado de cada línea y `entregaPasada: pasada`, las unidades que indica la receta y, en alta manual, `allowPackSizeChange: true`; en apps/api/src/servicios/recetas.ts (depende de T005 y T006)

**Checkpoint**: T002 y T003 pasan; las pruebas anteriores siguen pasando.

---

## Phase 3: User Story 2 - No superar nunca lo prescrito (P1)

**Goal**: el máximo suma todos los tamaños y se comprueba en el servidor.

**Independent Test**: entregas de distintos tamaños sobre una receta, comprobando el máximo en cada paso.

- [x] T008 [US2] Pruebas en vivo con 1 de 100 (`570019`) y 20 envases en existencias de cada tamaño (el valor por defecto de `MapStockPort` es 5): 11 de 10 → `DISPENSACION_BLOQUEADA` con `UNIDADES_SUPERAN_PRESCRITAS`, también forzando; 10 de 10 → línea `DISPENSADA`; 3 de 10 → `PENDIENTE_ENTREGA` y después 1 de 100 bloqueado; 2 de 100 con 1 entregado → admite 10 de 10 y rechaza 11; 1 de 20 y luego 8 de 10 → completa; anular una entrega devuelve su cantidad; `cn` mayor que lo recetado → `VALIDACION` con `motivos`; `cn` ajeno → `VALIDACION`; sustitución tras una entrega de otro tamaño limitada por lo pendiente; en apps/api/test/dispensacion-formato.test.ts
- [x] T009 [P] [US2] **Regresión**: una entrega fraccionada parcial deja la línea en `PENDIENTE_ENTREGA`; un psicótropo con 1 envase entregado no admite otro de otro tamaño; en apps/api/test/flujos.test.ts
- [x] T010 [US2] En `dispensarConReceta`, aceptar `s.cn` si se puede elegir en `evidencias.presentaciones` y rechazar el resto según el contrato; calcular `max = ya + restantes`; en sustituciones, aplicar research R9; en apps/api/src/servicios/dispensaciones.ts (depende de T007)
- [x] T011 [US2] Cerrar la línea según research R5: con envases, si los de ahora alcanzan los restantes; con fracción, la condición actual; en apps/api/src/servicios/dispensaciones.ts

**Checkpoint**: ninguna combinación de tamaños supera lo recetado.

---

## Phase 4: User Story 1 - Registrar en formación el envase pequeño (P1) 🎯 MVP

**Goal**: elegir y registrar en modo formación la presentación que se entregó.

**Independent Test**: receta de 1 envase grande y venta de 3 pequeños en la fecha original; registrar y conciliar.

- [x] T012 [P] [US1] Pruebas en formación con 1 de 100: la evaluación ofrece `570016` con `restantes: 10` sin leer existencias (`MapStockPort` vacío); registrar 3 guarda `cn`, `cnPrescrito`, `nombrePrescrito`, `cambioFormato`, avisos y `apartarReceta`; sin `confirmaCambioFormato` → `VALIDACION`; la evidencia de ventas consulta `570016`; se concilia con el ticket de ese día; el prescrito se registra como hoy; el outbox no recibe ningún movimiento (FR-014); en apps/api/test/dispensacion-formato.test.ts
- [x] T013 [P] [US1] Pruebas de las funciones de T015: opción inicial, texto del máximo, opción desactivada con motivo, límite con existencias, comparador; en apps/web/src/lib/presentaciones.test.ts
- [x] T014 [US1] Para una presentación distinta de la prescrita: fijar `cambioFormato` o `cambioConcentracion`, nota y `nombrePrescrito`; exigir las confirmaciones actuales; añadir sus avisos a los guardados; impedir fracciones; añadir `cnPrescrito` a la auditoría; en apps/api/src/servicios/dispensaciones.ts (depende de T010)
- [x] T015 [P] [US1] Añadir `PresentacionElegible` a `Evidencias` en apps/web/src/lib/tipos.ts y crear las reglas puras de la pantalla, con los textos de los motivos en español claro, en apps/web/src/lib/presentaciones.ts
- [x] T016 [US1] Crear el selector accesible (`fieldset`, `legend`, `radio`; nombre, contenido, código nacional, «hasta N envases» y motivo si está desactivada), oculto si solo hay una opción, en apps/web/src/componentes/elegir-presentacion.tsx (depende de T015)
- [x] T017 [US1] Integrar el selector: `objetivo`, confirmaciones, nota, ventas del día y `pedidos` salen de la elegida; sin fracciones si no es la prescrita; al cambiar, avisar y vaciar envases y confirmaciones; si la elegida desaparece al reevaluar, volver a la opción por defecto; comparador según research R10; en apps/web/src/paginas/dispensacion.tsx (depende de T016)
- [x] T018 [US1] Prueba de navegador en formación, interceptando evaluación, ventas y registro: elegir el pequeño, ver el máximo, consultar sus ventas, registrar 3 y comprobar el `cn` enviado; aviso al cambiar con envases añadidos; en apps/web/e2e/elegir-presentacion.spec.ts (depende de T017)

**Checkpoint**: el caso comunicado se completa en modo formación.

---

## Phase 5: User Story 4 - Elegir en vivo un envase más pequeño (P1)

**Goal**: elegir otro tamaño aunque quede el prescrito.

**Independent Test**: con existencias de ambos, entregar 3 pequeños y comprobar lote, registro y revisión.

- [x] T019 [P] [US4] Pruebas en vivo con existencias de `570019` y `570016`: entregar 3 de 10; lote FEFO de `570016` y motivo si es otro; más que `disponible` → `VALIDACION` con `disponible`; sin existencias no se puede elegir; sin el prescrito, elegir una alternativa distinta de la propuesta; **regresión**: entregar el prescrito da la misma respuesta que hoy; el outbox no recibe ningún movimiento (FR-014); en apps/api/test/dispensacion-formato.test.ts
- [x] T020 [US4] En vivo, tomar `loteRecomendado` de los lotes de la elegida y rechazar más envases que `disponible` si no es la prescrita; en apps/api/src/servicios/dispensaciones.ts (depende de T014)
- [x] T021 [US4] Mostrar en vivo existencias y lote recomendado de la elegida, y «La receta admite 10; hay 5»; en apps/web/src/componentes/elegir-presentacion.tsx y apps/web/src/paginas/dispensacion.tsx (depende de T017)
- [x] T022 [US4] Prueba de navegador en vivo: el lote cambia con la presentación y se exige confirmar el cambio; en apps/web/e2e/elegir-presentacion.spec.ts (depende de T021)

---

## Phase 6: User Story 3 - Alta manual (P2)

**Goal**: registrar a mano lo prescrito y lo entregado tal como fue.

**Independent Test**: alta de 1 envase grande con 3 pequeños entregados; constan ambos datos.

- [x] T023 [P] [US3] Pruebas con `ACTIVA` y `datosManuales`: 3 de 10 sobre 1 de 100 sin confirmaciones, con el aviso `CAMBIO_FORMATO` y la receta con `570019`; 11 de 10, y 1 de 100 sobre 1 de 10, registrados con el aviso `UNIDADES_SUPERAN_PRESCRITAS`; admite otro tamaño con `ALLOW_PACK_SIZE_CHANGE=false`; un `cn` de otro medicamento sigue dando `VALIDACION`; en apps/api/test/dispensacion-alta-manual.test.ts
- [x] T024 [US3] En alta manual, no exigir confirmaciones y admitir cualquier presentación de la lista, aunque tenga `motivos` o `restantes: 0`, con los avisos de research R8; en apps/api/src/servicios/dispensaciones.ts (depende de T014)
- [x] T025 [US3] En alta manual, ocultar las confirmaciones y no desactivar opciones: mostrar el motivo como aviso; en apps/web/src/lib/presentaciones.ts y apps/web/src/paginas/dispensacion.tsx (depende de T017)

---

## Phase 7: User Story 5 - Cerrar el medicamento si el cliente no quiere el resto (P2)

**Goal**: no dejar pendiente lo que nadie espera.

**Independent Test**: entregar 3 de 10 posibles con y sin la casilla, y comparar el estado.

- [x] T026 [US5] Pruebas de `cerrarResto` con 3 de 10 sobre 1 de 100: línea y receta `DISPENSADA`, auditoría con `cerrarResto` y `restantes: 7`, y otra entrega rechazada; sin el campo → `PENDIENTE_ENTREGA`; anular la entrega reabre la línea; otra línea de la receta no cambia; con `fraccion` → `VALIDACION`; sin efecto si la entrega cubre todo; en formación y en alta manual; en apps/api/test/dispensacion-formato.test.ts
- [x] T027 [US5] Añadir `cerrarResto` a `DispensacionConRecetaDto` en apps/api/src/schemas.ts, cerrar la línea y anotarlo en la auditoría en apps/api/src/servicios/dispensaciones.ts, rechazar entregas posteriores de una línea cerrada así, y regenerar apps/api/openapi.json con `pnpm --filter @mmx/api openapi` (depende de T011 y T026)
- [x] T028 [US5] Mostrar la casilla «El cliente no quiere el resto» solo si los envases añadidos son menos que los restantes y no es una fracción, desmarcarla al cambiar de presentación y enviarla; con su prueba de navegador; en apps/web/src/paginas/dispensacion.tsx y apps/web/e2e/elegir-presentacion.spec.ts (depende de T017 y T027)

**Checkpoint**: una entrega menor que lo recetado se puede cerrar y queda constancia.

---

## Phase 8: Polish

- [x] T029 [P] Recoger en SPEC.md §4.3 y §4.3.1 que se puede elegir otra presentación aunque quede la prescrita, que el máximo suma todos los tamaños, cómo se aplica a las entregas pasadas y que el personal puede cerrar lo que el cliente no quiere
- [x] T030 [P] Actualizar «Cambio de formato / concentración» en docs/glosario.md
- [x] T031 [P] Sustituir en specs/021-training-lot-suggestion/spec.md la frase que dice que el modo formación no ofrece cambios de formato por una referencia a specs/033
- [x] T032 Ejecutar `pnpm lint && pnpm typecheck && pnpm test`, las pruebas de navegador y los pasos de specs/033-training-smaller-pack/quickstart.md

---

## Phase 9: US6, otro laboratorio

- [x] T033 [US6] Pruebas y cálculo de `envasesRestantesSustituto`, y su uso al proponer sustitutos, en packages/domain/src/formato.ts, packages/domain/src/decision.ts y packages/domain/test/decision.test.ts
- [x] T034 [US6] Aplicar el máximo y las existencias al dispensar un sustituto, devolver `restantes` y registrar la sustitución también en formación, en apps/api/src/servicios/entregado.ts, dispensaciones.ts, sustituciones.ts y apps/api/test/dispensacion-formato.test.ts
- [x] T035 [US6] Mostrar el máximo del sustituto en apps/web/src/paginas/resultado.tsx y dispensacion.tsx, con su prueba en apps/web/e2e/lotes-vendidos.spec.ts
- [x] T036 [P] [US6] Recoger la regla en SPEC.md §4.4.2

---

## Dependencies

- Fase 1 → fase 2 → US2 → US1 → US4, US3 y US5 → cierre.
- US4, US3 y US5 parten de US1 (selector y confirmaciones) y no dependen entre sí, aunque todas tocan `dispensaciones.ts` y
  `dispensacion.tsx`: hacerlas seguidas, no a la vez.
- T010, T011, T014, T020, T024 y T027 modifican el mismo fichero: en ese orden.

## Parallel Examples

- Fase 2: T002, T003 y T006.
- US1: T012, T013 y T015.
- Cierre: T029, T030 y T031.

## Implementation Strategy

1. **MVP**: fases 1 a 4. Resuelve el caso comunicado y corrige el máximo en todos los modos.
2. Añadir US4 junto con US5, para que una entrega menor en vivo no quede pendiente sin querer, y después US3.
3. Antes de integrar, revisar el estado de specs/031 y specs/032.

No publicar las fases 1 a 3 sin la 4: la API ya admitiría otros tamaños sin guardar el tipo de cambio ni pedir confirmación.
