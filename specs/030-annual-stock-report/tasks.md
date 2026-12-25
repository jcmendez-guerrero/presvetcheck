---
description: 'Lista de tareas de 030 — Informe anual de existencias'
---

# Tasks: Informe anual de existencias de medicamentos veterinarios

**Input**: documentos de `specs/030-annual-stock-report/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/api.md](contracts/api.md), [contracts/ui.md](contracts/ui.md), [quickstart.md](quickstart.md)

**Tests**: incluidos. Los exigen la constitución (II. Testing discipline) y `AGENTS.md`. Cada prueba se escribe antes que su código y
debe fallar primero. Los datos son siempre inventados y nunca se llama a servicios reales.

**Organization**: tareas agrupadas por historia. US1 y US2 van en el primer PR; US3, en el segundo.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: puede hacerse en paralelo (otros ficheros y sin depender de tareas sin terminar)
- **[Story]**: US1, US2 o US3 de spec.md
- Las rutas parten de la raíz del repositorio. R1 a R14 remiten a [research.md](research.md).

---

## Phase 1: Setup

**Purpose**: partir del código que usa el plan.

- [X] T001 Llevar la rama a `origin/main` y comprobar que existen `salidasAnalisis()` en `packages/reports/src/datos.ts`, `dispensacionVigente` en `packages/db/src/schema/`, `ROLES.analisis` en `apps/api/src/plugins/auth.ts` y el menú de `apps/web/src/componentes/sidebar.tsx`; ejecutar `pnpm i` y dejar en verde `pnpm lint && pnpm typecheck && pnpm test` antes de cambiar nada
- [X] T002 [P] Añadir a `docs/glosario.md` los términos de «Accesibilidad y textos» de contracts/ui.md (FR-033)

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: tablas, tipos y cálculo compartidos. Ninguna historia empieza antes de terminar esta fase.

- [X] T003 Escribir `docs/adr/00NN-informe-anual-versiones-definitivas.md` (siguiente número libre): copia completa de solo inserción, versiones, huella y borrado a los 5 años; añadirlo a `docs/adr/README.md` (R9)
- [X] T004 Escribir pruebas que fallen en `packages/db/test/postgres.int.test.ts`: `informe_anual` rechaza modificar, borrar y vaciar, también con el rol `mmx_app`; `mmx_purgar_informes_anuales` conserva el informe de 2026 el 31 de diciembre de 2031, lo borra con su preparación y sus líneas desde el 1 de enero de 2032 y nunca borra antes de 5 años; ese rol puede leer e insertar en ella y editar `informe_anual_preparacion`, `informe_anual_linea` y `establecimiento`; las retiradas y justificaciones existentes conservan sus datos tras migrar
- [X] T005 Crear `packages/db/migrations/00NN_informe_anual.sql` (siguiente número libre en `main` y en los PR abiertos) y su entrada en `packages/db/migrations/meta/_journal.json`: las 4 tablas y las 2 columnas de data-model.md, con sus `CHECK`, claves únicas, trigger `mmx_append_only` y permisos, y la función `mmx_purgar_informes_anuales(limite)` con el patrón de `packages/db/migrations/0027_purga_retiradas.sql`, conservando en el trigger las reglas de las demás tablas; sin datos del establecimiento (FR-004, FR-027, FR-030)
- [X] T006 Crear `packages/db/src/schema/informe-anual.ts`, exportarlo en `packages/db/src/schema/index.ts`, y añadir `dispensadaEl` a `packages/db/src/schema/infra.ts` y `devueltoPorCliente` a `packages/db/src/schema/retiradas.ts`; T004 pasa
- [X] T007 [P] Crear `packages/shared/src/schemas/informe-anual.ts` con los esquemas zod y tipos de `CalculoInformeAnual`, avisos, `InformeAnual`, `LineaInforme`, `VersionInformeAnual` y los cuerpos de contracts/api.md, más los textos en español de los avisos; exportarlo en `packages/shared/src/index.ts`
- [X] T008 [P] Añadir los códigos de error de contracts/api.md a `packages/shared/src/errors.ts`, su texto a `packages/shared/src/i18n/errores.es.json` y su código HTTP a `apps/api/src/plugins/errores.ts`; `packages/shared/test/rules-and-i18n.test.ts` pasa
- [X] T009 Escribir pruebas que fallen (`it.each`) en `packages/domain/test/informe-anual.test.ts`: cada fila de «Reglas» y cada aviso calculable de data-model.md; caso de US1 (0, 150, 50, 100 y 11 no conformes); todo a 0 sin movimientos; fracciones con y sin serie, y caja abierta el año anterior (1 entrega, 0 cajas); textos «1 caja 20 comprimidos» → 1, «2 envases» → 2, y «10 comprimidos», «4 jeringas», «10 sobres» y «1 vial» → 1; los 4 casos de devolución de R5; retirada anulada el mismo año (0) y el siguiente (resta en el segundo); total negativo sin corregir; movimientos del 31 de diciembre y del 1 de enero
- [X] T010 Implementar en `packages/domain/src/informe-anual.ts` `calcularInformeAnual()`, `saldoLote()`, `ajusteCierre()` y la constante con la versión de los criterios, sin reloj ni E/S; exportarlos en `packages/domain/src/index.ts`; T009 pasa (R1, R3, R4, R5; FR-005, FR-007 a FR-014, FR-034)
- [X] T011 Escribir pruebas que fallen en `packages/reports/test/registros.int.test.ts`: las cifras de un año coinciden con las sumas de `entradas()`, `salidas()`, `altas()` y `bajas()`, comparando las entregas fraccionadas por cajas y las cantidades en texto por los envases que indican; las entregas fraccionadas coinciden con las vigentes del registro; no cuentan importaciones anuladas, justificaciones sustituidas ni movimientos vinculados o sin confirmar; una entrega de enero con fecha original de diciembre cuenta en diciembre; el filtro por medicamento; ningún resultado contiene datos de un propietario inventado (SC-002, SC-006, SC-008)
- [X] T012 En `packages/reports/src/analisis.ts` añadir a `SalidaAnalisis` lote, serie y cantidad en texto; en `packages/reports/src/entradas.ts`, a bajas y altas el código del motivo, `devueltoPorCliente` y la dispensación devuelta; rellenarlos en `packages/reports/src/datos.ts` y añadir a `salidasAnalisis()` el filtro opcional por medicamento; `packages/reports/test/analisis.test.ts` y `packages/reports/test/exportaciones.test.ts` pasan con las mismas cifras y columnas
- [X] T013 Implementar `movimientosInformeAnual(desde, hasta, filtro?)` en `packages/reports/src/datos.ts`, que devuelve los movimientos del periodo y, aparte, las cajas fraccionadas abiertas antes con las series del periodo; T011 pasa (R2, R3)
- [X] T014 [P] Añadir `ROLES.informeAnual` (veterinaria responsable y administración) a `apps/api/src/plugins/auth.ts` (FR-002, R13)

**Checkpoint**: `pnpm typecheck && pnpm test && pnpm test:int` en verde; registros y exportaciones actuales sin cambios.

---

## Phase 3: User Story 1 - Generar el informe del año con el modelo del garante (Priority: P1) 🎯 MVP

**Goal**: ver e imprimir el documento del garante, con sus cifras ya calculadas y la marca «Borrador».

**Independent Test**: con los datos de la spec (150 entradas, 40 dispensadas con 1 devuelta, 3 caducadas, 2 rotas, 1 por alerta y 4 a
proveedor), el documento muestra 0, 150, 50, 100 y 11 no conformes (quickstart 1 a 4 y 9).

### Tests for User Story 1

- [X] T015 [P] [US1] Escribir pruebas que fallen en un nuevo `apps/api/test/informe-anual.test.ts`: 401 sin usuario y 403 con rol de empleado; año futuro o que no tenga 4 cifras → 400; cifras del caso de la spec; `GET` no crea filas; existencias iniciales 0, y cambiarlas exige motivo y queda en la auditoría; datos del establecimiento guardados y auditados sin sus valores; avisos de registros incompletos, movimientos sin confirmar y movimientos no leídos; respuesta con `Cache-Control: no-store` y sin datos de un propietario inventado
- [X] T016 [P] [US1] Escribir pruebas que fallen en `packages/siweb/test/conciliacion-movimientos.test.ts` y `apps/api/test/stock-siweb.test.ts` para la devolución de cliente: exige `errorDispensacion` y una dispensación o una fecha; rechaza otro medicamento, una fecha posterior a la devolución y más unidades que las entregadas, sumando devoluciones anteriores (1 si fue fraccionada); la lista de dispensaciones incluye las anuladas y no lleva datos del titular
- [X] T017 [P] [US1] Escribir pruebas que fallen en `apps/api/test/retiradas.test.ts` y `packages/reports/test/importar.test.ts` para `devueltoPorCliente`: por defecto `false`; se rechaza sin unidades devueltas de ese medicamento y lote pendientes de retirar; se admite al importar con una columna opcional; los ficheros sin esa columna siguen funcionando
- [X] T018 [P] [US1] Escribir la prueba de extremo a extremo que falle en un nuevo `apps/web/e2e/informe-anual.spec.ts`: menú visible solo para los roles permitidos, apartados del documento en orden, «BORRADOR», 0 en categorías vacías, salidas fraccionadas con su nota y, al imprimir, solo el documento

### Implementation for User Story 1

- [X] T019 [US1] Implementar la devolución de cliente en `packages/shared/src/schemas/` (donde está `JustificarMovimientoBody`), `packages/siweb/src/conciliacion-movimientos.ts` (validación y guardado con bloqueo de la dispensación) y `apps/api/src/rutas/operativa.ts` (`GET /api/movimientos-siweb/:id/dispensaciones`); T016 pasa (FR-014, R5)
- [X] T020 [US1] Añadir `devueltoPorCliente` al cuerpo de una retirada en `packages/shared/src/schemas/`, a `apps/api/src/servicios/retiradas.ts` (comprobación dentro de la transacción), `packages/reports/src/importar.ts` y `apps/api/src/servicios/importaciones.ts`; T017 pasa (FR-014)
- [X] T021 [US1] Crear `apps/api/src/servicios/informe-anual.ts` con la lectura del informe: cálculo, existencias iniciales (0 o el valor escrito), establecimiento, avisos (R14) y movimientos sin confirmar; y los cambios de existencias iniciales y establecimiento, con auditoría (FR-001, FR-004, FR-006, FR-025, FR-032)
- [X] T022 [US1] Crear `apps/api/src/rutas/informe-anual.ts` con `GET /:anio`, `PATCH /:anio` y `PUT /establecimiento`, y registrarla en `apps/api/src/app.ts`; T015 pasa
- [X] T023 [P] [US1] Crear `apps/web/src/componentes/documento-informe-anual.tsx` con los 8 apartados de contracts/ui.md, con los «Textos fijos» de `specs/030-annual-stock-report/contracts/ui.md`, **sin nombre, NIF ni dirección reales**; marca «BORRADOR» en cada página, A4 y saltos de página correctos (FR-003, FR-031, FR-034)
- [X] T024 [US1] Crear `apps/web/src/paginas/informe-anual.tsx` con año, estado, avisos, paso 1 y vista del documento con «Imprimir o guardar en PDF»; solo en pantalla, robo o pérdida, otros motivos y revisiones; ruta en `apps/web/src/main.tsx` (FR-013)
- [X] T025 [US1] Añadir la entrada de menú en `apps/web/src/componentes/sidebar.tsx`, la del buscador en `apps/web/src/componentes/comando-buscar.tsx` y el enlace en `apps/web/src/paginas/registros.tsx`, con sus roles; T018 pasa
- [X] T026 [US1] Mover `MovimientosSinJustificar` de `apps/web/src/paginas/pendientes.tsx` a un nuevo `apps/web/src/componentes/movimientos-siweb.tsx`, con filtro opcional por año, y añadirle la confirmación de error de dispensación y la elección de la dispensación o su fecha; «Pendientes» se ve igual que antes
- [X] T027 [US1] Añadir a `NuevaRetirada` en `apps/web/src/paginas/retiradas.tsx` la casilla «Lo devolvió un cliente» con su ayuda, y ampliar `apps/web/e2e/retiradas.spec.ts`

**Checkpoint**: el borrador del informe se genera e imprime con las cifras correctas, sin depender de US2.

---

## Phase 4: User Story 2 - Confirmar las existencias por lote antes del informe (Priority: P1)

**Goal**: una persona confirma cada lote y justifica lo que no coincide; el documento dice si hay diferencias.

**Independent Test**: con A = 5 y B = 10 en Siweb360, confirmar B y escribir 3 en A exige un motivo; las existencias quedan en 13
(quickstart 5 a 7).

### Tests for User Story 2

- [X] T028 [P] [US2] Escribir pruebas que fallen en un nuevo `packages/siweb/test/inventario.test.ts`, con MSW y respuestas derivadas de `fixtures/siweb/`: usa `on_hand`; suma ubicaciones del mismo lote; ignora otros almacenes; líneas sin relacionar, sin lote, sin caducidad, negativas e ilimitadas; los ilimitados sin relacionar se dejan fuera y se devuelve cuántos son; varias páginas; con 5xx, tiempo agotado o respuesta no válida falla entera y no devuelve una lista parcial
- [X] T029 [P] [US2] Escribir pruebas que fallen en `packages/domain/test/informe-anual.test.ts` para las líneas: motivo obligatorio en los casos de data-model.md; ajuste de 8 a 10; una venta de enero no obliga a revisar y una bajada sin registro sí; diferencia 0, −2 y +2; explicación propuesta a partir de los motivos
- [X] T030 [P] [US2] Escribir pruebas que fallen en `apps/api/test/informe-anual.test.ts`: la lista responde 202 y no se duplica; un fallo conserva la lista y lo confirmado; una lectura de más de 15 minutos se da por abandonada; actualizar no toca lo confirmado; lote con saldo que no está en Siweb360 → línea con 0; lote manual que aparece después → una sola línea; «no es medicamento» no suma; terminar se rechaza con el año abierto, con la lista anterior al 1 de enero, y con líneas pendientes o por revisar; terminada no admite cambios hasta reabrir; auditoría; ni los registros ni la cola de envíos a Siweb360 cambian (FR-032)
- [X] T031 [P] [US2] Ampliar `apps/web/e2e/informe-anual.spec.ts`: traer la lista, confirmar, justificar, añadir un lote, salir y volver sin perder nada, ver el aviso de no contar cajas empezadas ni envases devueltos, confirmar un movimiento de Siweb360 con el rol de administración, y ver «EXISTEN» y «NO EXISTEN DIFERENCIAS»

### Implementation for User Story 2

- [X] T032 [US2] Implementar `leerInventario()` en `packages/siweb/src/inventario.ts`, solo lectura, y exportarlo en `packages/siweb/src/index.ts`; T028 pasa (FR-015, R6)
- [X] T033 [US2] Añadir la lectura del inventario a `apps/api/src/deps.ts` y `apps/api/src/crear-deps.ts`: real con Siweb360 y de demostración con `fixtures/siweb/demo-stock.json`, imposible en producción; adaptar `apps/api/test/entorno.ts`
- [X] T034 [US2] Implementar en `packages/domain/src/informe-anual.ts` el estado de cada línea, la exigencia de motivo, la diferencia y la explicación propuesta; T029 pasa (FR-018, FR-021 a FR-024, R8)
- [X] T035 [US2] Implementar en `apps/api/src/servicios/informe-anual.ts` la lectura en segundo plano, guardada en una sola transacción, con saldos y ajuste por lote (FR-016, FR-020, R7)
- [X] T036 [US2] Implementar en `apps/api/src/servicios/informe-anual.ts` confirmar, añadir y quitar líneas, terminar, reabrir y guardar la explicación, con auditoría; añadir confirmación y diferencia a la lectura del informe (FR-017 a FR-024, FR-029)
- [X] T037 [US2] Añadir a `apps/api/src/rutas/informe-anual.ts` los endpoints de lista, líneas, terminar y reabrir; T030 pasa
- [X] T038 [US2] Crear `apps/web/src/componentes/confirmar-existencias.tsx` con la tabla, los filtros y las acciones de contracts/ui.md: sin botón para confirmar todas, con la explicación del ajuste, el aviso de no contar cajas empezadas ni envases devueltos, el número de productos ilimitados omitidos, los movimientos sin confirmar junto a su lote con `apps/web/src/componentes/movimientos-siweb.tsx` para los dos roles, el aviso de no conformes con su enlace y «No escribas nombres ni datos de clientes» (FR-017, FR-019, FR-024)
- [X] T039 [US2] Integrar en `apps/web/src/paginas/informe-anual.tsx` los pasos 2 y 3 y en `apps/web/src/componentes/documento-informe-anual.tsx` el resultado y la explicación, o «Existencias sin confirmar»; T031 pasa
- [X] T040 [US2] Regenerar `apps/api/openapi.json` con `pnpm --filter @mmx/api openapi`, actualizar en `SPEC.md` los apartados 6 a 9 y añadir «Informe anual» a la ayuda en `packages/shared/src/ayuda/`

**Checkpoint**: borrador completo con diferencias. `pnpm lint && pnpm typecheck && pnpm test && pnpm test:int` en verde. **Primer PR.**

---

## Phase 5: User Story 3 - Guardar el informe definitivo y continuar el año siguiente (Priority: P2)

**Goal**: el informe firmado no cambia y sus existencias pasan al año siguiente.

**Independent Test**: dar por definitivo un año y registrar después un movimiento de ese año no cambia lo guardado, y el siguiente
propone las existencias confirmadas (quickstart 8).

### Tests for User Story 3

- [X] T041 [P] [US3] Escribir pruebas que fallen en `apps/api/test/informe-anual.test.ts`: se rechaza si falta cualquiera de los datos de FR-026 o si la huella ha cambiado; dos peticiones a la vez crean una sola versión 1; un movimiento posterior no cambia la versión y aparece en `cambiosDesdeDefinitivo`; corregir exige motivo, crea la versión 2 y conserva la 1; existencias iniciales desde la última versión del año anterior; `falta` si hay un hueco; avisos de año anterior sin cerrar y de año siguiente definitivo; no se compara desde el 1 de enero del quinto año siguiente
- [X] T042 [P] [US3] Ampliar `apps/web/e2e/informe-anual.spec.ts`: dar por definitivo, documento sin «BORRADOR», abrir una versión anterior y corregir con motivo
- [X] T043 [P] [US3] Escribir en `apps/worker/test/jobs.test.ts` la prueba que falle de que `retention-sweep` borra los informes de años terminados hace más de 5, con su preparación y sus líneas, y conserva los demás y los datos del establecimiento (FR-030)

### Implementation for User Story 3

- [X] T044 [US3] Implementar en `apps/api/src/servicios/informe-anual.ts` lo que falta para el definitivo, la huella, el guardado con bloqueo por año, las correcciones, la lectura de versiones y la comparación con los registros actuales (FR-026 a FR-029)
- [X] T045 [US3] Implementar en `apps/api/src/servicios/informe-anual.ts` las existencias iniciales del año anterior y sus avisos (FR-006, R10)
- [X] T046 [US3] Añadir `POST /:anio/definitivo` y `GET /:anio/versiones/:version` a `apps/api/src/rutas/informe-anual.ts`; T041 pasa
- [X] T047 [US3] Añadir a `apps/web/src/paginas/informe-anual.tsx` el diálogo de definitivo, las versiones, la corrección y los avisos de cambios, y a `apps/web/src/componentes/documento-informe-anual.tsx` los datos de la versión; una versión guardada se muestra solo con su copia; T042 pasa (SC-004)
- [X] T048 [P] [US3] Llamar a `mmx_purgar_informes_anuales` desde `apps/worker/src/jobs/retencion.ts` y añadir los informes al resultado y al comentario del trabajo; T043 pasa (FR-030)

**Checkpoint**: las tres historias funcionan.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T049 [P] Medir en `packages/reports/test/registros.int.test.ts` la lectura y el cálculo de un año con 50.000 movimientos en menos de 3 s
- [X] T050 [P] Añadir la página a las pruebas de contraste y foco de `apps/web/e2e/contraste-wcag.spec.ts` y `apps/web/e2e/foco-visible.spec.ts`
- [X] T051 Regenerar `apps/api/openapi.json` y completar `SPEC.md` y la ayuda en `packages/shared/src/ayuda/` con las versiones definitivas y su borrado a los 5 años (`SPEC.md` §9.2)
- [X] T052 Buscar en todo el cambio (`git diff origin/main`, incluidos `fixtures/` y las capturas) datos reales del establecimiento, NIF y datos personales, y comprobar que no llegan a logs: el repositorio es público
- [ ] T053 Ejecutar `pnpm lint && pnpm typecheck && pnpm test && pnpm test:int` y las pruebas de `apps/web/e2e/`, y recorrer `specs/030-annual-stock-report/quickstart.md`, incluida la impresión en Chrome y Safari. **Segundo PR**
- [ ] T054 Con una persona: enseñar un borrador al garante y, con Siweb360 real y solo lectura, medir la lista y comparar 5 lotes; medir que, con las existencias confirmadas, el informe queda listo para firmar en menos de 5 minutos (SC-001); anotar el resultado, sin datos reales, en `specs/030-annual-stock-report/quickstart.md`

---

## Dependencies & Execution Order

```text
Setup (T001–T002) → Foundational (T003–T014) → US1 (T015–T027) → US2 (T028–T040) → US3 (T041–T048) → Polish
```

- **Foundational**: T003 → T004 → T005 → T006; T007 → T009 → T010; T006 y T010 → T011 → T012 → T013.
- **US1**: T019 antes que T020 y T026, porque la retirada comprueba las devoluciones; T020 antes que T027; T021 → T022 → T024 → T025.
- **US2**: usa la página, la ruta y el servicio de US1. Su lectura (T028, T032, T033) y sus reglas (T029, T034) pueden empezar al
  terminar Foundational. T035 → T036 → T037 → T038 → T039.
- **US3**: necesita la confirmación terminada de US2. T044 → T045 → T046 → T047; T043 → T048.
- `apps/api/src/servicios/informe-anual.ts` y `apps/web/src/paginas/informe-anual.tsx` se tocan en las tres historias: un solo autor
  cada vez.

## Parallel Opportunities

```text
Foundational: T007, T008 y T014, junto a T004–T006
US1:          T015, T016, T017 y T018 (pruebas); T023 junto a T019–T022
US2:          T028, T029, T030 y T031 (pruebas); T032–T033 junto a T034
US3:          T041, T042 y T043 (pruebas); T048 junto a T044–T047
Polish:       T049 y T050
```

## Implementation Strategy

1. **MVP**: Setup, Foundational y US1. Da un borrador imprimible para enseñar al garante antes de seguir.
2. **Primer PR**: MVP y US2.
3. **Segundo PR**: US3 y Polish. Sin él no se puede firmar un informe definitivo (FR-026).

## Notes

- Una tarea termina cuando pasan sus pruebas y `pnpm lint && pnpm typecheck && pnpm test`.
- Commits en formato Conventional Commits, por ejemplo `feat(030): …`.
- Ninguna tarea escribe en Siweb360 ni modifica registros existentes.

## Phase 7: Convergence

- [X] T055 Pedir que se revise la explicación si la diferencia ha cambiado desde que se guardó: en `apps/api/src/servicios/informe-anual.ts` una explicación escrita para otra diferencia no vale para dar por definitivo (`EXPLICACION` en `faltaParaDefinitivo`), y en `apps/web/src/paginas/informe-anual.tsx` se avisa y se ofrece la propuesta nueva sin borrar lo escrito; con prueba en `apps/api/test/informe-anual.test.ts` (guardar con −2, reabrir, terminar con −5 → falta la explicación) per FR-024, US2/AC7 (partial)
- [X] T056 Mostrar en cada línea confirmada de `apps/web/src/componentes/confirmar-existencias.tsx` quién la confirmó y cuándo (`confirmadaPor` y `confirmadaAt`, que la API ya devuelve), y comprobarlo en `apps/web/e2e/informe-anual.spec.ts` per FR-020 (partial)
- [X] T057 Enlazar el aviso `MOVIMIENTOS_SIN_CONFIRMAR` de `apps/web/src/paginas/informe-anual.tsx` con el apartado `#movimientos-sin-confirmar` de la misma página per contracts/ui.md: «Avisos» (partial)

