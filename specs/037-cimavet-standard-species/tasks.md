# Tasks: Especies de destino según el estándar de CIMAVet

**Input**: Design documents from `/specs/037-cimavet-standard-species/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/api.md](./contracts/api.md), [quickstart.md](./quickstart.md)

**Tests**: incluidos; los exige la constitución (principio II). En cada historia se escriben antes y deben fallar.

**Organization**: por historia de usuario. Sin fase de preparación: no hay dependencias ni variables de entorno nuevas.

## Phase 1: Foundational (bloquea todas las historias)

**Purpose**: catálogo único de especies y su endpoint

- [X] T001 Crear `config/rules/especies.v1.yaml` con las listas de códigos de R3 y `TODO(decision D-21)`; sinónimos iniciales: canina, canino, caninos, caninas, can y canis → 14; felina, felino, felinos, felinas y felis → 15
- [X] T002 Añadir `EspeciesRulesSchema` (un código excluido no puede estar en otra lista), `especies` en `RulesBundle` y en `RULE_FILES` en `packages/shared/src/rules.ts`, con sus casos en `packages/shared/test/rules-and-i18n.test.ts`
- [X] T003 Crear `packages/db/migrations/0035_especies_cimavet.sql` y su entrada en `packages/db/migrations/meta/_journal.json`: `cimavet_maestra.vigente`, `dispensacion.especie_ids` y `especie_conciliacion` con índice, triggers y permisos (data-model.md)
- [X] T004 Reflejar la migración en `packages/db/src/schema/cimavet.ts`, `packages/db/src/schema/recetas.ts` y `packages/db/src/schema/especies.ts` (nuevo, exportado), y probar en `packages/db/test/db.test.ts` con `conRolApp` que `especie_conciliacion` admite insertar pero no actualizar ni borrar
- [X] T005 [P] Escribir `packages/domain/test/especies.test.ts` con `it.each`: exacto, tildes y mayúsculas, singular, sinónimo, «perra» → 323, «equino», «ave» y «aves» sin resolver, excluidas, repetidas (84 → 9, 372 → 203, 163 → 76), orden de prioridad frente a una asignación, asignación retirada, varias especies, nombres con coma, tramo sin identificar, texto vacío, `produccion` heredada de la especie base, `equivalentes` de una repetida y especie no vigente (con nombre, pero no ofrecida)
- [X] T006 Implementar `crearCatalogoEspecies` en `packages/domain/src/especies.ts` y exportarlo en `packages/domain/src/index.ts` (R1, R2, R4, R8)
- [X] T007 Implementar `cargarCatalogoEspecies(db, rules)` en `packages/db/src/especies.ts`: maestra, usos de `cimavet_med_especie` y última asignación de cada texto; prueba en `packages/db/test/db.test.ts` con el diccionario real
- [X] T008 En `packages/db/src/seed/maestras.ts`, marcar como no vigentes las especies que no estén en el diccionario leído y volver a marcar las que reaparezcan; sin cambios si el fichero falta o está vacío (R5). Probarlo en `packages/db/test/db.test.ts`
- [X] T009 Crear el esquema de `GET /api/especies` en `packages/shared/src/schemas/especies.ts` y la ruta en `apps/api/src/rutas/especies.ts`, registrada con las demás; prueba en `apps/api/test/especies.test.ts` (nuevo): roles, orden, sin excluidas ni repetidas, y las 138 especies usadas ofrecidas (SC-002; si falta el Nomenclátor completo, con las de la muestra)
- [X] T010 [P] Crear `apps/web/src/componentes/selector-especie.tsx`: `<select>` con grupos «Habituales» y «Todas», búsqueda sin tildes ni mayúsculas, opción elegida siempre visible, aviso con reintento si la lista no carga y aviso, sin lista de reserva, si llega vacía (R11); prueba en `apps/web/src/componentes/selector-especie.test.tsx`

**Checkpoint**: `GET /api/especies` devuelve la lista y las pruebas existentes pasan

---

## Phase 2: User Story 1 - Elegir cualquier especie de CIMAVet en la receta (Priority: P1) 🎯 MVP

**Goal**: especie del diccionario en la revisión, con la autorización correcta

**Independent Test**: revisar una receta para un burro, elegir «Burros» y ver la autorización correcta y «Burros» en el
registro

### Tests

- [X] T011 [P] [US1] En `apps/api/test/especies.test.ts`: «CANINA» propone 14 y conserva el texto leído; un texto ambiguo no propone nada; confirmar con un código no ofrecido da `ESPECIE_NO_SELECCIONADA`; confirmar «Burros» sin responder da `ESPECIE_PRODUCCION_SIN_RESPONDER` y el borrador sí se guarda; un borrador antiguo con texto y sin código se abre con la propuesta, sin guardarla, o sin especie si es ambiguo; una receta confirmada conserva una especie retirada después
- [X] T012 [US1] En `apps/api/test/especies.test.ts`: con «Perras gestantes» y un medicamento para «Perros», `buscar`, `resumen`, `opcionesSoloPA` y el motor lo dan por autorizado y no se marca cascada; con «Gatos», ninguno. Con un medicamento de prueba en el código repetido 84, «Pavos» (9) también sale autorizado en todos
- [X] T013 [P] [US1] En `apps/api/test/especies.test.ts`: la dispensación con receta guarda `especie_ids` y el nombre oficial; sin especie identificada y forzada, `especie_ids` nulo y el texto escrito
- [X] T014 [P] [US1] Crear `apps/web/e2e/especies.spec.ts` con la API simulada: buscar «cob» y elegir «Cobayas», texto leído visible, y pregunta sobre producción que impide confirmar hasta responder

### Implementation

- [X] T015 [US1] Quitar `especieId` de `packages/extraction/src/borrador.ts` (deja `especieId: null`), trasladar sus casos de `packages/extraction/test/extraction.test.ts` a T005 y asignar la especie con el catálogo tras `borradorDesdeExtraccion` en `apps/api/src/servicios/recetas.ts`. En el mismo fichero, proponerla al leer un borrador con texto y sin código, sin guardarla
- [X] T016 [US1] Sustituir `especiePorTexto` de `apps/api/src/servicios/medicamentos.ts` por el catálogo y usar `autorizadoParaEspecie` en `resumen` y `opcionesSoloPA` (R9). Al cargar el medicamento, pasar `especieIds` por `canonica`, y también la especie que recibe el motor (R4)
- [X] T017 [US1] En `packages/cimavet/src/repo.ts`, hacer que `buscar` reciba las especies equivalentes con todos sus códigos repetidos (`especieIds`, con `equivalentes`; R4) y actualizar sus llamadas en `apps/api/src/rutas/medicamentos.ts`, `apps/api/src/servicios/recetas.ts` y `packages/assistant/src/tools/cimavet.ts`, y `packages/cimavet/test/nomenclator-jobs.test.ts`
- [X] T018 [US1] Añadir `especieProduccionRespondida` en `packages/shared/src/schemas/receta.ts` y `ESPECIE_PRODUCCION_SIN_RESPONDER` en `packages/shared/src/errors.ts`, `packages/shared/src/i18n/index.ts` y `apps/api/src/plugins/errores.ts` (422)
- [X] T019 [US1] Validar y completar la especie al guardar la confirmación en `apps/api/src/servicios/recetas.ts`, también en el alta manual, según data-model.md
- [X] T020 [US1] Guardar `especieIds` y el nombre oficial en la dispensación con receta en `apps/api/src/servicios/dispensaciones.ts`
- [X] T021 [US1] En `apps/web/src/paginas/revision.tsx`, sustituir `ESPECIES` por el selector, proponer producción desde la API y pedir sí o no cuando no conste. Ejecutar las e2e que eligen especie (`apps/web/e2e/helpers.ts` y las `asistente`, `busqueda-medicamentos`, `contactos`, `elegir-presentacion`, `humo`, `lotes-vendidos`, `medicamentos-detectados` y `recetas-en-espera`) y añadir `GET /api/especies` a las que simulen la API

**Checkpoint**: US1 funciona y se puede publicar sola

---

## Phase 3: User Story 2 - La misma especie en todas las pantallas (Priority: P1)

**Goal**: misma lista y misma respuesta en comparador, resultado, venta y asistente

**Independent Test**: comparar dos medicamentos para «Caballos» y obtener la misma respuesta en las tres vías

### Tests

- [X] T022 [P] [US2] En `apps/api/test/rutas-medicamentos-comparar.test.ts`: petición con `especieId`; «Caballos» coincide; una especie no ofrecida da 400
- [X] T023 [P] [US2] En `apps/api/test/flujos.test.ts`: venta sin receta con `especieId` guarda código y nombre; sin él, todas las autorizadas; con uno no ofrecido, 400
- [X] T024 [P] [US2] En `packages/assistant/test/tools-sustitucion.test.ts` y `packages/assistant/test/tools-us1.test.ts`: «canina» se resuelve, «ave» y «equino» piden concretar la especie
- [X] T025 [P] [US2] En `apps/web/e2e/especies.spec.ts`: el comparador no ofrece «Equino», comparar desde una receta sin especie pide elegirla y la venta usa el selector; actualizar `apps/web/src/paginas/vademecum.test.tsx`
- [X] T026 [P] [US2] En `apps/api/test/especies.test.ts`: tabla de medicamentos y especies que da la misma autorización en revisión, comparador, asistente y motor (SC-003)

### Implementation

- [X] T027 [US2] Cambiar `PeticionCompararMedicamentos` a `especieId` en `packages/shared/src/schemas/asistente.ts` y la ruta de comparar en `apps/api/src/rutas/medicamentos.ts`
- [X] T028 [US2] Sustituir `especiePorTexto` de `packages/cimavet/src/repo.ts` por `especies(rules)`, que devuelve el catálogo, adaptar `packages/assistant/src/tools/{cimavet,simulaciones-medicamento,sustitucion}.ts` para que una especie escrita y no reconocida pida concretarla, y actualizar `packages/cimavet/test/nomenclator-jobs.test.ts`
- [X] T029 [US2] Cambiar `especie` por `especieId` en `DispensacionSinRecetaDto` de `apps/api/src/schemas.ts` y guardar `especieIds` y nombres en `apps/api/src/servicios/dispensaciones.ts`; retirar `especieVentaSinReceta` de `packages/domain/src/venta.ts` y su prueba si queda sin uso
- [X] T030 [P] [US2] Usar el selector en `apps/web/src/paginas/vademecum.tsx`, sin especie elegida de inicio
- [X] T031 [P] [US2] Usar el selector en `apps/web/src/paginas/resultado.tsx` cuando la receta no tenga especie, sin suponer «Perro»
- [X] T032 [P] [US2] Usar el selector en `apps/web/src/paginas/venta.tsx`

**Checkpoint**: no queda ninguna lista de especies escrita en las pantallas

---

## Phase 4: User Story 3 - Conciliar las especies ya registradas (Priority: P2)

**Goal**: registros, exportaciones y Análisis con la especie estándar, y asignación de los textos pendientes

**Independent Test**: con «Perro», «Perros», «CANINA» y «conejillo», las tres primeras se cuentan juntas y la cuarta queda
pendiente hasta asignarla

### Tests

- [X] T033 [P] [US3] En `packages/reports/test/exportaciones.test.ts`: `ESPECIE (TEXTO ORIGINAL)` es la última interna en A, B, C y `trazabilidad`, y la última de «Todas las salidas» antes de las del propietario; no sale con `ninguna`; las columnas obligatorias no cambian. Actualizar la comprobación de columnas de `apps/api/test/flujos.test.ts`
- [X] T034 [P] [US3] En `packages/reports/test/registros.int.test.ts`: salidas propias e importadas con cada caso de la tabla «Especie de una salida al leerla»; texto guardado idéntico antes y después (SC-006)
- [X] T035 [P] [US3] En `packages/reports/test/analisis.test.ts` y `apps/api/test/analisis.test.ts`: una sola fila «Perros»; textos sin identificar y recetas con varias especies en «Sin identificar»; el filtro incluye las salidas anteriores e importadas
- [X] T036 [P] [US3] En `apps/api/test/especies.test.ts`: pendientes y asignadas con recuentos, sin anuladas; asignar, cambiar y retirar, con historial; 400 y 403 del contrato; auditoría sin el texto; con `conRolApp`
- [X] T037 [P] [US3] En `packages/reports/test/importar.test.ts`: volver a importar un fichero exportado lee ESPECIE y no la columna del texto original
- [X] T038 [P] [US3] En `apps/web/e2e/especies.spec.ts`: la veterinaria responsable asigna y cambia una especie en Pendientes; el empleado no ve la tarjeta

### Implementation

- [X] T039 [US3] En `packages/reports/src/datos.ts`, añadir `rules` a `RegistrosService`, cargar el catálogo una vez por consulta y devolver `especie` y `especieOriginal` en `salidas`, y en `salidasAnalisis` el nombre solo si hay una única especie; actualizar quien crea el servicio: `packages/reports/src/semanal.ts`, `apps/api/src/servicios/{informe-anual,consulta-dni,trazabilidad}.ts`, `apps/api/src/rutas/{registros,analisis}.ts` y pruebas
- [X] T040 [US3] Añadir la columna del texto original en `packages/reports/src/salidas.ts` y `packages/reports/src/movimientos.ts`
- [X] T041 [US3] Comprobar que `packages/reports/src/analisis.ts` y `packages/reports/src/localidades.ts` agrupan por el nombre ya conciliado y ajustar lo que falte
- [X] T042 [US3] Crear `apps/api/src/servicios/especies.ts` y los dos endpoints de conciliación en `apps/api/src/rutas/especies.ts`, con esquemas en `packages/shared/src/schemas/especies.ts` y `audit_event` en la misma transacción
- [X] T043 [US3] Crear `apps/web/src/componentes/especies-sin-identificar.tsx` (pendientes, asignadas e historial) y mostrarlo en `apps/web/src/paginas/pendientes.tsx` solo a la veterinaria responsable
- [X] T044 [US3] Comprobar que `apps/web/src/paginas/registros.tsx` muestra la columna del texto original (la tabla dibuja las columnas que manda la API)

**Checkpoint**: las tres historias funcionan

---

## Phase 5: Polish & Cross-Cutting Concerns

- [X] T045 [P] Crear `docs/adr/0026-especies-conciliadas-al-leer.md` y añadirlo a `docs/adr/README.md`
- [X] T046 [P] Actualizar `SPEC.md`: §4.1 (especie), §4.8 (nota de ESPECIE y columna interna), §6 (tablas), §7 (endpoints), §8 (pantallas) y §13 (D-21)
- [X] T047 [P] Actualizar `docs/glosario.md`, `packages/shared/src/ayuda/secciones.ts` y `apps/web/src/lib/ayudas.ts`
- [X] T048 Ejecutar `pnpm lint && pnpm typecheck && pnpm test`, `pnpm test:int`, las e2e de `apps/web` y [quickstart.md](./quickstart.md)

---

## Dependencies & Execution Order

- **Foundational**: T001 → T002; T003 → T004; T005 → T006; T002, T004 y T006 → T007; T007 → T008 (misma prueba); T007 → T009. T010 solo
  necesita el contrato.
- **US1**: tras la fase 1. T016 antes de T015 y T019; T018 antes de T019 y T021.
- **US2**: tras la fase 1. T028 va después de T017 (mismo fichero) y T029 después de T020 (mismo fichero). T026 necesita
  US1.
- **US3**: tras la fase 1. No necesita US1 ni US2: las salidas sin `especie_ids` se concilian por el texto.
- **Polish**: al final. T045 se escribe junto con T039.

## Parallel Example: User Story 2

```text
Tras T027 a T029, a la vez: T030 (vademecum.tsx), T031 (resultado.tsx) y T032 (venta.tsx)
```

Las tareas de prueba que comparten `apps/api/test/especies.test.ts` o `apps/web/e2e/especies.spec.ts` son paralelas a las de
otros ficheros, no entre sí.

## Implementation Strategy

1. **MVP**: fase 1 y US1. Se puede elegir cualquier especie y la autorización es correcta.
2. **US2**: corrige el falso «no autorizado» del comparador. Conviene publicarla con US1.
3. **US3**: concilia el histórico. Se puede publicar después.

La veterinaria responsable debe revisar `config/rules/especies.v1.yaml` (D-21) antes de publicar US1.
