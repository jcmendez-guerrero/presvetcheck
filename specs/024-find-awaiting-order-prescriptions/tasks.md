---
description: 'Lista de tareas de 024 — Encontrar y completar las recetas a la espera de pedido'
---

# Tasks: Encontrar y completar las recetas a la espera de pedido

**Input**: documentos de diseño de `specs/024-find-awaiting-order-prescriptions/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/api.md](contracts/api.md), [quickstart.md](quickstart.md)

**Tests**: incluidos, porque los exigen la constitución (II) y `AGENTS.md`. Cada prueba se escribe antes que su
implementación y se comprueba que falla. Sin servicios reales.

**Organization**: por historia de usuario. Las rutas son relativas a la raíz; R1–R9 remiten a [research.md](research.md).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: puede hacerse en paralelo (otros archivos, sin depender de tareas sin terminar)
- **[Story]**: US1–US3 de spec.md

---

## Phase 1: Setup

- [X] T001 Comprobar que `0027` sigue libre (no lo está: lo usa `claude/heuristic-taussig-b6e24a`; se usó `0028` y, al integrar `main`, `0029`) en `packages/db/migrations/` de `main` y de las ramas abiertas; si no, usar el siguiente número en T003 y en `specs/024-find-awaiting-order-prescriptions/plan.md`

---

## Phase 2: Foundational (bloquea todas las historias)

**Purpose**: guardar la espera en la línea y tener un único sitio que maneje los pedidos.

- [X] T002 [P] Escribir `packages/db/test/receta-linea-espera.test.ts`: sobre datos previos, el relleno de la migración pone `espera_desde = updated_at` solo en líneas `PENDIENTE` con `decision = 'PEDIR'` de recetas con `origen <> 'manual'`; aplicarlo dos veces no cambia nada (R2)
- [X] T003 Crear `packages/db/migrations/0029_receta_linea_espera.sql` (dos columnas `timestamptz` con `IF NOT EXISTS` y el relleno de R2, solo donde `espera_desde` es nula), añadir su entrada en `packages/db/migrations/meta/_journal.json` y declarar `esperaDesde` y `esperaDescartadaAt` en `recetaLinea` de `packages/db/src/schema/recetas.ts`
- [X] T004 Crear `apps/api/src/servicios/pedidos.ts` con tres funciones que reciben la transacción y bloquean la línea con `FOR UPDATE` (R5): `asegurarPedido` (devuelve `{ id, creado }`; reutiliza el abierto, guarda el contacto cifrado si faltaba, pone `esperaDesde` si era nula y limpia `esperaDescartadaAt`), `ajustarPedidosTrasEntrega` (completa → `entregado`; parcial → `pendiente` con lo que falta) y `cancelarPedidos`. Cada cambio de un pedido va a `audit_event` sin datos del tutor
- [X] T005 Extraer el cálculo de unidades vigentes de `yaDispensado` en `apps/api/src/servicios/dispensaciones.ts` a `apps/api/src/servicios/pedidos.ts`, junto con lo que falta por línea (R4), y usarlo desde ambos sin cambiar el comportamiento de la dispensación

**Checkpoint**: la aplicación funciona igual que antes, con las columnas ya disponibles.

---

## Phase 3: User Story 1 - Encontrar la receta y completarla (P1) 🎯 MVP

**Goal**: ver en Pendientes toda receta que espera medicamento, filtrarla, abrirla y terminarla.

**Independent Test**: dejar una receta esperando por cada vía (sin entregar y entregada en parte), encontrarla en
Pendientes y completar la entrega sin escanearla otra vez (recorridos 1, 2, 5, 7, 8 y 11 de quickstart.md).

### Tests

- [X] T006 [US1] Crear `apps/api/test/recetas-en-espera.test.ts` con `entorno()` y los casos de `enEspera`: «Pedir» sin pulsar nada; sigue tras reevaluar con existencias (R1); entregada en parte muestra solo lo que falta; 1 envase de 2; fraccionada con unidades de dosificación; dos líneas en espera dan una sola receta; sale al completar y vuelve al anular; receta sin número; alta manual excluida (R9); más de 200 recetas sin recortar; orden por antigüedad
- [X] T007 [US1] Añadir a `apps/api/test/recetas-en-espera.test.ts`: con un tutor y un contacto de prueba guardados, el texto de la respuesta de `GET /api/pendientes` no contiene ninguno de sus datos (FR-013); `POST /api/recetas/:id/evaluar` devuelve `estado` por línea; corregir el medicamento de una línea reinicia la espera y cancela su pedido, y quitar una línea con pedido se guarda sin error (R7)
- [X] T008 [P] [US1] Crear `apps/web/e2e/recetas-en-espera.spec.ts`: filtrar por número, nombre sin tildes y código nacional; textos distintos para lista vacía, sin coincidencias y error de carga; abrir la receta lleva a su resultado; una línea entregada muestra «Ya entregado» sin acciones

### Implementation

- [X] T009 [US1] En `persistirEvaluacion` de `apps/api/src/servicios/recetas.ts`, poner `esperaDesde` cuando la decisión es `PEDIR` y era nula, sin tocar `esperaDescartadaAt` ni las líneas `DISPENSADA`
- [X] T010 [US1] En `sincronizarLineas` de `apps/api/src/servicios/recetas.ts`, al cambiar `cnPrescrito` cancelar el pedido y limpiar las dos fechas; al borrar una línea, cancelar y desvincular antes sus pedidos (R7)
- [X] T011 [US1] En `evaluar` de `apps/api/src/servicios/recetas.ts`, añadir `estado` a `LineaEvaluada` ampliando la consulta de `idsLinea`, y reflejarlo en `apps/web/src/lib/tipos.ts` (R8)
- [X] T012 [US1] Añadir `recetasEnEspera()` a `apps/api/src/servicios/pendientes.ts` y devolverla como `enEspera` en `listado()`, según la condición de data-model.md y el formato de contracts/api.md. Una sola consulta, sin una por receta, y sin leer `propietario` ni `contacto_tutor_enc`
- [X] T013 [US1] En `apps/web/src/componentes/recetas-en-espera.tsx`, usado por `apps/web/src/paginas/pendientes.tsx`, añadir como primera tarjeta «Recetas a la espera de pedido (n)», filtro con etiqueta que usa `normalizeText`, medicamentos que faltan con su situación, «Abrir la receta» y los tres textos de estado. Si falla la carga, mostrar el error en vez de seguir como si estuviera vacía
- [X] T014 [US1] En `apps/web/src/paginas/resultado.tsx`, mostrar «Ya entregado» en las líneas `DISPENSADA`, sin botones de entregar, sustituir, forzar ni pedir, y excluirlas de `pendientes` (R8)

**Checkpoint**: la historia 1 se puede publicar sola.

---

## Phase 4: User Story 2 - Saber cuáles se pueden completar ya (P2)

**Goal**: el pedido pertenece a su receta, se cierra al entregar, y el aviso de Inicio lleva a lo que ha llegado.

**Independent Test**: con dos recetas esperando medicamentos distintos, recibir uno; comprobar aviso, orden y que el aviso
desaparece al entregar (recorridos 3, 4 y 6).

### Tests

- [X] T015 [US2] Añadir a `apps/api/test/recetas-en-espera.test.ts`: `POST /api/pedidos` con `recetaLineaId` → 201 con las unidades que faltan, 200 con el mismo identificador al repetir, 400 con otro `cn`, 404 y 409 si está entregada; sin `recetaLineaId` sigue igual. Dos entregas con la misma línea pendiente no duplican el pedido y conservan el contacto
- [X] T016 [US2] Añadir a `apps/api/test/recetas-en-espera.test.ts`: finalizar una recepción pone la receta como `recibido` y la primera; entrega completa, también con sustituto → `entregado`; entrega parcial → `pendiente` con lo que falta; el contador de `GET /api/inicio` coincide siempre con las recetas con `haLlegado`, y no cuenta pedidos recibidos sin receta ni de líneas ya entregadas (R6)
- [X] T017 [P] [US2] Actualizar los textos y el destino del aviso en `apps/web/src/paginas/inicio.test.tsx` y `apps/web/src/paginas/inicio-adversarial.test.tsx`: habla de recetas

### Implementation

- [X] T018 [US2] En `POST /api/pedidos` de `apps/api/src/rutas/operativa.ts`, usar `asegurarPedido` cuando llega `recetaLineaId`, con las validaciones y los códigos de contracts/api.md
- [X] T019 [US2] En `apps/api/src/servicios/dispensaciones.ts`, sustituir la inserción directa de `pedidoPendiente` por `asegurarPedido` y llamar a `ajustarPedidosTrasEntrega` en la misma transacción tras actualizar el estado de la línea
- [X] T020 [US2] En `inicio()` de `apps/api/src/servicios/pendientes.ts`, calcular `pedidosRecibidosPendientesEntrega` con `recetasEnEspera()` y `haLlegado`
- [X] T021 [P] [US2] En `apps/web/src/paginas/resultado.tsx`, enviar `recetaLineaId` desde «Añadir a lista de pedido», avisar si ya estaba pedido y mostrar el error si falla (hoy no se muestra)
- [X] T022 [P] [US2] En `apps/web/src/paginas/inicio.tsx`, cambiar el texto del aviso para que cuente recetas. Sin ancla: la tarjeta es la primera de `/pendientes`. Inicio y Pendientes piden siempre datos nuevos al abrirse (`staleTime: 0`)

**Checkpoint**: historias 1 y 2 completas; el aviso se apaga solo.

---

## Phase 5: User Story 3 - Quitar una receta que ya no se espera (P3)

**Goal**: retirar de la lista lo que ya no se va a entregar, con constancia.

**Independent Test**: quitar una línea y comprobar que desaparece, que las entregas anteriores no cambian y que la
auditoría dice quién lo hizo (recorrido 9).

### Tests

- [X] T023 [US3] Añadir a `apps/api/test/recetas-en-espera.test.ts`: «dejar de esperar» saca la línea, cancela su pedido y deja un solo `espera_descartar` aunque se repita; las filas de `dispensacion` no cambian; reevaluar no la devuelve, añadirla a la lista de pedido o entregar una parte sí; 404 y 409 de contracts/api.md

### Implementation

- [X] T024 [US3] Añadir `POST /api/recetas/:id/lineas/:orden/dejar-de-esperar` en `apps/api/src/rutas/operativa.ts` y su lógica en `apps/api/src/servicios/pendientes.ts`, en una transacción con `cancelarPedidos` y `appendAudit`
- [X] T025 [US3] En `apps/api/src/servicios/dispensaciones.ts`, limpiar `esperaDescartadaAt` cuando la línea queda entregada en parte
- [X] T026 [US3] En `apps/web/src/componentes/recetas-en-espera.tsx`, añadir «Ya no se espera» por medicamento, con confirmación que lo nombra, error visible y recarga de `['pendientes']` y de los contadores de Inicio
- [X] T027 [US3] Añadir a `apps/web/e2e/recetas-en-espera.spec.ts`: cancelar la confirmación no cambia nada; aceptarla quita el medicamento de la lista

---

## Phase 6: Polish & Cross-Cutting

- [X] T028 [P] Explicar la tarjeta, «Ha llegado» (no reserva existencias) y «Ya no se espera» en `packages/shared/src/ayuda/secciones.ts`
- [X] T029 [P] Añadir «Receta a la espera de pedido» a `docs/glosario.md`
- [X] T030 [P] Actualizar `SPEC.md`: §4.3 (vínculo y cierre del pedido), §6 (dos columnas de `receta_linea`) y §8.9 (tarjeta de Pendientes), sin resolver D-10b
- [X] T031 Ejecutar `pnpm lint && pnpm typecheck && pnpm test`, `pnpm test:int` (hay migración) y `pnpm test:e2e`, y corregir lo que falle
- [X] T032 Recorrer los 11 casos de `specs/024-find-awaiting-order-prescriptions/quickstart.md` en la aplicación local, con la tarjeta también a ancho de móvil, y cronometrar SC-002 con 100 recetas de prueba

---

## Dependencies & Execution Order

- **Fase 1 → Fase 2 → historias → Fase 6.** En la fase 2: T002 → T003 → T004 → T005.
- **US1** solo depende de la fase 2. T012 antes que T013; T011 antes que T014.
- **US2** depende de la fase 2 y de `recetasEnEspera()` (T012). T018 antes que T021.
- **US3** depende de la fase 2 y de la tarjeta (T013). No necesita US2.
- T006, T007, T015, T016 y T023 comparten archivo: van en secuencia. También T009–T011 (`recetas.ts`), T019 y T025
  (`dispensaciones.ts`), y T012, T020 y T024 (`pendientes.ts`).

## Parallel Opportunities

- **US1**: T008 (e2e) a la vez que T006 (API). Después, T014 a la vez que T012 cuando T011 esté hecha.
- **US2**: T017 a la vez que T015; T021 y T022 entre sí una vez hecha T018.
- **Cierre**: T028, T029 y T030.

## Implementation Strategy

1. **MVP**: fases 1, 2 y 3. Resuelve el problema comunicado; parar y validar con los recorridos de US1.
2. **US2**: arregla el pedido sin receta y el aviso que no se apaga.
3. **US3**: conviene publicarla pronto, porque la migración traerá recetas antiguas ya abandonadas.

## Phase 7: Convergence

- [X] T033 Limpiar `esperaDescartadaAt` en `apps/api/src/servicios/dispensaciones.ts` al dejar una línea como `PENDIENTE_ENTREGA` desde la entrega de otra, también si no tiene código nacional, con su prueba en `apps/api/test/recetas-en-espera.test.ts` per FR-002 (partial)
- [X] T034 Mostrar en `apps/web/src/paginas/pendientes.tsx` el error cuando falla una recarga aunque haya datos anteriores, sin presentar la lista como vacía o al día, con su prueba en `apps/web/e2e/recetas-en-espera.spec.ts` per Edge Case: lista vacía o error al cargar (partial)
- [X] T035 No mostrar en `apps/web/src/paginas/resultado.tsx` la evaluación anterior mientras se repite al volver a la receta, para no ofrecer entregar una línea ya entregada per FR-014, US1/AC4 (partial)
- [X] T036 Añadir a `apps/api/test/recetas-en-espera.test.ts` que un pedido `recibido` de una línea ya `DISPENSADA` no cuenta en el aviso de Inicio per FR-010, T016 (partial)
- [X] T037 Recorrer en la aplicación local los 11 casos de `specs/024-find-awaiting-order-prescriptions/quickstart.md` y cronometrar localizar y abrir una receta entre 100 per SC-002, T032 (partial)
