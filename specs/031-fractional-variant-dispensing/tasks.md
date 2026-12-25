# Tasks: Dispensar fracciones cuando no queda el envase completo

**Input**: Design documents from `/specs/031-fractional-variant-dispensing/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: incluidas. La constitución (principio II) las exige. Se escriben antes que el código que comprueban.

**Organization**: por historia de usuario. `[P]`: fichero distinto y sin depender de una tarea pendiente de su fase.

Reglas para todas las tareas: datos de prueba inventados (nunca lotes, precios ni existencias reales); ningún servicio
real; ninguna escritura de existencias al dispensar; textos en castellano claro.

**Comprobaciones en verde**: `pnpm lint`, `pnpm typecheck` y `pnpm test` pasan al cerrar cada tarea. Una tarea de pruebas se cierra
junto con la que las hace pasar. Lo nuevo se añade junto a lo antiguo, que se retira en T037.

---

## Phase 1: Setup

- [X] T001 Integrar `main`, instalar con `pnpm i` y comprobar que `pnpm lint`, `pnpm typecheck` y `pnpm test` pasan antes de empezar; anotar los fallos previos en specs/031-fractional-variant-dispensing/tasks.md
- [X] T002 [P] Crear los productos inventados de un medicamento fraccionable (caja, comprimido y blíster del mismo código nacional, uno con la errata «comprimdos» y uno `-V1` sin «Fraccionada») en fixtures/siweb/variants-fracciones.json y describirlos en fixtures/siweb/README.md

---

## Phase 2: Foundational

**Purpose**: códigos, esquemas, tablas y reglas puras. Bloquea todas las historias.

- [X] T003 Añadir `DISPENSAR_FRACCION` a las decisiones en packages/shared/src/enums.ts y los cinco códigos de data-model.md en packages/shared/src/codes.ts, con sus textos en packages/shared/src/i18n/
- [X] T004 Añadir las severidades iniciales de los cinco códigos en config/rules/receta-campos.v1.yaml, con `TODO(decision D-20)` en `FRACCION_DISTINTA_AUTORIZADA` y `FRACCION_RECETA_SIN_UNIDADES` (depende de T003)
- [X] T005 [P] Crear el esquema zod del detalle de la fracción según data-model.md («dispensacion.fraccion») en packages/shared/src/schemas/fraccion.ts y exportarlo desde packages/shared/src/index.ts
- [X] T006 Añadir la tabla `siwebVarianteFormato` (`variant_id` único, índice por `cn`) en packages/db/src/schema/config.ts y la columna `fraccion` jsonb opcional en packages/db/src/schema/recetas.ts (depende de T005)
- [X] T007 Escribir la migración, solo con añadidos y con los permisos que use el rol de la aplicación, con el siguiente número libre en packages/db/migrations/ y su entrada en packages/db/migrations/meta/_journal.json (depende de T006)
- [X] T008 Ampliar packages/db/test/postgres.int.test.ts: la migración conserva las filas y `dispensacion` sigue rechazando `UPDATE` y `DELETE`, también de `fraccion` (depende de T007)
- [X] T009 [P] Tabla de casos de `extraerCn`: `CN591970.06`, `CN591970.06-V1`, `CN591979.9-V2`, los formatos ya admitidos y tallas `-V1` sin código nacional; en packages/domain/test/varios.test.ts
- [X] T010 Ampliar `CN_AL_FINAL` para admitir dos cifras tras el separador y el sufijo `-Vn` en packages/domain/src/sku.ts (depende de T009)
- [X] T011 [P] Tablas de casos en packages/domain/test/fraccion.test.ts: `clasificarProducto` (R2) y `validarFraccion` (cada fila de R7, receta en unidades y en cajas, contenido en mg, varias partes, unidades sueltas frente a blíster autorizado, entrega previa sin contenido conocido, y psicótropos por encima de un envase o no comparables)
- [X] T012 Implementar `clasificarProducto` y `validarFraccion` como funciones puras, sin quitar todavía `validarUnidadesFraccion`; ampliar `parseFraccion` a «Blister 10 comprimidos» y «Comprimido», conservando si la fracción es un blíster; devolver incidencias con código para que el alta manual pueda pasarlas a aviso, y `textoUnidadesDispensadas` a formatos; en packages/domain/src/fraccion.ts (depende de T003 y T011)
- [X] T013 Distinguir «no autorizada» de «no consta» (`fraccionable: null`) en packages/domain/src/tipos.ts y packages/cimavet/src/repo.ts, con su prueba en packages/cimavet/test/nomenclator-jobs.test.ts

**Checkpoint**: reglas y datos listos; la app se comporta igual que antes.

---

## Phase 3: User Story 1 - Saber que hay fracciones aunque no queden cajas (P1) 🎯 MVP

**Goal**: con cero cajas y fracciones disponibles, la app propone dispensar en fracción y muestra cada formato.

**Independent Test**: evaluar una receta con 0 cajas, 2 blísteres y 10 comprimidos: decisión `DISPENSAR_FRACCION`, dos formatos separados y sin proponer pedir ni sustituir.

### Tests for User Story 1

- [X] T014 [P] [US1] Casos de decisión en packages/domain/test/decision.test.ts: 0 cajas con fracciones; caducadas; no autorizada; no consta; con equivalente disponible; receta solo en cajas; `omitirFraccion`; cajas no leídas (`PENDIENTE_STOCK`); fracciones no leídas; con cajas, el mismo resultado que antes
- [X] T015 [P] [US1] Casos de detección en packages/siweb/test/siweb.test.ts con T002: caja ya relacionada; sin relación previa; sin producto de caja; fracción guardada como caja, que se mueve con su auditoría; clasificación manual respetada; índice no disponible; `guardar` rechaza una fracción; la revisión de todas las relaciones es repetible
- [X] T016 [P] [US1] Casos en apps/api/test/stock-siweb.test.ts: lotes por formato, clave de caché distinta de la caja, existencias ilimitadas excluidas con aviso, error de lectura y `lotes()` sin sumar fracciones

### Implementation for User Story 1

- [X] T017 [US1] Detectar, clasificar y guardar los productos de un código nacional en packages/siweb/src/mapeo.ts: apartar las fracciones antes de elegir la caja, mover en transacción las guardadas como caja con `audit_event`, devolver las dudosas y rechazar fracciones en `guardar` (depende de T015)
- [X] T018 [US1] Revisar cada noche todos los códigos nacionales relacionados con el catálogo ya cargado: método en packages/siweb/src/mapeo.ts, índice del catálogo en apps/worker/src/contexto.ts y llamada al empezar la conciliación en apps/worker/src/jobs/conciliacion.ts, con su prueba en apps/worker/test/jobs.test.ts; si falla, se registra y la conciliación sigue (depende de T017)
- [X] T019 [US1] Añadir `StockPort.fracciones(cn, medicamento)` en `SiwebStockPort` y `DemoStockPort`, con clave `{cn}:fraccion`, en apps/api/src/puertos/stock.ts; sin producto de caja pero con fracciones, `lotes()` da 0 cajas y no `SIN_MAPEO`; adaptar los dobles de apps/api/test/entorno.ts y packages/assistant/test/tools-sustitucion.test.ts (depende de T016 y T017)
- [X] T020 [US1] Añadir el paso de fracción entre las cajas y el cambio de formato, `evidencias.fraccion` y `omitirFraccion` en packages/domain/src/decision.ts, con su lugar en `ORDEN_GRAVEDAD`, y admitirla en packages/domain/src/parcial.ts (depende de T014)
- [X] T021 [US1] Leer las fracciones del medicamento prescrito y pasarlas al motor en apps/api/src/servicios/recetas.ts; en entregas pasadas, ofrecer los formatos sin existencias; mantener de momento `LineaEvaluada.fraccion` (depende de T019 y T020)
- [X] T022 [US1] Aceptar `sinFraccion: number[]` al evaluar en apps/api/src/schemas.ts y apps/api/src/rutas/recetas.ts, y evaluar siempre con `omitirFraccion` al iniciar una sustitución en apps/api/src/servicios/sustituciones.ts; anotar el rechazo de la fracción en los `audit_event` de ambas, con su prueba en apps/api/test/rutas-recetas-sustitucion.test.ts (depende de T021)
- [X] T023 [US1] Añadir `fracciones` a `GET /api/stock/:cn/fefo` en apps/api/src/rutas/medicamentos.ts (depende de T019)
- [X] T024 [P] [US1] Añadir los tipos de la evidencia, y el texto, color e icono de `DISPENSAR_FRACCION`, en apps/web/src/lib/tipos.ts, apps/web/src/lib/textos.ts y apps/web/src/componentes/estado.tsx
- [X] T025 [US1] Mostrar formatos, avisos, «Dispensar en fracción» y «El propietario no quiere la fracción» según contracts/ui-fracciones.md en apps/web/src/paginas/resultado.tsx, con casos en apps/web/src/paginas/resultado.test.tsx (depende de T022 y T024)
- [X] T026 [US1] Mostrar las fracciones en el panel de existencias de apps/web/src/paginas/revision.tsx, sin cambiar el texto cuando hay cajas (depende de T023)
- [X] T027 [US1] Añadir a fixtures/siweb/demo-stock.json un medicamento con 0 cajas y dos formatos de fracción, para la demo y Playwright (depende de T019)

**Checkpoint**: la app deja de decir que no hay existencias. No se publica sin la historia 2.

---

## Phase 4: User Story 2 - Registrar que se ha entregado una fracción (P1)

**Goal**: registrar formato, cantidad, lote, motivo y acuerdo; la línea queda cerrada.

**Independent Test**: con 0 cajas, registrar 10 comprimidos: el registro de salidas muestra la fracción con 0 cajas, la receta queda cerrada y otra entrega se rechaza.

### Tests for User Story 2

- [X] T028 [P] [US2] Casos de API en apps/api/test/flujos.test.ts: cada error de contracts/api-fracciones.md llamando sin pasar por la pantalla; receta solo en cajas; menos de lo recetado sin pedido; dos lotes y dos formatos; segunda entrega rechazada, también con caja y en peticiones simultáneas; receta con dos medicamentos; psicótropo no comparable, bloqueado aunque se confirme; unidades sueltas con aviso; con las severidades de D-20 en `BLOQUEANTE_DURO`, rechazo; ninguna escritura en el outbox
- [X] T029 [P] [US2] Casos de anulación en apps/api/test/dispensacion-anulacion.test.ts: anular la única salida reabre la línea; anular una de dos la deja a medias y lo restante cuenta para el tope, o exige confirmar si no se conoce su contenido
- [X] T030 [P] [US2] Casos de entregas pasadas con fracción en apps/api/test/dispensacion-alta-manual.test.ts y apps/api/test/dispensacion-retrospectiva.test.ts: sin existencias actuales; en alta manual, no autorizada, no consta, exceso y psicótropo se registran con aviso, y la receta duplicada sigue bloqueando; en formación se rechazan; ventas con dos formatos, con su evidencia cada uno; parte tomada de una caja

### Implementation for User Story 2

- [X] T031 [US2] Admitir la forma nueva de `fraccion`, junto a la antigua, y añadir `varianteFraccion` a los envases según contracts/api-fracciones.md en apps/api/src/schemas.ts (depende de T028)
- [X] T032 [US2] Validar la fracción en `dispensarConReceta` de apps/api/src/servicios/dispensaciones.ts: evaluar con `omitirFraccion` si no se pide, admitir `DISPENSAR_FRACCION`, comprobar que cada producto es fracción de ese código nacional, aplicar `validarFraccion` y sus avisos con la severidad configurada, lote recomendado por formato y sin tope de cajas; en alta manual, pasar los defectos a aviso con `comoAvisosAltaManual` (depende de T021 y T031)
- [X] T033 [US2] Guardar una fila por parte con `fraccion`, `unidades = 0`, `unidadesForma` y `unidadesTexto`; dejar la línea `DISPENSADA`; rechazar con `CONFLICTO`, con la fila bloqueada, cualquier entrega sobre una línea ya dispensada; añadir la fracción a la auditoría y `sku` y `formato` a `recordatorioTpv`; en apps/api/src/servicios/dispensaciones.ts (depende de T029 y T032)
- [X] T034 [US2] Admitir `variantId` en la consulta de ventas del día; al registrar, agrupar por producto, comparar en unidades del formato y guardar la evidencia de cada uno; aplicar R9 a lo tomado de una caja, en packages/shared/src/schemas/conciliacion.ts y apps/api/src/servicios/dispensaciones.ts (depende de T030 y T033)
- [X] T035 [US2] Rehacer la tarjeta de fracción según contracts/ui-fracciones.md en apps/web/src/paginas/dispensacion.tsx: partes, motivo, acuerdo, confirmación de cantidad, avisos previos, errores junto a cada campo y entregas pasadas (depende de T033 y T034)
- [X] T036 [US2] Nombrar formato, SKU y cantidad en el recordatorio de cobro de apps/web/src/componentes/bandas.tsx (`RecordatorioTpv`) y su uso en apps/web/src/paginas/dispensacion.tsx (depende de T035)
- [X] T037 [US2] Retirar lo antiguo: `validarUnidadesFraccion` y sus casos en packages/domain/src/fraccion.ts y packages/domain/test/fraccion.test.ts, la forma `unidadesForma` de la petición en apps/api/src/schemas.ts y apps/api/src/servicios/dispensaciones.ts, y `LineaEvaluada.fraccion` en apps/api/src/servicios/recetas.ts y apps/web/src/lib/tipos.ts; cambiar las dos pruebas de apps/api/test/flujos.test.ts que rechazaban lo que ahora se avisa (depende de T035)
- [X] T038 [US2] Añadir la hoja «4d Fracciones para revisar» en packages/reports/src/semanal.ts, sin datos personales, con su prueba en packages/reports/test/registros.int.test.ts (depende de T033)
- [X] T039 [US2] Recorridos A, B, B2 y C de quickstart.md, con teclado, móvil y accesibilidad, en apps/web/e2e/fracciones.spec.ts (depende de T025, T027 y T037)

**Checkpoint**: mínimo utilizable. Para publicarlo hace falta también la fase 6.

---

## Phase 5: User Story 3 - Distinguir la caja de sus fracciones (P2)

**Goal**: ver juntos los productos de un medicamento y corregir su tipo y formato.

**Independent Test**: abrir un medicamento con tres productos, corregir uno y comprobar que la evaluación siguiente lo usa con su nuevo tipo.

### Tests for User Story 3

- [X] T040 [P] [US3] Casos en apps/api/test/stock-siweb.test.ts: `productos[]` con propuesta; pasar de caja a fracción y al revés con auditoría; formato obligatorio; caja sin `tipo` sobre una fracción rechazada; producto dudoso sin usar hasta clasificarlo; permisos por rol

### Implementation for User Story 3

- [X] T041 [US3] Mover un producto entre `siweb_variant_map` y `siweb_variante_formato` en una transacción, con método `manual`, en packages/siweb/src/mapeo.ts (depende de T040)
- [X] T042 [US3] Ampliar las tres rutas de relación según contracts/api-fracciones.md, con `audit_event` del antes y el después, en apps/api/src/rutas/admin.ts (depende de T041)
- [X] T043 [US3] Mostrar los productos juntos con tipo, formato y unidades por formato en apps/web/src/componentes/relacionar-siweb.tsx, y abrirlo desde el aviso «por clasificar» de apps/web/src/paginas/resultado.tsx (depende de T042)
- [X] T044 [US3] Mostrar tipo y formato en la lista de relaciones de apps/web/src/paginas/admin.tsx, con su prueba en apps/web/src/paginas/admin.test.tsx (depende de T042)

**Checkpoint**: los nombres ambiguos se resuelven sin tocar Siweb360.

---

## Phase 6: User Story 4 - Cuadrar los tickets sin confundir fracciones con cajas (P3)

**Goal**: la venta de una fracción nunca cuenta como venta de una caja. Es P3 porque no impide atender, pero se publica a la vez que la historia 2.

**Independent Test**: conciliar un día con una caja y un blíster vendidos: solo se empareja la caja y la fracción sigue en Pendientes.

### Tests for User Story 4

- [X] T045 [P] [US4] Casos en packages/siweb/test/ventas.test.ts: línea con «Fraccionada», línea que coincide con el nombre guardado de una fracción y línea de caja; dejar un `it.todo` con el nombre de un ticket real de fracción, que falta por conocer
- [X] T046 [P] [US4] Casos en apps/api/test/conciliacion.test.ts y apps/api/test/confirmar-ticket-multi-rx.test.ts: caja y blíster el mismo día, sin diferencias falsas, y la salida en fracción pendiente de comprobar a mano

### Implementation for User Story 4

- [X] T047 [US4] Añadir a packages/domain/src/fraccion.ts una función pura que diga si el nombre de una línea de ticket es de una fracción, según los nombres guardados, y usarla en packages/siweb/src/ventas.ts y packages/siweb/src/conciliacion.ts (depende de T045)
- [X] T048 [US4] Usar la misma función en los dos lectores de líneas de la conciliación con varias recetas de apps/api/src/servicios/conciliacion.ts (depende de T046 y T047)

**Checkpoint**: historias 1, 2 y 4 listas para publicarse juntas.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T049 [P] Actualizar §4.3, §5.2.2, §6 y §13 (D-20) en SPEC.md
- [X] T050 [P] Añadir «fracción», «formato», «envase completo» y «entrega pasada» (alta manual o modo de formación; «retrospectivo» en el código) en docs/glosario.md, y reabrir DUDA-10 con referencia a D-20 en docs/dudas.md
- [X] T051 [P] Escribir la ADR de la tabla aparte (R3), con el siguiente número libre, en docs/adr/ y enlazarla en docs/adr/README.md
- [X] T052 [P] Actualizar la ayuda en apps/web/src/lib/ayudas.ts y packages/shared/src/ayuda/secciones.ts
- [X] T053 [P] Revisar que el asistente explique `DISPENSAR_FRACCION` y no sume fracciones en packages/assistant/src/tools/sustitucion.ts y packages/assistant/src/guiones/us2.ts
- [X] T054 Regenerar apps/api/openapi.json con `pnpm --filter @mmx/api openapi`
- [X] T055 Ejecutar `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:int` y `pnpm test:e2e`, y los recorridos de specs/031-fractional-variant-dispensing/quickstart.md, incluido el D (cajas igual que antes) (depende de todas las anteriores)

### Antes de publicar o activar en producción (necesitan a una persona)

- [ ] T056 Obtener la respuesta de la veterinaria responsable a los dos puntos de D-20 y ajustar la severidad en config/rules/receta-campos.v1.yaml
- [ ] T057 Comprobar en el entorno de pruebas que ZENRELIA 15 mg muestra sus dos formatos sin cambios en Siweb360 (SC-006) y que registrar una fracción lleva menos de 2 minutos (SC-004); anotar el resultado en specs/031-fractional-variant-dispensing/quickstart.md
- [ ] T058 Antes de publicar la primera entrega, comprobar en el ticket de una venta de prueba qué nombre lleva la fracción y sustituir el `it.todo` de T045 por un fixture sin datos personales en fixtures/siweb/; si no se distingue de la caja, identificarla por el movimiento de venta (R10) en packages/siweb/src/ventas.ts

---

## Dependencies & Execution Order

```text
Fase 1 ─▶ Fase 2 ─▶ US1 ─▶ US2 ─┐
                     │          ├─▶ publicar ─▶ Fase 7
                     ├─▶ US4 ───┘
                     └─▶ US3
