---
description: 'Lista de tareas de 027-siweb-vet-providers'
---

# Tasks: Veterinarios y clínicas como proveedores en Siweb360

**Input**: documentos de diseño en `specs/027-siweb-vet-providers/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/api.md](./contracts/api.md),
[contracts/siweb360-contactos.md](./contracts/siweb360-contactos.md), [quickstart.md](./quickstart.md)

**Tests**: incluidos; los exige la constitución (II). Se escriben antes que el código que prueban y deben fallar primero.
Datos siempre inventados. Siweb360 nunca se llama: MSW y `fixtures/siweb/`.

**Organization**: una fase por historia, en el orden de entrega del plan. La US1 va antes que la base común porque no la
necesita. La US4 (P2) va antes que la US2 y la US3 (P1): el alta automática necesita las relaciones y saber qué clínica no
debe enviar (R9).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (ficheros distintos, sin depender de una tarea sin terminar)
- **[Story]**: US1–US5 de spec.md
- Rutas relativas a la raíz. R1–R13 remiten a [research.md](./research.md)

## Comprobado en el código al preparar las tareas

- Las recetas de **alta manual** se guardan siempre con `modo: 'retrospectivo'` (`datosManuales`). El modo formación es `entregaPasada(...)` **y** `origen !== 'manual'`: exige además `RETROSPECTIVE_DISPENSATION_MODE=enabled`. Mirar solo `modo` dejaría fuera todas las altas manuales.
- Sin número de colegiado, `guardarVeterinario` inserta una ficha nueva **en cada confirmación** de la misma receta.
- `enviosPorRevisar` alimenta el reporte semanal, los pendientes y la revisión de envíos: basta excluir la operación ahí.
  La cuenta de `GET /api/admin/estado-stock` es una consulta aparte.
- Los jobs se declaran también en `infra/modules/containerapps.bicep`, `.github/workflows/ci.yml` y
  `apps/worker/test/jobs.test.ts`.

---

## Phase 1: Setup

- [X] T001 Ejecutar `pnpm i` en la raíz del worktree y comprobar que `pnpm lint && pnpm typecheck && pnpm test` pasa antes de tocar nada; si algo falla ya, anotarlo y avisar
- [X] T002 [P] Añadir «clínica», «contacto relacionado», «diferencia» y «conciliación de contactos» a `docs/glosario.md`

---

## Phase 2: User Story 1 - Cada receta conserva la clínica que tenía (Priority: P1) 🎯 MVP

**Goal**: las salidas muestran los datos confirmados en su receta y un dato vacío no borra lo conocido. PR 1, sin migración.

**Independent Test**: salida con la clínica A, otra receta del mismo veterinario con B; la primera sigue mostrando A en
pantalla y en las exportaciones (quickstart 1 y 2).

### Tests for User Story 1

- [X] T003 [P] [US1] Añadir a `packages/reports/test/registros.int.test.ts` casos que fallen: dos recetas del mismo veterinario con clínicas A y B muestran cada una la suya, con su nombre, número de colegiado y dirección; receta confirmada sin dirección muestra vacío aunque la ficha la tenga; receta sin `confirmacion` usa la ficha; las salidas importadas no cambian
- [X] T004 [P] [US1] Crear `apps/api/test/recetas-veterinario.test.ts` con casos que fallen: confirmar sin teléfono conserva el de la ficha; confirmar con teléfono distinto no lo sobrescribe; un hueco sí se rellena; confirmar dos veces una receta sin número de colegiado deja una sola ficha; en modo formación no se crea ni cambia ninguna ficha; un **alta manual** sí la crea; `completarRegistro` sigue las mismas reglas; con `RETROSPECTIVE_DISPENSATION_MODE=disabled`, una receta con modo retrospectivo se trata como normal

### Implementation for User Story 1

- [X] T005 [P] [US1] En `RegistrosService.salidas` de `packages/reports/src/datos.ts`, tomar `veterinario`, `numColegiado`, `clinica` y `direccionVeterinario` de `receta.confirmacion.veterinario`; usar la ficha solo si la receta no tiene confirmación (R1)
- [X] T006 [US1] En `guardarVeterinario` de `apps/api/src/servicios/recetas.ts`: rellenar solo huecos, sin sobrescribir ni borrar; sin número de colegiado, reutilizar la ficha que ya tenía esa receta si ninguna otra la usa; no actuar en modo formación (`entregaPasada` y `origen` distinto de `manual`). Aplicarlo a sus dos llamadas, `confirmar` y `completarRegistro` (R1, R2)
- [X] T007 [US1] Comprobar que `packages/reports/test/exportaciones.test.ts`, `packages/reports/test/trazabilidad.int.test.ts` y `apps/api/test/registros-ficha.test.ts` pasan; si alguno esperaba la clínica de la ficha, corregir sus datos de prueba, no la regla

**Checkpoint**: PR 1 completo y útil sin Siweb360.

---

## Phase 3: Foundational (base de US4, US2, US3 y US5)

**Purpose**: tablas, comparación pura y esquemas. **Bloquea las fases siguientes, no la US1.** PR 2.

- [X] T008 [P] Escribir en `packages/domain/test/contactos.test.ts` tablas de casos (`it.each`) que fallen para la comparación de [data-model.md](./data-model.md): tildes, mayúsculas, puntuación y espacios; tratamientos y orden de palabras en personas; «Ilustre Colegio Oficial de Veterinarios de»; `+34` y `0034`; correo técnico como vacío; CIF; los cinco resultados por campo, con ausente ≠ vacío; clave de veterinario nula sin número o sin colegio; decisión de clínica (primera, igual, distinta, ya vigente, receta anterior a `ultima_receta`, receta sin fecha); misma fecha que `ultima_receta`; mismo nombre y otra dirección, con y sin relación previa, sin dirección y con CIF distinto (R7)
- [X] T009 Implementar `packages/domain/src/contactos.ts` (funciones puras, sin reloj): normalización, clave de veterinario, comparación por campo, identificación mínima de clínica con el dato que falta y decisión de clínica; reutilizar `normalizarCif` de `packages/domain/src/precio.ts` y exportar en `packages/domain/src/index.ts`; T008 pasa
- [X] T010 [P] Definir en `packages/db/src/schema/recetas.ts` las columnas nuevas de `veterinario` y las tablas `clinica`, `veterinario_clinica`, `contacto_diferencia` y `contacto_conciliacion`, con sus índices únicos parciales
- [X] T011 Crear la migración `packages/db/migrations/00NN_contactos_veterinarios.sql` con el siguiente número libre en `main` y su entrada en el registro de migraciones; solo añade; comprobar que `mmx_app` recibe permisos por los predeterminados de la 0010. Actualizar `SPEC.md` §6
- [X] T012 Ampliar `packages/db/test/postgres.int.test.ts`: la migración se aplica sobre fichas antiguas, incluidas dos que comparten número y colegio escritos de otra forma; una sola relación vigente por pareja; una sola diferencia abierta por entidad, campo y valor; una sola conciliación `en_curso`
- [X] T013 [P] Crear `packages/shared/src/schemas/contactos.ts` con los esquemas zod de [contracts/api.md](./contracts/api.md) y exportarlos en `packages/shared/src/index.ts`
- [X] T014 [P] Añadir `CONTACTO_YA_RELACIONADO` y `CONTACTO_INCOMPLETO` a `packages/shared/src/errors.ts` y los textos en español de estos y de cada `siweb_motivo` a `packages/shared/src/i18n/index.ts`, con su caso en `packages/shared/test/rules-and-i18n.test.ts`

**Checkpoint**: `pnpm typecheck && pnpm test` pasa y nada cambia para el personal.

---

## Phase 4: User Story 4 - Detectar que un veterinario ha cambiado de clínica (Priority: P2)

**Goal**: la app guarda clínicas y relaciones con fechas, avisa si cambia la clínica y una persona decide. PR 2, sin envíos.

**Independent Test**: receta de un veterinario conocido con otra clínica, resuelta con cada una de las tres opciones
(quickstart 10, 11, 14 y 16).

### Tests for User Story 4

- [X] T015 [P] [US4] Crear `apps/api/test/contactos-diferencias.test.ts` con casos que fallen: los seis escenarios de la US4; la clínica guardada como texto en una ficha antigua cuenta como conocida (R9); teléfono distinto abre una diferencia y no cambia la ficha; repetir la receta no la duplica; un valor descartado no vuelve a avisar; volver a una clínica anterior crea otra relación; dos confirmaciones simultáneas dejan una ficha y una clínica; formación no toca nada y el alta manual sí; un empleado ve pero recibe 403 al resolver; resolver dos veces da 409; la auditoría no contiene valores; dos recetas simultáneas de **veterinarios distintos** con la misma clínica nueva sin CIF dejan una sola clínica; misma clínica con otra dirección abre una diferencia de dirección, no de clínica; la respuesta trae `avisos`
- [X] T016 [P] [US4] Ampliar `apps/worker/test/jobs.test.ts` con la retención de [data-model.md](./data-model.md): se borra lo de más de 5 años sin recetas y se conserva lo que aún usa una receta o una relación

### Implementation for User Story 4

- [X] T017 [US4] Crear `apps/api/src/servicios/contactos.ts` con `registrarDeReceta(tx, receta, confirmacion, c)`: ficha por clave con `ON CONFLICT`, clave perezosa, `ultima_receta`, clínica y relación, diferencias y `siweb_estado` (`sin_registrar` o `incompleto` con su motivo). Recibe la transacción y no usa la red (R2, R7, R9). Bloqueo por `nombre_clave` antes de buscar o crear la clínica; auditoría de cada ficha, clínica y relación creada o cambiada; devuelve los avisos
- [X] T018 [US4] Sustituir `guardarVeterinario` por `registrarDeReceta` en `confirmar` (solo con `comprobadoConOriginal`; sin él se conserva la ficha que tenga la receta) y en `completarRegistro` de `apps/api/src/servicios/recetas.ts`; dejar de escribir `veterinario.clinica` y `direccion`; los casos de T004 siguen pasando; ambas respuestas incluyen `avisos` (contrato)
- [X] T019 [US4] Implementar en `apps/api/src/servicios/contactos.ts` `pendientes()` y `resolverDiferencia()` con `usar_nuevo`, `mantener`, `ha_cambiado`, `trabaja_en_las_dos` y `es_un_error`, bloqueo de fila y auditoría con identificadores y nombres de campo; `pendientes()` incluye también los que esperan envío
- [X] T020 [US4] Crear `apps/api/src/rutas/contactos.ts` con `GET /api/contactos/pendientes`, `POST /api/contactos/diferencias/:id/resolver` y `PUT /api/contactos/:entidad/:id`, con los roles del contrato; registrarla en `apps/api/src/app.ts`; T015 pasa. Actualizar `SPEC.md` §7 y §8
- [X] T021 [US4] Crear `apps/web/src/paginas/contactos.tsx` («Veterinarios y clínicas») con las pestañas «Por revisar» y «Diferencias», ambos valores, origen, fecha, enlace a la receta y botones solo para quien puede resolver; ruta en `apps/web/src/main.tsx` y acceso con su número desde `apps/web/src/paginas/pendientes.tsx`
- [X] T022 [US4] Mostrar en `apps/web/src/paginas/revision.tsx` y `apps/web/src/paginas/registro.tsx`, tras guardar, el aviso de clínica distinta, sin bloquear, a partir de `avisos`
- [X] T023 [P] [US4] Añadir a `apps/worker/src/jobs/retencion.ts`, después de borrar las recetas, la purga de relaciones cerradas, diferencias resueltas, conciliaciones, veterinarios y clínicas sin uso; T016 pasa

**Checkpoint**: PR 2 completo. Con Siweb360 apagado, el cambio de clínica ya se detecta y se resuelve.

---

## Phase 5: User Story 2 - Alta del veterinario y de la clínica como proveedores (Priority: P1)

**Goal**: al confirmar, ambos quedan registrados en Siweb360 sin esperar ni duplicar. PR 3, apagado por defecto.

**Independent Test**: con el simulador, veterinario y clínica nuevos dan dos proveedores y una segunda receta no crea más
(quickstart 3–7, 15–17).

### Tests for User Story 2

- [X] T024 [P] [US2] Crear las respuestas inventadas `fixtures/siweb/doc-contact-*.json` (lista con notas y dirección, detalle completo con `tipos_relacion` y `archived_at`, detalle sin notas ni dirección, alta y actualización), describirlas en `fixtures/siweb/README.md` y anotar en `docs/ref/` los campos no documentados de R4
- [X] T025 [P] [US2] Escribir en `packages/shared/test/notas-siweb.test.ts` casos que fallen: el texto ajeno se conserva carácter a carácter antes y después; sin bloque; JSON dañado, versión desconocida, dos bloques y bloque sin cierre no se escriben; `leerNotas` nunca lanza; contacto compartido: el bloque sale igual desde el veterinario y desde la clínica
- [X] T026 [P] [US2] Escribir en `packages/siweb/test/contactos.test.ts` casos que fallen para cliente y servicio: búsqueda, alta y actualización; 4xx, 5xx, tiempo agotado, campos ausentes, nuevos y en otra capitalización; alta en dos pasos con el identificador guardado antes del `PUT`; `PUT` fallido retomado sobre el mismo contacto; `POST` dudoso → `needs_reconciliation` sin repetir; lectura previa fallida → `pending` a 30 minutos; nombre igual con otra prueba → relacionado; solo nombre, varios o límite alcanzado → `dudoso` sin escribir; contacto preexistente nunca recibe `tipo`; cada fila de la tabla de notas de R4; un campo no previsto se rechaza antes de enviar; `payload`, `response`, `last_error` y trazas sin valores personales; interruptor, modo de stock o prueba ausentes → nada sale; dos envíos en cola de la misma ficha, despachados a la vez, hacen un solo `POST`; una ficha `por_comprobar` no envía nada nuevo; un envío cortado pasa a `needs_reconciliation`; un contacto preexistente de tipo cliente queda con `YA_ES_CLIENTE`; cada alta y cambio queda en la auditoría sin valores
- [X] T027 [P] [US2] Añadir a `packages/siweb/test/siweb.test.ts` que `despachar`, el cierre de envíos cortados, `listar`, `cerrar` y `resolver` no tocan una fila `siweb_sincronizar_contacto`, y a `packages/reports/test/registros.int.test.ts` que `enviosPorRevisar` no la devuelve
- [X] T028 [P] [US2] Crear `apps/api/test/contactos-siweb.test.ts` con casos que fallen: los siete escenarios de la US2 (dudas y altas simultáneas incluidas); la clínica con diferencia abierta no se encola hasta aceptarla; interruptor apagado no encola y sí abre la diferencia; Siweb360 caído no cambia la respuesta de `confirmar`; los contactos creados por la app no salen en la lista de proveedores y uno preexistente sí; la prueba de contactos reutiliza su contacto y exige administración; un alta en espera sale en `pendientes`

### Implementation for User Story 2

- [X] T029 [P] [US2] Añadir `SIWEB_CONTACTS_WRITE` (por defecto `false`) a `packages/shared/src/config.ts` y su caso a `packages/shared/test/config.test.ts`; documentarla en `.env.example` y `AGENTS.md`
- [X] T030 [P] [US2] Implementar `leerNotas` y `escribirNotas` en `packages/shared/src/notas-siweb.ts` y exportarlas en `packages/shared/src/index.ts`; T025 pasa, incluido el tipo `veterinario_y_clinica`
- [X] T031 [US2] Ampliar `packages/siweb/src/schemas.ts` con esquemas de contacto que distinguen ausente de vacío y descartan IBAN, banco y cuentas, y esquemas de envío cerrados (`z.strictObject`); añadir `buscarContactos`, `crearContacto` y `actualizarContacto` a `packages/siweb/src/client.ts`, sin reintento en escrituras; mantener lo que usa `packages/siweb/src/proveedor.ts`
- [X] T032 [US2] Definir la operación `siweb_sincronizar_contacto` y una sola condición que la excluya, junto a `OPERACION_RETIRADA` en `packages/db/src/retiradas.ts`; aplicarla en `enviosPorRevisar`, en `despachar` (selección y envíos cortados), `listar`, `cerrar` y `resolver` de `packages/siweb/src/outbox.ts` y en la cuenta de `GET /api/admin/estado-stock` de `apps/api/src/rutas/admin.ts`; T027 pasa (R3). Actualizar `SPEC.md` §5
- [X] T033 [US2] Implementar en `packages/siweb/src/contactos.ts` `ContactosService.encolar(tx, …)`: clave `MMX-CTO-…-{revision}`, `payload` sin valores, y no encola con el interruptor apagado, sin datos mínimos o con la clínica por confirmar
- [X] T034 [US2] Implementar en `packages/siweb/src/contactos.ts` la búsqueda e identificación de R7 y `ContactosService.despachar()`: guardas, bloqueo, lectura previa, alta en dos pasos, notas según R4 y transiciones de `siweb_estado`; exportar en `packages/siweb/src/index.ts`; T026 pasa. Un solo envío a la vez por ficha o contacto compartido, releyendo `siweb_contact_id` tras el bloqueo; cierre de los envíos cortados propios; `YA_ES_CLIENTE` al relacionar; auditoría (R6, FR-023)
- [X] T035 [US2] Implementar `packages/siweb/src/prueba-contactos.ts` (R5): busca o crea un único `TEST-PRESVETCHECK`, lo pasa a proveedor con notas, lo relee y audita si las notas son idénticas, `tipo_relacion`, `tipos_relacion` y los campos legibles; y la consulta de la última prueba superada
- [X] T036 [US2] Crear el servicio en `apps/api/src/crear-deps.ts` y `apps/api/src/deps.ts`; encolar desde `registrarDeReceta` y al resolver diferencias en `apps/api/src/servicios/contactos.ts`; lanzar el despacho en segundo plano después de la transacción, sin esperar ni propagar errores (FR-009)
- [X] T037 [US2] Despachar los contactos en `apps/worker/src/jobs/outbox.ts` aparte del stock, también cuando falta la prueba de stock; actualizar `apps/worker/src/contexto.ts` y los casos de `apps/worker/test/jobs.test.ts`
- [X] T038 [US2] Hacer que el puerto `siweb.proveedores()` de `apps/api/src/crear-deps.ts` devuelva identificador y nombre y admita un límite; en `proveedores()` de `apps/api/src/servicios/recepciones.ts` excluir los `siweb_creado_por_app` no vinculados a un distribuidor y pedir `200 + excluidos`; ajustar los simuladores de `apps/api/test/entorno.ts` (R12)
- [X] T039 [US2] Añadir `POST /api/admin/siweb/prueba-contactos` y el estado del interruptor a `apps/api/src/rutas/admin.ts`, y su tarjeta a `apps/web/src/paginas/admin.tsx`, con aviso de que el contacto no se puede borrar por la API y de si `tipos_relacion` sigue indicando cliente; T028 pasa
- [X] T040 [P] [US2] Añadir a la purga de `apps/worker/src/jobs/retencion.ts` las filas del outbox de contactos de más de 5 años, con su caso en `apps/worker/test/jobs.test.ts`
- [X] T041 [P] [US2] Escribir `docs/adr/0021-contactos-proveedor-en-siweb.md` (outbox propio, dos interruptores, notas, límite de `tipos_relacion`) y enlazarlo en `docs/adr/README.md`

**Checkpoint**: las altas funcionan con el simulador; en producción siguen apagadas.

---

## Phase 6: User Story 3 - Aprovechar lo que ya se conoce (Priority: P1)

**Goal**: se completan los huecos de Siweb360 y del formulario sin ocultar lo que falta en la receta.

**Independent Test**: un proveedor sin teléfono y una receta que lo trae: se completa solo el teléfono; rellenar desde la
ficha no quita el aviso de dato ausente (quickstart 8 y 9).

### Siweb360: completar y decidir coincidencias (PR 3)

- [X] T042 [P] [US3] Añadir casos que fallen a `packages/siweb/test/contactos.test.ts` (solo se envían huecos y `sobrescribir`; sin cambios no hay `PUT`; un valor distinto abre diferencia; correo técnico sustituido por el real) y a `apps/api/test/contactos-siweb.test.ts` (candidatos; `relacionar`, `crear_nuevo`, `reintentar` y `escribir_notas`; 409 de contacto ajeno, datos incompletos y ya resuelto; una clínica y un veterinario pueden compartir contacto); `visto` quita «Ya es cliente», solo administración, y no vuelve a salir
- [X] T043 [US3] Completar huecos y abrir diferencias de origen `siweb` en `packages/siweb/src/contactos.ts`, guardando `siweb_copia` solo con los campos comparables, con auditoría de los campos completados
- [X] T044 [US3] Añadir `GET /api/contactos/:entidad/:id/candidatos` y `POST /api/contactos/:entidad/:id/resolver` a `apps/api/src/rutas/contactos.ts` y `apps/api/src/servicios/contactos.ts`; T042 pasa; cada decisión se audita
- [X] T045 [US3] Añadir a la pestaña «Por revisar» de `apps/web/src/paginas/contactos.tsx` los candidatos con datos para distinguirlos, las cuatro acciones y la confirmación de haber revisado las notas, y los contactos «Ya es cliente» con su botón «Visto»
- [X] T046 [P] [US3] Medir con `pnpm eval:extraction` y recetas reales **sin versionar**, preparadas según `fixtures/recetas/README.md`, cuántas veces se lee `veterinarioColegio`; anotar solo el porcentaje en `specs/027-siweb-vet-providers/research.md` (R7). Si no hay recetas reales disponibles, decirlo y no dar una cifra con las de demostración

### Formulario de la receta (PR 4)

- [X] T047 [P] [US3] Crear `packages/domain/test/validacion-de-ficha.test.ts` con una tabla de casos que falle: teléfono y correo en `deFicha` cuentan como ausentes en compañía, producción y registro diferido; fuera de la lista cuentan como presentes; una receta antigua sin `deFicha` no cambia
- [X] T048 [P] [US3] Crear `apps/api/test/contactos-formulario.test.ts` con casos que fallen: `conocido` con y sin colegio (dos colegios con el mismo número no proponen nada); `buscar` exige 3 letras, devuelve 10 como máximo y `siwebDisponible: false` si Siweb360 falla; nunca se propone el correo técnico; el texto buscado no aparece en las trazas; añadir a `packages/reports/test/registros.int.test.ts` que un campo de `deFicha` sale vacío en salidas y exportaciones, y con valor si no está en la lista
- [X] T049 [US3] Añadir `veterinario.deFicha` (por defecto `[]`) a `packages/shared/src/schemas/receta.ts` y tratar esos campos como ausentes en `packages/domain/src/validacion-receta.ts`; actualizar los valores por defecto del veterinario en `packages/domain/test/builders.ts` y donde lo pida `pnpm typecheck`; T047 pasa (R8). En `RegistrosService.salidas` de `packages/reports/src/datos.ts`, dejar vacíos los campos de `deFicha` (R8)
- [X] T050 [US3] Hacer que `registrarDeReceta` en `apps/api/src/servicios/contactos.ts` no tome los campos de `deFicha` como dato nuevo de la receta, con su caso en `apps/api/test/contactos-diferencias.test.ts`; el colegio de la ficha sí se usa para reconocer al veterinario
- [X] T051 [US3] Añadir `POST /api/veterinarios/conocido`, `POST /api/contactos/buscar` y `GET /api/contactos/:id/datos` a `apps/api/src/rutas/contactos.ts` y `apps/api/src/servicios/contactos.ts`; T048 pasa
- [X] T052 [US3] Crear `apps/web/src/lib/ficha-veterinario.ts` y su `ficha-veterinario.test.ts`: rellenar solo vacíos, marcar `deFicha`, y quitar la marca al editar o al indicar «Consta en la receta»; nombre y número de colegiado solo con elección expresa
- [X] T053 [US3] Usarlo en `apps/web/src/paginas/revision.tsx`, cuyos campos de registro comparte `apps/web/src/paginas/registro.tsx`: «Rellenar desde la ficha», búsqueda por nombre, «No consta en la receta», aviso si el dato leído difiere y colegio resaltado cuando falta o es dudoso; textos de ayuda en `apps/web/src/lib/ayudas.ts`

**Checkpoint**: PR 3 y PR 4 completos.

---

## Phase 7: User Story 5 - Conciliación semanal con Siweb360 (Priority: P2)

**Goal**: cada semana, o a petición, se compara la copia con Siweb360. PR 5.

**Independent Test**: teléfono cambiado, hueco y contacto eliminado; ejecutar dos veces sin avisos duplicados
(quickstart 12 y 13).

### Tests for User Story 5

- [X] T054 [P] [US5] Crear `packages/siweb/test/conciliacion-contactos.test.ts` con casos que fallen: los cinco escenarios de la US5; campo ausente → «no comparable»; clínica distinta en el bloque de notas abre diferencia; 404 o `archived_at` → `no_disponible` sin recrear; error de red → ejecución incompleta, nunca «eliminado»; interruptor apagado compara y no escribe; dos ejecuciones a la vez; una `en_curso` de más de una hora se da por cortada; máximo 5 lecturas por segundo con reloj simulado; los cambios quedan en la auditoría
- [X] T055 [P] [US5] Añadir el job `siweb-contacts-reconciliation` a la lista esperada de `apps/worker/test/jobs.test.ts`, y a `apps/api/test/contactos-siweb.test.ts` que `conciliar` responde 202, 409 si hay otra en curso y 403 a quien no es administración

### Implementation for User Story 5

- [X] T056 [US5] Implementar `ContactosService.conciliar()` en `packages/siweb/src/contactos.ts` con su resumen en `contacto_conciliacion`; T054 pasa (R11), con auditoría de lo que completa y de cada contacto no disponible
- [X] T057 [US5] Crear `apps/worker/src/jobs/contactos.ts` y registrarlo en `apps/worker/src/main.ts`. Actualizar los jobs en `SPEC.md`
- [X] T058 [US5] Añadir `POST /api/contactos/conciliar` (en segundo plano) y `GET /api/contactos/conciliaciones` a `apps/api/src/rutas/contactos.ts`; T055 pasa
- [X] T059 [US5] Añadir la pestaña «Conciliaciones» y el botón «Conciliar ahora» a `apps/web/src/paginas/contactos.tsx`
- [X] T060 [P] [US5] Declarar el job (`30 5 * * 1`) en `infra/np/main.bicep` y `infra/modules/containerapps.bicep`, `SIWEB_CONTACTS_WRITE` como parámetro apagado donde se define `SIWEB_STOCK_WRITE_MODE`, el horario en `infra/README.md` y el nombre del job en las dos listas de `.github/workflows/ci.yml`

**Checkpoint**: PR 5 completo.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T061 [P] Crear `apps/web/e2e/contactos.spec.ts`: rellenar desde la ficha, confirmar, dispensar, ver la diferencia de clínica y resolverla, con `EXTRACTOR=fake`
- [X] T062 [P] Repasar que `SPEC.md` recoge lo entregado en cada PR (T011, T020, T032, T057) y actualizar los jobs en `AGENTS.md` y `README.md`
- [X] T063 [P] Explicar en `packages/shared/src/ayuda/secciones.ts` la pantalla «Veterinarios y clínicas» y qué significa «No consta en la receta»
- [X] T064 [P] Marcar `specs/006-siweb-vet-clinic-sync/spec.md` como sustituida por la 027
- [X] T065 Ejecutar los 19 escenarios de `specs/027-siweb-vet-providers/quickstart.md` con el simulador y corregir lo que falle; cronometrar que rellenar un veterinario conocido y su clínica lleva menos de 10 segundos (SC-004)
- [X] T066 Ejecutar en la raíz `pnpm lint && pnpm typecheck && pnpm test`, `pnpm test:int` y los e2e de `apps/web`. Lo primero se repite antes de cerrar **cada** PR
- [ ] T067 **Manual, administración**: seguir «Activación en el entorno real» de `specs/027-siweb-vet-providers/quickstart.md`. Incluye actualizar el RAT, la prueba de contactos y comprobar si guardar la ficha en Siweb360 devuelve el contacto a cliente

---

## Dependencies & Execution Order

```text
Setup ─▶ US1 (PR 1) ─▶ Base + US4 (PR 2) ─▶ US2 + US3 Siweb360 (PR 3) ─┬─▶ US3 formulario (PR 4) ─┬─▶ Polish
                                                                      └─▶ US5 (PR 5) ───────────┘
