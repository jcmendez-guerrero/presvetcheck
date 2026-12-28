# Tasks: Vincular los movimientos de Siweb360 a las salidas importadas

**Input**: Design documents from `/specs/035-link-imported-exits/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/api.md](./contracts/api.md), [quickstart.md](./quickstart.md)

**Tests**: incluidos; los exige la constitución (principio II). En cada historia se escriben antes y deben fallar.

**Organization**: por historia de usuario. Sin fase de preparación: no hay dependencias ni configuración nuevas.

## Phase 1: Foundational (bloquea US1 y US3)

**Purpose**: que la base de datos y el contrato admitan el vínculo

- [x] T001 Crear `packages/db/migrations/0034_vinculo_salida_importada.sql` y su entrada en `packages/db/migrations/meta/_journal.json`: columna `salida_importada_id uuid` sin clave foránea, índice y `movimiento_justificacion_tipo_check` con las reglas de 0024 más `VINCULO_SALIDA_IMPORTADA` (data-model.md)
- [x] T002 Añadir `salidaImportadaId` y el tipo nuevo al comentario de `movimientoJustificacion` en `packages/db/src/schema/infra.ts`
- [x] T003 [P] Mover `envasesImportados` de `packages/reports/src/datos.ts` a `packages/db/src/schema/importacion.ts`, exportarla e importarla en `datos.ts`, sin cambiar la expresión (R5)
- [x] T004 [P] Añadir la variante `VINCULO_SALIDA_IMPORTADA` (`salidaImportadaId` uuid, `nota`) a `JustificarMovimientoBody` en `packages/shared/src/schemas/stock-siweb.ts`

**Checkpoint**: `pnpm typecheck` y los tests existentes pasan

---

## Phase 2: User Story 1 - Vincular a una salida importada (Priority: P1) 🎯 MVP

**Goal**: ofrecer las salidas importadas del mismo medicamento y día, y guardar el vínculo

**Independent Test**: importar una salida, vincular el movimiento de ese día y comprobar que deja la lista sin crear una
baja

### Tests

- [x] T005 [US1] En `packages/siweb/test/conciliacion-movimientos.test.ts`, con `conRolApp`: se ofrece con fecha, lote y unidades y sin más campos que los del contrato; código de 7 cifras frente a 6; no se ofrece de otro día (con un movimiento cerca de medianoche en Madrid), de otro medicamento, sin código, de una importación anulada ni con unidades insuficientes; 2 unidades admiten dos movimientos de 1 y no un tercero; una cantidad en texto o vacía admite uno solo; volver a justificar el mismo movimiento no cuenta sus propias unidades
- [x] T006 [P] [US1] En `apps/api/test/stock-siweb.test.ts`: `GET candidatos` y `POST justificar` según `contracts/api.md` (200, 400 y 409), auditoría escrita, y registro de bajas y registro de salidas idénticos antes y después del vínculo
- [x] T007 [P] [US1] En `packages/siweb/test/justificar.int.test.ts`: dos movimientos a la vez sobre una salida importada de 1 unidad; uno se guarda y el otro recibe `CONFLICTO`
- [x] T008 [P] [US1] Crear `apps/web/e2e/movimientos-siweb.spec.ts` con la API simulada: la salida importada aparece con «· importado», una cantidad en texto se ve tal cual, una vacía como «cantidad sin indicar», y al guardar se envía el cuerpo del contrato

### Implementation

- [x] T009 [US1] En `packages/siweb/src/conciliacion-movimientos.ts`, añadir a `candidatosVinculo` las salidas importadas con las reglas de `data-model.md`, seleccionando solo id, fecha, nombre, lote, envases y cantidad en texto; ampliar `CandidatoVinculo` (`unidades` admite nulo, `unidadesTexto`)
- [x] T010 [US1] En `justificarMovimiento` del mismo fichero: bloqueo consultivo sobre la salida importada antes de leer las candidatas (R6), guardar `salidaImportadaId` y un mensaje de `CONFLICTO` que nombre la falta de unidades
- [x] T011 [US1] En `apps/web/src/componentes/movimientos-siweb.tsx`: tipo nuevo en `CandidatoVinculo`, cuerpo de la petición, «· importado» y `unidadesTexto`, o «cantidad sin indicar» si también es nulo, en el texto de la opción
- [x] T012 [P] [US1] Actualizar el resumen del endpoint de candidatos en `apps/api/src/rutas/operativa.ts`

**Checkpoint**: US1 funciona y se puede publicar junto con US3

---

## Phase 3: User Story 2 - Vincular a una entrega registrada después (Priority: P1)

**Goal**: buscar las dispensaciones por su día de entrega

**Independent Test**: registrar hoy una entrega de otro día y vincularla a la salida de aquel día

### Tests

- [x] T013 [US2] En `apps/api/test/stock-siweb.test.ts`: una dispensación con `fechaOriginal` se ofrece y se vincula el día de entrega, con esa fecha; no se ofrece el día del registro; se ofrece aunque uno de los códigos nacionales tenga 6 cifras y el otro 7; las normales siguen igual, incluido el cambio de día en Madrid

### Implementation

- [x] T014 [US2] En `candidatosVinculo` de `packages/siweb/src/conciliacion-movimientos.ts`: filtrar por el día de entrega (R7) y por los 6 primeros dígitos (R8), y devolver `fechaOriginal` si existe; compartir la expresión del día con `dispensacionesDevolucion`

**Checkpoint**: US2 funciona sin depender de la migración

---

## Phase 4: User Story 3 - Anular una importación equivocada (Priority: P2)

**Goal**: que los movimientos vinculados vuelvan a Pendientes

**Independent Test**: vincular, anular la importación y vincular a la salida del fichero corregido

### Tests

- [x] T015 [US3] En `packages/siweb/test/conciliacion-movimientos.test.ts`: tras anular, el movimiento vuelve a `sin_justificar` y el vínculo se conserva; el vínculo siguiente lleva `sustituyeA` con el anterior; si el trabajo nocturno lo empareja, también, y queda una sola justificación vigente. En `apps/api/test/informe-anual.test.ts`: el aviso `MOVIMIENTOS_SIN_CONFIRMAR` deja de contar el movimiento al vincularlo y vuelve a contarlo al anular la importación
- [x] T016 [P] [US3] En `apps/worker/test/jobs.test.ts`: `retention-sweep` borra una salida importada de más de 5 años con un vínculo, y su movimiento sigue justificado

### Implementation

- [x] T017 [US3] En `packages/siweb/src/conciliacion-movimientos.ts`: `justificacionesVigentes` descarta los vínculos de importaciones anuladas (R3); `justificarMovimiento` y `conciliarMovimientosDia` enlazan `sustituyeA` con la última fila de la cadena (R4)
- [x] T018 [P] [US3] En `apps/web/src/paginas/registros.tsx`: al anular una importación, invalidar también `movimientos-siweb`, `pendientes` e `informe-anual`

**Checkpoint**: las tres historias funcionan

---

## Phase 5: Polish

- [x] T019 [P] En `packages/shared/src/ayuda/secciones.ts`, sección `importar`: cómo vincular una salida importada desde Pendientes, que un motivo la contaría dos veces y que anular la importación devuelve sus movimientos a Pendientes
- [x] T020 [P] Actualizar «Justificación de movimiento» en `docs/glosario.md` y el modelo de datos en `SPEC.md` §6
- [x] T021 Ejecutar `pnpm lint && pnpm typecheck && pnpm test`, `pnpm --filter @mmx/siweb test:int` y `pnpm --filter @mmx/web test:e2e`, y recorrer `specs/035-link-imported-exits/quickstart.md`

---

## Dependencies & Execution Order

- T001 → T002. T003 y T004 son independientes.
- **US1** depende de la fase 1: T005 a T008 → T009 → T010 → T011.
- **US2** no depende de ninguna otra. Comparte fichero con US1 y US3: no a la vez.
- **US3** depende de US1: T015 y T016 → T017.
- T021, al final.

### Parallel Opportunities

- Fase 1: T003 y T004.
- US1: T006, T007 y T008 a la vez; T012 con cualquiera.
- US3: T016 y T018.
- Final: T019 y T020.

## Implementation Strategy

1. **MVP**: fase 1 y US1. No publicar US1 sin US3: anular una importación dejaría cerrados movimientos sin salida.
2. **US2** es un cambio de una consulta y puede ir antes si urge.
3. Un solo PR con las tres historias.

## Phase 6: Convergence

- [x] T022 Dejar una sola expresión del día de entrega: mover `diaRegistro` de `packages/reports/src/datos.ts` a `packages/db/src/schema/recetas.ts` y usarla también en `packages/siweb/src/conciliacion-movimientos.ts` en lugar de `diaEntrega` per plan: R7 (partial)
- [x] T023 Mover `cn6` de `packages/reports/src/datos.ts` a `packages/db`, usarla en las tres comparaciones de `packages/siweb/src/conciliacion-movimientos.ts` y quitar el caso de código nulo que no puede darse per plan: R8 (partial)
