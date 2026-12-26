---
description: 'Tareas para mover la aplicación al entorno de contenedores compartido'
---

# Tasks: Mover la aplicación al entorno de contenedores compartido

**Input**: Design documents from `/specs/034-shared-container-environment/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/despliegue.md, quickstart.md

**Tests**: la especificación no pide pruebas automáticas nuevas. Se comprueba con la compilación de la plantilla, el `what-if`, la comparación de configuraciones y el quickstart.

**Organization**: las fases van en orden de ejecución. La historia 4 (P3) va antes que las P1 porque la documentación se entrega en el mismo PR que la plantilla, y ese PR se fusiona antes de desplegar ([research.md](./research.md), R7).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (ficheros distintos, sin dependencias pendientes)
- **[Story]**: historia a la que pertenece
- 🔒 cambia algo real: necesita la aprobación de la persona responsable justo antes
- 👤 lo ejecuta la persona responsable

## Phase 1: Setup

**Purpose**: fijar la referencia con la que se comparará lo nuevo

- [x] T001 Exportar a un directorio temporal, fuera del repositorio, la configuración activa de la aplicación, su autenticación y las 11 tareas, con las órdenes de lectura `show` y `list` de `az containerapp` y `--subscription` explícita
- [x] T002 [P] Guardar una copia del fichero local `infra/np/main.bicepparam` del repositorio principal antes de cambiarlo

---

## Phase 2: Foundational

**Purpose**: la plantilla usa el entorno existente. Bloquea todas las historias

- [x] T003 En `infra/np/main.bicep`, añadir los parámetros `entornoId`, `appNombre` y `jobSufijo` (`@minLength(1)`, `@maxLength(3)`), sin valores por defecto y con `@description`, según `contracts/despliegue.md`
- [x] T004 En `infra/np/main.bicep`, quitar el recurso `cae`, el módulo `subred` y los parámetros `rgRed`, `vnetNombre`, `subredNombre` y `subredPrefijo`; usar `entornoId` en la aplicación, las tareas y `certificateId`; usar `appNombre` y `jobSufijo` en los nombres; actualizar los comentarios que citan nombres antiguos
- [x] T005 Borrar `infra/np/modules/subred.bicep` tras comprobar que nada más lo usa
- [x] T006 [P] En `infra/np/main.bicepparam.example`, añadir los tres parámetros con marcadores, quitar los cuatro de red y explicar que `dominios` va vacío hasta mover el dominio
- [x] T007 Compilar `infra/np/main.bicep` con `az bicep build` y comprobar en el resultado que no hay entornos ni subredes, y que ningún nombre de tarea pasa de 32 caracteres

**Checkpoint**: la plantilla compila sin crear entorno ni subred

---

## Phase 3: User Story 4 - Repetir el despliegue desde la documentación (Priority: P3)

**Goal**: la documentación y la CI describen el despliegue sobre un entorno existente

**Independent Test**: seguir el README con un `what-if` y ver que no propone entorno ni subred

- [x] T008 [P] [US4] Actualizar `infra/np/README.md`: tabla de roles, recursos nuevos, fases, variables `ACA_APP` y `ACA_JOB_SUFFIX`, primera puesta en marcha (acceso al almacén y dirección de inicio de sesión incluidos), nombre de la tarea de corrección con sufijo y enlace al procedimiento del dominio en `specs/034-shared-container-environment/quickstart.md`
- [x] T009 [P] [US4] En `.github/workflows/ci.yml`, actualizar el comentario del job `dev` sobre los nombres y `ACA_JOB_SUFFIX`, sin cambiar su lógica ni el valor por defecto `np`
- [x] T010 [P] [US4] Escribir `docs/adr/0025-entorno-de-contenedores-compartido.md` (entorno compartido, acceso al almacén por subred y registros técnicos) y añadir su línea en `docs/adr/README.md`
- [x] T011 [P] [US4] En `SPEC.md` §10.1, indicar que el entorno np usa un entorno de Container Apps compartido
- [x] T012 [US4] Ejecutar `pnpm lint && pnpm typecheck && pnpm test` y buscar nombres o identificadores reales en los ficheros cambiados respecto a `main` (FR-015)
- [x] T013 [US4] 🔒 Hacer commit de los ficheros anteriores y abrir el PR contra `main` con `GH_TOKEN="$GH_TOKEN_OLD" gh pr create`
- [ ] T014 [US4] 👤 Fusionar el PR y comprobar que el job `dev` de `.github/workflows/ci.yml` publica en la aplicación antigua. Si falla solo la prueba de rendimiento de `packages/reports/test/registros.int.test.ts`, relanzarlo

**Checkpoint**: lo antiguo tiene la última versión y la plantilla está en `main`

---

## Phase 4: User Story 1 - La aplicación funciona igual en el entorno compartido (Priority: P1) 🎯 MVP

**Goal**: aplicación nueva comprobada en la dirección propia del entorno, sin afectar a la antigua

**Independent Test**: apartado 4 de `quickstart.md`

- [ ] T015 [US1] Completar el fichero local `infra/np/main.bicepparam`: `entornoId`, `appNombre`, `jobSufijo`, `dominios = []`, `escrituraContactos` e `importFixApply`; quitar los cuatro de red
- [x] T016 [US1] Repetir las comprobaciones de R3 en `research.md`: puntos de servicio de la subred compartida y aplicaciones ya desplegadas en el entorno
- [x] T017 [US1] Ejecutar el `what-if` del apartado 2 de `quickstart.md` con la imagen y las opciones activas, y mostrar el resultado con cada modificación explicada
- [x] T018 [US1] 🔒 Tras la aprobación de T017, abrir el almacén a la subred compartida con el apartado 3 de `quickstart.md` y comprobar que sigue denegando el resto
- [x] T019 [US1] 🔒 Desplegar `infra/np/main.bicep` con los mismos valores del `what-if` aprobado, después de las 19:00 UTC y no en la madrugada del lunes (hecho el 2026-12-26 a las 10:26 UTC, antes de esa hora)
- [x] T020 [US1] 🔒 Añadir la dirección nueva al registro de Entra conservando las dos existentes (R5 de `research.md`)
- [x] T021 [US1] Hacer las comprobaciones de aplicación del apartado 4 de `quickstart.md`; el inicio de sesión lo completa la persona responsable
- [x] T022 [US1] Comparar la aplicación nueva con la referencia de T001 y aceptar solo las diferencias de R4 en `research.md`

**Checkpoint**: la aplicación nueva funciona y el dominio sigue en la antigua

---

## Phase 5: User Story 2 - Las tareas se ejecutan en el entorno compartido (Priority: P1)

**Goal**: 11 tareas equivalentes, con al menos una ejecución correcta

**Independent Test**: lanzar `cimavet-delta` y `weekly-reports` en el entorno compartido y ver que terminan bien

- [x] T023 [US2] Comparar las 11 tareas nuevas con la referencia de T001: tipo, horario, identidad, orden, límites y variables, según R4 de `research.md`
- [ ] T024 [US2] Lanzar las tareas nuevas `cimavet-delta` y `weekly-reports`, esperar a `Succeeded`, leer sus registros y descargar el reporte desde la aplicación nueva para comprobar que guarda en el almacén (FR-007), según el apartado 4 de `quickstart.md`
- [ ] T025 [US2] Tras el primer envío programado en horario de trabajo, comprobar que ninguna operación del outbox se ha enviado dos veces, con los registros de los dos juegos de tareas (SC-005 de `spec.md`)

**Checkpoint**: criterios de «Done when» de la petición cumplidos

---

## Phase 6: User Story 3 - Mover el dominio en la ventana elegida (Priority: P2)

**Goal**: procedimiento exacto entregado y, cuando se decida, ejecutado

**Independent Test**: cada paso indica la orden, el resultado esperado y cómo se deshace

- [ ] T026 [US3] Entregar en la conversación, fuera del repositorio, el apartado 5 de `quickstart.md` con los valores reales y la programación original de las 7 tareas
- [ ] T027 [US3] 👤 Preparar la ventana: bajar el TTL, igualar versiones y añadir el dominio a la aplicación nueva, según el apartado 5 de `quickstart.md`
- [ ] T028 [US3] 👤 Ejecutar la ventana: detener los horarios antiguos, cambiar el CNAME, emitir el certificado, comprobar y cambiar `ACA_APP` y `ACA_JOB_SUFFIX`, según el apartado 5 de `quickstart.md`
- [ ] T029 [US3] Después de la ventana, anotar el dominio y su certificado en `dominios` del fichero local `infra/np/main.bicepparam` y comprobar con un `what-if` que no se quita
- [ ] T030 [US3] Comprobar que la siguiente publicación de `.github/workflows/ci.yml` actualiza la aplicación y las 11 tareas nuevas

---

## Phase 7: Polish & Cross-Cutting Concerns

- [ ] T031 [P] 🔒 Actualizar en Confluence (PreVetCheck › Infraestructura np) los nombres nuevos, el entorno y el acceso al almacén
- [ ] T032 Comprobar que nada nuevo depende del entorno antiguo, ni en la configuración de la aplicación y las 11 tareas ni en el certificado tras la ventana (SC-008), y entregar el informe final: qué ha cambiado, qué no se ha podido comprobar, los pasos del dominio y los avisos de borrado del apartado 6 de `quickstart.md`

---

## Dependencies & Execution Order

- **Phase 1** → **Phase 2** → **Phase 3 (US4)** → **Phase 4 (US1)** → **Phase 5 (US2)** → **Phase 6 (US3)**.
- T004 depende de T003, y T005 y T007 de T004.
- T013 depende de T012; T015 en adelante, de T014.
- T018 depende de la aprobación de T017, y T019 de T018. T019 crea la aplicación y las tareas a la vez, así que US2 solo añade comprobaciones.
- T021 depende de T019 y T020.
- T027 depende de T021, T022, T023 y T024. T032 se entrega tras T026, sin esperar a la ventana, y se completa después de T030.

## Parallel Example: User Story 4

```text
T008 infra/np/README.md
T009 .github/workflows/ci.yml
T010 docs/adr/0025-entorno-de-contenedores-compartido.md
T011 SPEC.md
```

En las demás historias las tareas van en serie: actúan sobre los mismos recursos.

## Implementation Strategy

- **MVP**: hasta la fase 4. La aplicación nueva queda comprobada sin que el personal note nada.
- **Primera entrega**: el PR (T001–T013). No cambia nada en Azure hasta fusionarlo.
- **Segunda entrega**: despliegue y comprobaciones (T015–T026), con aprobación en cada 🔒.
- **Tercera entrega**: la ventana (T027–T030).
- Se puede parar en cualquier checkpoint: la aplicación antigua sigue funcionando.

## Phase 8: Convergence

- [x] T033 Documentar en el apartado 2 de `specs/034-shared-container-environment/quickstart.md` qué modificaciones de recursos existentes son esperables en el `what-if` per FR-006 (partial)

## Phase 9: Convergence

- [x] T034 Indicar en el apartado 5 de `specs/034-shared-container-environment/quickstart.md` la interrupción prevista, de hasta 20 minutos, y qué se ve mientras tanto per FR-013 (partial)