```

- **US1**: solo depende del Setup.
- **US4**: depende de la base (Phase 3) y de T006, porque sustituye `guardarVeterinario`.
- **US2**: depende de la US4 (relaciones y clínicas por confirmar).
- **US3**: T042–T045 dependen de la US2. T047–T053 dependen de la US4 y del cliente de T031; T046, de nada.
- **US5**: depende de la US2 y de T043.
- PR 4 y PR 5 pueden ir a la vez.
- **Ficheros compartidos**: `apps/api/src/servicios/contactos.ts`, `apps/api/src/rutas/contactos.ts`,
  `apps/web/src/paginas/contactos.tsx` y `packages/siweb/src/contactos.ts` crecen en varias fases. Sus tareas no llevan
  [P] y van en orden.

## Parallel Examples

- **US1**: T003 y T004 a la vez; después T005 y T006.
- **Base**: T008, T010, T013 y T014 a la vez.
- **US4**: T015 y T016 a la vez; T023 junto a T017–T022.
- **US2**: T024–T028 a la vez; después T029 y T030; T040 y T041 al final.
- **US3**: T047 y T048 a la vez.
- **US5**: T054 y T055 a la vez; T060 en cualquier momento.

## Implementation Strategy

1. **MVP**: T001–T007 (PR 1). Corrige el registro oficial de salidas sin migración ni Siweb360. Parar y validar.
2. **PR 2**: el cambio de clínica se detecta dentro de la app. Todavía no se envía nada.
3. **PR 3**: envíos completos pero apagados. Se activan solo después de T067.
4. **PR 4 y PR 5**: ahorro de tiempo en el mostrador y conciliación semanal.

## Phase 9: Convergence

- [X] T068 No registrar ni enviar al veterinario y a la clínica con el autoguardado ni con «Guardar borrador» de la revisión, aunque la casilla de comprobación esté marcada; solo al pulsar el botón que confirma (`apps/web/src/paginas/revision.tsx`, `apps/api/src/rutas/recetas.ts`, `apps/api/src/servicios/recetas.ts`), con su prueba, per FR-005 (contradicts)

## Phase 10: Convergence

- [X] T069 Conservar `registroDiferido` en el autoguardado y en «Guardar borrador» (`guardarBorrador` en `apps/web/src/paginas/revision.tsx`): hoy lo pone a `false`, y una receta dispensada en parte con el registro pendiente sale de Pendientes y consta como «completo» en el registro de salidas. `comprobadoConOriginal: false` se mantiene. Resuelto en la API (`confirmar` de `apps/api/src/servicios/recetas.ts`), que cubre también el caso de desmarcar la casilla. Con una prueba de ese caso que compruebe Pendientes y el registro, per Constitución: trazabilidad y T068 (contradicts)
- [X] T070 Cumplir «Mantener» aunque el envío falle y se pulse «Reintentar», o aunque el envío estuviera apagado al decidir: en `comparar` de `packages/siweb/src/contactos.ts`, sobrescribir también el campo cuya última diferencia descartada sea de origen `siweb`, con decisión `mantener` y el mismo valor de Siweb360. Las descartadas de origen `receta` no sobrescriben nada. Con pruebas de los dos casos, en el envío y en la conciliación, per FR-014 (partial)
- [X] T071 Registrar un aviso, sin nombres, cuando Siweb360 devuelva menos proveedores que su `total`: `proveedores()` en `packages/siweb/src/client.ts` ya recibe el dato de `getConMeta` y lo descarta; ajustar `apps/api/src/crear-deps.ts` y quienes lo llaman, con su prueba, per FR-011 y plan: R12 (missing)
- [X] T072 Descartar el contacto elegido en el buscador cuando se escriba el número de colegiado de otro veterinario, para no ofrecer los datos del anterior ni ocultar los del nuevo (`elegido` en `apps/web/src/componentes/ficha-veterinario.tsx`), con su prueba, per FR-008 (partial)
- [X] T073 Quitar lo que se guarda o declara y nadie usa: `siweb_copia` y `siweb_leido_at` (esquema, migración 0028, aún sin desplegar, `packages/siweb/src/contactos.ts`, `apps/api/src/servicios/contactos.ts` y sus pruebas) y el motivo `NOTAS_NO_LEGIBLES` (`packages/shared`, `apps/web/src/paginas/contactos.tsx` y su prueba). La copia duplica el teléfono y el correo del veterinario. Actualizar `data-model.md`. En las bases locales que ya tengan la 0028 quedan dos columnas nulas que no molestan, per FR-020 y plan: data-model (unrequested)

## Phase 11: Convergence

- [X] T074 Permitir indicar que una clínica dudosa es otra que la app ya conoce: hoy, si llega una receta con el nombre de una clínica conocida y sin dirección, se guarda una segunda ficha `SOLO_NOMBRE`, «Ver los contactos parecidos» no enseña la primera (`candidatos` de `apps/api/src/servicios/contactos.ts` la descarta por ser de otra ficha) y relacionarla está prohibido; solo queda crear otro proveedor de la misma clínica. Ofrecer las fichas de la app con el mismo nombre y, al elegir una, pasar a ella las relaciones y diferencias de la dudosa sin duplicar las vigentes, eliminar la dudosa, volver a encolar las notas afectadas y auditarlo; funciona también con el envío apagado. Actualizar `contracts/api.md` y la pantalla (`apps/web/src/paginas/contactos.tsx`). Con pruebas en `apps/api/test/contactos-siweb.test.ts`, per FR-006, US3/AC4 y SC-002 (partial)
- [X] T075 Mostrar el formulario para completar datos también en una clínica `dudoso` a la que le faltan dirección, teléfono y CIF: hoy «Reintentar», «Es este» y «No es ninguno: crear nuevo» devuelven siempre `409 CONTACTO_INCOMPLETO` y la pantalla no ofrece dónde completarlos (`PorRevisar` en `apps/web/src/paginas/contactos.tsx` solo lo muestra con estado `incompleto`; `PUT /api/contactos/:entidad/:id` ya lo admite). La lista de pendientes debe indicar qué falta. Con su prueba en `apps/web/src/paginas/contactos.test.tsx`, per FR-005 y FR-018 (partial)
