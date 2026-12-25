# Tasks: Lote propuesto en modo formación a partir de las ventas de la fecha original

**Input**: Design documents from `specs/021-training-lot-suggestion/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/lotes-vendidos.md, quickstart.md

**Tests**: incluidos; los exige la constitución (II). Se escriben antes que el código de su fase y deben fallar primero, salvo las marcadas como
**regresión**, que protegen algo que ya funciona al llegar a ellas.

- Dominio: `pnpm --filter @mmx/domain test`.
- API: `pnpm --filter @mmx/api exec vitest run test/dispensacion-retrospectiva.test.ts` (Testcontainers, requiere Docker).
  El reloj de pruebas marca **2026-10-14**. Las ventas se simulan como en la prueba «si Siweb360 no responde»: fila en
  `siwebVariantMap` y `deps.siweb.client.movements` falso. Ayudas del fichero: `FORMACION`, `envase`, `entregaFormacion`.
- Web: las pruebas pintan HTML estático con `renderToString`, sin pulsaciones. Por eso las reglas de la pantalla van en
  funciones puras (`apps/web/src/lib/lotes-vendidos.ts`) y el componente solo pinta.
- Navegador: `pnpm --filter @mmx/web exec playwright test e2e/lotes-vendidos.spec.ts`. Las pulsaciones se prueban aquí,
  interceptando con `page.route` la consulta de ventas y el registro (research R10); no hace falta imitar Siweb360.

**Organization**: por historia de usuario. US1, US2 y US3 son P1; US4 es P2.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (otro fichero, sin dependencias pendientes)
- **[Story]**: historia a la que pertenece (US1…US4)

---

## Phase 1: Setup

- [X] T001 Ejecutar las pruebas de dominio y de API indicadas arriba y anotar que pasan antes de tocar nada (línea base) en apps/api/test/dispensacion-retrospectiva.test.ts

---

## Phase 2: Foundational (bloquea todas las historias)

**Purpose**: calcular los lotes vendidos, devolverlos por la consulta y admitir el nuevo origen solo si es cierto.

### Pruebas

- [X] T002 [P] Tabla de casos `it.each` de `lotesVendidos` y `buscarLoteVendido`: un lote; el mismo lote en dos ventas (suma unidades, documentos sin repetir); dos lotes; mismo lote con dos caducidades (dos opciones); `b2026 ` y `B2026` (una opción); lote vacío o solo espacios (cuenta en `unidadesSinLote`); un lote más una venta sin lote (`propuesto` null); lote sin caducidad; caducidad con hora (se queda en `AAAA-MM-DD`); entradas, mermas, ajustes y traspasos ignorados; sin ventas; orden estable con `null` al final; `buscarLoteVendido` prefiere la opción con la misma caducidad a la que no la trae, y devuelve null si el lote o la caducidad no coinciden; en packages/domain/test/stock-retrospectivo.test.ts
- [X] T003 [P] Pruebas de API de la consulta en un `describe('specs/021 – lotes vendidos en la fecha original')`: un lote (`propuesto` relleno, `motivoSinLotes` null, `movimientos` con `batch_number` y `expiry_date`), dos lotes, y las cuatro causas `SIN_VENTAS`, `VENTAS_SIN_LOTE`, `PRODUCTO_SIN_RELACION` (sin fila en `siwebVariantMap`) y `CONSULTA_NO_DISPONIBLE` (sin cliente); comprobar además que 403 y 503 siguen igual; en apps/api/test/dispensacion-retrospectiva.test.ts

### Implementación

- [X] T004 [P] Añadir a `MovimientoStockSimple` los campos opcionales `lote`, `caducidad` y `documento` (`string | null | undefined`); exportar `LoteVendido`, `ResultadoLotesVendidos`, `lotesVendidos(movimientos)` según data-model.md (solo `sale_shipment` con cantidad negativa) y `buscarLoteVendido(lotes, { lote, caducidad }): LoteVendido | null`: mismo lote sin espacios sobrantes ni distinguir mayúsculas, y misma caducidad o, si no hay ninguna así, la opción cuya venta no la trae; en packages/domain/src/conciliacion.ts
- [X] T005 [P] Añadir `ventas_dia` a `MetodoCaptura` en packages/shared/src/enums.ts y actualizar el comentario de `metodoCaptura` (sin migración) en packages/db/src/schema/recetas.ts
- [X] T006 [P] Ampliar `ConsultaStockRetrospectivoResponse` con `lotes`, `propuesto`, `unidadesSinLote` y `motivoSinLotes`, y cada movimiento con `batch_number` y `expiry_date` opcionales y anulables, según contracts/lotes-vendidos.md; en packages/shared/src/schemas/conciliacion.ts
- [X] T007 En `revisarRetrospectivo`, conservar `batch_number` y `expiry_date` (`?? null`) en `movimientosRaw`, pasarlos a `simple` junto con el documento, y devolver el resultado de `lotesVendidos` y `motivoSinLotes` (sin cliente → `CONSULTA_NO_DISPONIBLE`; sin variante → `PRODUCTO_SIN_RELACION`; sin ventas → `SIN_VENTAS`; ventas sin ningún lote → `VENTAS_SIN_LOTE`); en `consultarMovimientosRetrospectivos`, añadir esos campos a la respuesta. La evidencia los incluye sin más cambios porque guarda `retro.movimientos`; en apps/api/src/servicios/dispensaciones.ts (depende de T004 y T006)

**Checkpoint**: T002 y T003 pasan; la consulta devuelve los lotes y nada más cambia.

---

## Phase 3: User Story 1 - Confirmar el lote que se vendió ese día (P1) 🎯 MVP

**Goal**: proponer el único lote vendido y guardarlo, tras confirmarlo, con su origen comprobado en el servidor.

**Independent Test**: con una venta de un solo lote en la fecha original, registrar sin teclear lote ni caducidad y
comprobar que se guardan los de la venta con `ventas_dia`.

### Pruebas

- [X] T008 [P] [US1] Pruebas de API del registro con `ventas_dia`: lote y caducidad de la venta → 201, `metodo_captura` `ventas_dia` y evidencia con `batch_number` y `expiry_date`; lote no vendido → `VALIDACION`; caducidad distinta → `VALIDACION`; venta sin caducidad y caducidad completada → 201; más envases `ventas_dia` que los vendidos, en una fila o sumando dos → `VALIDACION`; 1 `ventas_dia` más 1 `manual` del mismo lote con 1 vendido → no da `VALIDACION` (sigue el aviso forzable de ventas insuficientes); en vivo → `VALIDACION`; un lote ya caducado en la fecha original sigue sujeto al mismo bloqueo que escaneado (FR-010); ningún rechazo se salta con `forzado`; en apps/api/test/dispensacion-retrospectiva.test.ts
- [X] T009 [P] [US1] Prueba de alta manual: `ventas_dia` → `VALIDACION`; en apps/api/test/dispensacion-alta-manual.test.ts
- [X] T010 [P] [US1] Pruebas de las funciones de T012: la fila toma el menor valor entre envases que faltan y vendidos, mínimo 1 (también con `pedidos` null); al enviar, `ventas_dia` se mantiene si coincide o si solo se completó la caducidad que faltaba, y pasa a `manual` si se cambió lote o caducidad; una fila `ventas_dia` con más envases que los vendidos se separa en vendidos (`ventas_dia`) y resto (`manual`), contando juntas las filas de una misma opción; scanner, camara y manual no cambian nunca; quitar las filas `ventas_dia` conserva las demás; en apps/web/src/lib/lotes-vendidos.test.ts
- [X] T011 [P] [US1] Pruebas de la tarjeta con `renderToString`: cargando; propuesto (título con la fecha, lote, caducidad, documento, «Confirmar este lote» y el texto de que hay que comprobarlo); propuesto ya añadido (botón desactivado); en apps/web/src/componentes/lotes-vendidos.test.tsx

### Implementación

- [X] T012 [US1] Crear las funciones puras `envaseDesdeLote(lote, faltan)`, `conMetodoComprobado(envases, lotes)` y `sinLotesDeVentas(envases)`, usando `buscarLoteVendido` de `@mmx/domain`, en apps/web/src/lib/lotes-vendidos.ts; añadir `ventas_dia` a `Envase['metodoCaptura']` en apps/web/src/paginas/dispensacion.tsx
- [X] T013 [US1] Añadir un método privado que, si algún envase trae `ventas_dia`, exija `retro` no nulo, que `buscarLoteVendido(retro.lotes, envase)` encuentre una opción y que la suma de envases `ventas_dia` de cada opción no supere sus `unidades`, y si no lance `DomainError('VALIDACION', …)` con un texto claro en español; llamarlo justo después de obtener `retro` y antes de `comprobarBloqueos` en `dispensarConReceta` (en alta manual y en vivo `retro` es null, así que se rechaza) y en `dispensarSinReceta`; en apps/api/src/servicios/dispensaciones.ts
- [X] T014 [US1] Crear el componente `LotesVendidos`, que recibe datos, carga, error, envases y acciones por propiedades y pinta los estados de cargando y propuesto con los componentes de `ui.tsx`; en apps/web/src/componentes/lotes-vendidos.tsx
- [X] T015 [US1] Integrar en la pantalla, con los hooks antes de los `return` tempranos: `useQuery` a `/api/inventario/movimientos/retrospectivo` con clave `['lotes-vendidos', objetivo.cn, formacion]`, `unidadesRequeridas: pedidos ?? 1`, sin `placeholderData` (no mostrar lotes de otra fecha) y `retry: false`; activa solo con `formacion`, código nacional, receta cargada y sin alta manual, y con `s.sustitucion` solo cuando `sust.data` esté cargada. Mostrar la tarjeta antes de «Escanea el envase»; confirmar añade `envaseDesdeLote`. Enviar `conMetodoComprobado(envases, lotes)`. Si no hay envases y hay propuesta, explicar junto al botón desactivado que falta confirmar o corregir el lote; en apps/web/src/paginas/dispensacion.tsx
- [X] T016 [US1] Quitar las filas `ventas_dia` con `sinLotesDeVentas` cuando cambien `formacion` u `objetivo.cn`, conservando las escaneadas y escritas; en apps/web/src/paginas/dispensacion.tsx

- [X] T017 [US1] Activar `RETROSPECTIVE_DISPENSATION_MODE: 'enabled'` en el `env` de la API en apps/web/playwright.config.ts y crear la prueba de navegador: llegar a la dispensación como en apps/web/e2e/humo.spec.ts, interceptar la consulta de ventas y el registro, y comprobar que sin confirmar el botón está desactivado con su explicación; que al confirmar se envía B2026 con su caducidad y `ventas_dia`; que al cambiar la fecha desaparece la fila confirmada y se conserva la escrita a mano; y que en vivo y en alta manual no hay tarjeta; en apps/web/e2e/lotes-vendidos.spec.ts

**Checkpoint**: US1 funciona de principio a fin. Desplegable por sí sola: sin propuesta, la entrada manual sigue como hoy.

---

## Phase 4: User Story 2 - Elegir entre varios lotes vendidos ese día (P1)

**Goal**: mostrar todas las opciones sin preseleccionar ninguna.

**Independent Test**: con ventas de dos lotes, aparecen los dos, ninguno elegido, y se guarda el que se elige.

- [X] T018 [P] [US2] Pruebas de la tarjeta: dos lotes con caducidad, envases, documentos y un «Elegir» en cada uno, con nombre accesible que incluya el lote y sin ninguno marcado; una opción más ventas sin lote se muestra como opción y no como propuesta, con su aviso; en apps/web/src/componentes/lotes-vendidos.test.tsx
- [X] T019 [P] [US2] Prueba de API (regresión): receta de 2 envases con A2026 y B2026, ambos `ventas_dia`, guarda cada envase con su lote; en apps/api/test/dispensacion-retrospectiva.test.ts
- [X] T020 [US2] Pintar la lista de opciones y el aviso de `unidadesSinLote`; desactivar las ya añadidas; en apps/web/src/componentes/lotes-vendidos.tsx

**Checkpoint**: US1 y US2 funcionan por separado.

---

## Phase 5: User Story 3 - Corregir la propuesta o registrar el lote sin ella (P1)

**Goal**: la propuesta nunca impide registrar otro lote, y su ausencia se explica.

**Independent Test**: registrar un lote distinto del propuesto, y otro en un día cuyas ventas no llevan lote.

- [X] T021 [P] [US3] Pruebas de la tarjeta: un texto distinto por cada `motivoSinLotes`; error con «No se han podido consultar las ventas» y «Reintentar», sin decir que no hubo ventas; opción sin caducidad con «La venta no indica la caducidad: complétala»; en apps/web/src/componentes/lotes-vendidos.test.tsx
- [X] T022 [P] [US3] Pruebas de `anadirEnvase(envases, nuevo, pedidos)`: con 1 pedido y B2026 confirmado, queda solo el nuevo; con 2 pedidos y 2 confirmados en una fila, queda 1 confirmado y el nuevo; con 2 pedidos y 1 confirmado, se conservan ambos; `pedidos` null cuenta como 1; nunca quita filas escaneadas ni escritas. Y de `lotesNoVendidos(envases, lotes)`: devuelve los lotes escritos que no se vendieron ese día; vacío si no hay lotes conocidos, si el lote aún está sin escribir o si coincide con otras mayúsculas; en apps/web/src/lib/lotes-vendidos.test.ts
- [X] T023 [P] [US3] Prueba de API (regresión): con una venta de B2026, registrar C2026 como `scanner` y como `manual` → 201 sin motivo, y la evidencia conserva B2026; en apps/api/test/dispensacion-retrospectiva.test.ts
- [X] T024 [US3] Implementar `anadirEnvase` (regla en contracts/lotes-vendidos.md) y `lotesNoVendidos` en apps/web/src/lib/lotes-vendidos.ts
- [X] T025 [US3] Pintar causas, error con reintento y opción sin caducidad; en apps/web/src/componentes/lotes-vendidos.tsx
- [X] T026 [US3] Mostrar junto a los envases el aviso no bloqueante de lote no vendido ese día y conectar «Reintentar» con `refetch`; usar `anadirEnvase` al escanear y en «Introducir los datos a mano», mediante un parámetro opcional de `useEnvases` que por defecto añade sin más, para no cambiar apps/web/src/paginas/venta.tsx; en apps/web/src/paginas/dispensacion.tsx
- [X] T027 [US3] Añadir la prueba de navegador: con 1 envase pedido y B2026 confirmado, escribir C2026 a mano deja solo C2026, muestra el aviso y se puede registrar; en apps/web/e2e/lotes-vendidos.spec.ts

**Checkpoint**: todo lo que hoy se completa a mano se sigue pudiendo completar (SC-005).

---

## Phase 6: User Story 4 - Sustituciones, cambios de formato y ventas sin receta (P2)

**Goal**: usar siempre las ventas del producto realmente entregado.

**Independent Test**: completar una sustitución en modo formación y consultar las ventas de un producto sin receta.

- [X] T028 [P] [US4] Pruebas de API: sustitución aprobada con `ventas_dia` y un lote vendido del sustituto → 201; con un lote vendido solo del prescrito → `VALIDACION`; venta sin receta en formación con `ventas_dia` válido → 201 y con uno inventado → `VALIDACION`; en apps/api/test/dispensacion-retrospectiva.test.ts
- [X] T029 [US4] Añadir la prueba de navegador: en una sustitución, la consulta de ventas interceptada recibe el código nacional del sustituto y no el prescrito. Los cambios de formato no se dan en modo formación (research R8); en apps/web/e2e/lotes-vendidos.spec.ts

**Checkpoint**: las cuatro historias funcionan.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T030 [P] Explicar en la ayuda de `dispensar` el lote propuesto: sale de las ventas de ese día, hay que comprobarlo y puede no haberlo en ventas antiguas; en packages/shared/src/ayuda/secciones.ts
- [X] T031 [P] Añadir «Lote vendido» y ajustar «Modo retrospectivo (formación)» en docs/glosario.md
- [X] T032 [P] Añadir a FR-002 la nota de que specs/021 lo sustituye en parte en specs/017-training-mode-skip-stock/spec.md
- [X] T033 Ejecutar `pnpm lint && pnpm typecheck && pnpm test` y corregir lo que falle (`pnpm test:int` no hace falta: solo existe en los paquetes `db` y `reports`, sin cambios de comportamiento aquí)
- [X] T034 Ejecutar `pnpm test:e2e`, comprobar que cada uno de los 12 escenarios de specs/021-training-lot-suggestion/quickstart.md tiene una prueba en verde, y revisar a la vista la tarjeta en tableta y móvil

---

## Dependencies & Execution Order

- **Fases**: Setup → Foundational → US1 → US2, US3 y US4 → Polish.
- **US2 y US3** amplían la tarjeta de US1 (T014). Son verificables por separado, pero tocan los mismos ficheros: T020 y
  T025 van una detrás de otra.
- **US4** depende solo de US1 (T013, T015 y T017).
- **Dentro de Foundational**: T002 y T003 → T004, T005 y T006 → T007.
- **Dentro de US1**: T008 a T011 → T012 → T014 → T015 → T016 → T017. T013 solo necesita Foundational.

### Parallel Opportunities

- Foundational: T002 con T003; después T004, T005 y T006.
- US1: T008, T009, T010 y T011; después T013 (API) con T012 y T014 (web).
- US2: T018 y T019. US3: T021, T022 y T023. Polish: T030, T031 y T032.
- Las pruebas de API de varias historias comparten fichero: en paralelo solo dentro de la misma historia.

## Implementation Strategy

1. **MVP**: fases 1 a 3 (T001 a T017). Cubre el caso habitual: en las ventas reales revisadas, cada medicamento vendido un
   mismo día salió siempre de un único lote (research R9).
2. **Antes de entregar a usuarios**: US2 y US3, también P1. Sin US2, un día con dos lotes no ofrece ninguno; sin US3, la
   ausencia de propuesta no se explica.
3. **Después**: US4 y Polish.

## Phase 8: Convergence

- [X] T035 Mostrar los envases vendidos también en la tarjeta de un solo lote, con el mismo texto que la lista («1 envase vendido» / «N envases vendidos»), y ampliar su prueba; en apps/web/src/componentes/lotes-vendidos.tsx y apps/web/src/componentes/lotes-vendidos.test.tsx per FR-001 (partial)
- [X] T036 Rellenar `documentos` solo con `reference_number`, sin recurrir al identificador interno `reference_id` (la evidencia guardada no cambia), con una prueba de una venta sin número de documento; en apps/api/src/servicios/dispensaciones.ts y apps/api/test/dispensacion-retrospectiva.test.ts per FR-001 (partial)

## Phase 9: Convergence

- [X] T037 Consultar las ventas de todos los artículos del TPV relacionados con el código nacional, no solo del primero (quitar `.limit(1)` en `revisarRetrospectivo`), y reunirlas antes de evaluar y de calcular los lotes; sin migración: cada movimiento de la evidencia ya lleva su `variant_id`; con pruebas de API de un producto con dos artículos: venta solo en el segundo → se propone su lote, y un lote distinto en cada uno → salen ambos y ninguno propuesto; en apps/api/src/servicios/dispensaciones.ts y apps/api/test/dispensacion-retrospectiva.test.ts per FR-001, FR-003 (partial)
- [X] T038 Marcar como «Elegido» solo la opción que corresponde al envase, comparando con la lista completa (`buscarLoteVendido(datos.lotes, e) === lote`), con una prueba del mismo lote vendido con y sin caducidad; en apps/web/src/componentes/lotes-vendidos.tsx y apps/web/src/componentes/lotes-vendidos.test.tsx per US2/AC1 (partial)
- [X] T039 Hacer que el Siweb360 simulado de `conVentas` solo devuelva ventas si `date_from` y `date_to` son la fecha original y `reason` es `sale_shipment`, para que las pruebas fallen si la consulta pide otro día u otro tipo de movimiento; en apps/api/test/dispensacion-retrospectiva.test.ts per plan: pruebas de API, FR-007 (partial)
- [X] T040 Al elegir otro lote cuando ya están todos los envases pedidos, sustituir el confirmado antes en lugar de sumar una fila, reutilizando `anadirEnvase`; lo escaneado o escrito no se toca; con una prueba y el ajuste de la regla de confirmar en specs/021-training-lot-suggestion/contracts/lotes-vendidos.md; en apps/web/src/paginas/dispensacion.tsx y apps/web/src/lib/lotes-vendidos.test.ts per US2/AC2 (partial)

## Phase 10: Convergence

- [X] T041 No mostrar en alta manual el texto «confirma el lote vendido ese día…» junto al botón de registrar, aunque quede en memoria la consulta de ventas del mismo producto y fecha hecha antes en modo formación; con una prueba de navegador que abra primero la receta en formación y después la de alta manual sin recargar la página; en apps/web/src/paginas/dispensacion.tsx y apps/web/e2e/lotes-vendidos.spec.ts per FR-013, SC-006 (partial)