```

- **US1** depende de la fase 2.
- **US2** depende de US1: usa la decisión y los formatos que esta devuelve.
- **US3** y **US4** dependen de la detección de US1 (T017) y son independientes entre sí.
- **Mismo fichero, nunca a la vez**: `dispensaciones.ts` (T032–T034, T037), `dispensacion.tsx` (T035, T036), `mapeo.ts` (T017, T018, T041), `resultado.tsx` (T025, T043), `fraccion.ts` (T012, T037, T047), `stock-siweb.test.ts` (T016, T040).

## Parallel Example

```text
Fase 2: T005 · T009 · T011
US1:    T014 · T015 · T016     después, T024 junto con T017 o T020
US2:    T028 · T029 · T030     después, T038 junto con T035
US4:    T045 · T046            en paralelo con US2
Fase 7: T049 · T050 · T051 · T052 · T053
```

## Implementation Strategy

1. **Primera entrega**: fases 1 a 4 y fase 6. US1 sola informa bien, pero no deja registrar; US2 sin US4 podría emparejar la
   venta de una fracción con una salida de caja.
2. **Segunda entrega**: US3. Los productos actuales llevan «Fraccionada» y se reconocen solos.
3. **Cierre**: la documentación de la fase 7 acompaña a cada entrega; T055 se repite en ambas. T058
   se hace antes de publicar la primera.

## Phase 8: Convergence

- [X] T059 Anotar `fraccionRechazada` en la auditoría de la evaluación solo si la línea tenía una fracción autorizada y disponible: hoy la pantalla de dispensación envía `sinFraccion` en toda sustitución y queda constancia de un rechazo que no ocurrió; corregir apps/api/src/servicios/recetas.ts con la misma condición que apps/api/src/servicios/sustituciones.ts y añadir el caso sin fracciones en apps/api/test/rutas-recetas-sustitucion.test.ts per FR-016 (contradicts)
- [X] T060 No decir «Sin stock en la farmacia» en la revisión cuando no se han podido leer las fracciones: `GET /api/stock/:cn/fefo` debe devolver el estado aunque no haya formatos (apps/api/src/rutas/medicamentos.ts) y apps/web/src/paginas/revision.tsx mostrar «No se han podido comprobar las fracciones en Siweb360», con su caso en apps/api/test/rutas-recetas-sustitucion.test.ts per Edge Case «Siweb360 no responde» (partial)
- [X] T061 Distinguir en pantalla «CIMAVet no autoriza fraccionar» de «No consta si CIMAVet autoriza fraccionar», que hoy comparten el texto de `FRACCION_NO_AUTORIZADA`, en packages/shared/src/i18n/defectos.es.json, packages/domain/src/decision.ts y packages/domain/src/fraccion.ts, con sus casos en packages/domain/test/decision.test.ts per US1/AC5 y contracts/ui-fracciones.md (partial)
- [X] T062 Añadir a apps/web/src/paginas/resultado.test.tsx los casos que pide T025 y no existen: formatos por separado, «Dispensar en fracción», «El propietario no quiere la fracción» y aviso de productos por clasificar per T025, Constitution II (partial)
- [X] T063 Mostrar cada error de la fracción junto a su campo y asociarlo a él para lectores de pantalla (`aria-invalid`, `aria-describedby`), en lugar de solo la lista «Falta: …» y un mensaje general, en apps/web/src/componentes/fraccion.tsx per T035 (partial)
- [X] T064 Corregir los comentarios de packages/domain/src/fraccion.ts que aún dicen que DUDA-10 está resuelta y que solo se admiten múltiplos de la fracción autorizada per FR-009, Constitution IV (contradicts)
- [X] T065 Retirar los ficheros temporales de comprobación apps/web/pw-tmp.config.ts, apps/web/e2e/tmp-movil-telefono.spec.ts y apps/web/e2e/tmp-movil-foto-sin-red.spec.ts al terminar T055 per plan: Project Structure (unrequested)

## Phase 9: Convergence

- [X] T066 Dejar de usar como caja un producto dudoso cuya relación se guardó sola (`metodo` distinto de `manual`) hasta que una persona lo indique, retirando la relación con su `audit_event`, en packages/siweb/src/mapeo.ts, con su caso en packages/siweb/test/siweb.test.ts per FR-018 (partial)
- [X] T067 Corregir en docs/adr/0024-productos-de-fraccion-en-tabla-aparte.md las vías por las que se guarda una caja y explicar en packages/shared/src/ayuda/secciones.ts cómo indicar si un producto es la caja o una fracción per T051, T052 (partial)

## Phase 10: Convergence

Origen: revisión de Ponytail del cambio completo.

- [X] T068 No ofrecer en un código nacional el producto que una persona asignó a otro, aunque su SKU o nombre lleve el primero, en packages/siweb/src/mapeo.ts, con su caso en packages/siweb/test/siweb.test.ts per FR-006, FR-019 (contradicts)
- [X] T069 Retirar una fracción automática solo si nadie la ha clasificado a mano desde la lectura, y auditar solo lo retirado, en packages/siweb/src/mapeo.ts, con su caso en packages/siweb/test/siweb.test.ts per FR-019 (partial)
- [X] T070 Actualizar el nombre y el SKU guardados de un producto indicado a mano cuando cambien en Siweb360, en packages/siweb/src/mapeo.ts, con su caso en packages/siweb/test/siweb.test.ts per FR-021 (partial)
- [X] T071 Quitar `formatos[]` de `GET /api/admin/mapeo-siweb`, que nadie consume, en apps/api/src/rutas/admin.ts y contracts/api-fracciones.md per plan: apps/api rutas/admin (unrequested)