## Phase 8: Convergence

- [X] T058 Rechazar en `confirmar()` de `apps/api/src/servicios/informe-anual.ts` `noEsMedicamento` si el producto está relacionado con un medicamento (solo vale con el aviso `SIN_RELACIONAR`), con prueba en `apps/api/test/informe-anual.test.ts`: en una línea de Siweb360 relacionada devuelve 400 y las existencias no cambian per FR-018, SC-007 (partial)
- [X] T059 Marcar «Por revisar» en `estadoLinea()` de `packages/domain/src/informe-anual.ts` una línea confirmada como «No es un medicamento» cuyo producto se ha relacionado después con uno, con caso en `packages/domain/test/informe-anual.test.ts` y prueba en `apps/api/test/informe-anual.test.ts` (relacionar, actualizar la lista → no se puede terminar sin revisarla); actualizar «Estado de la línea» en `specs/030-annual-stock-report/data-model.md` per FR-005, SC-007 (partial)
- [X] T060 Guardar con la explicación la diferencia que veía la persona, no la que calcula el servidor al guardar: enviarla en `PATCH /:anio` desde `apps/web/src/paginas/informe-anual.tsx`, validarla en `packages/shared/src/schemas/informe-anual.ts`, guardarla en `preparar()` de `apps/api/src/servicios/informe-anual.ts` sin calcular el informe dos veces, y actualizar `contracts/api.md` y `apps/api/openapi.json`; con prueba en `apps/api/test/informe-anual.test.ts` (otra persona cambia la diferencia antes de guardar → sigue faltando `EXPLICACION`) per FR-024 (partial)
- [X] T061 Rellenar «Existencias iniciales» con el valor que devuelve la API al pulsar «Quitar el cambio» en `apps/web/src/paginas/informe-anual.tsx`, en lugar de 0, y comprobarlo en `apps/web/e2e/informe-anual.spec.ts` con un valor propuesto del año anterior distinto de 0 per FR-006 (partial)
- [X] T062 Poner un máximo de 1.000.000 a `unidades` en `packages/shared/src/schemas/informe-anual.ts`, como en las existencias iniciales, y regenerar `apps/api/openapi.json`; con prueba en `apps/api/test/informe-anual.test.ts`: un código de barras en ese campo devuelve 400, no 500 per contracts/api.md: `VALIDACION` (partial)

## Phase 9: Convergence

- [X] T063 Avisar en `apps/web/src/componentes/confirmar-existencias.tsx`, en la línea y en el diálogo, cuando las unidades a 31 de diciembre de un lote salen negativas, y decir por qué puede ser (falta registrar una salida posterior o el resto está en otra línea del mismo lote), y comprobarlo en `apps/web/e2e/informe-anual.spec.ts`; añadirlo a `specs/030-annual-stock-report/contracts/ui.md` per FR-021, «Edge Cases: cifra negativa» (partial)
