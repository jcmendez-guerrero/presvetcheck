---
description: 'Task list for 028 — API como puerta principal, con contrato OpenAPI y acceso OAuth'
---

# Tasks: API como puerta principal, con contrato OpenAPI y acceso OAuth

**Input**: Design documents from `specs/028-api-first-oauth/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/api.md](contracts/api.md), [contracts/acceso.md](contracts/acceso.md), [quickstart.md](quickstart.md)

**Tests**: included. The constitution (II. Testing discipline) and AGENTS.md require them. Write each test before its
implementation and see it fail. Test data is always invented; Entra is always the injected `auth.verificar`.

**Organization**: tasks are grouped by user story. US1 and US2 are P1, US3 is P2 and US4 is P3. US3 builds the shared
client access; US4 adds what only services need.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1–US4 from spec.md
- Paths are repo-relative. R-numbers point to [research.md](research.md).
- «Client» means an agent or a service («cliente automático»).

---

## Phase 1: Setup

**Purpose**: a clean base, and the Azure answers that can change the design.

- [x] T001 Update this branch from `origin/main`; check the next free migration number in `packages/db/migrations/` and ADR number in `docs/adr/` across branches (done: ADR-21 was taken, so this is ADR-22; 0028 is used on two other branches, so check 0029 again before PR 2), and correct [plan.md](plan.md) if they moved
- [x] T002 [P] Add «cliente automático», «acto reservado», «agente», «área de datos» and «apunte de acceso» to `docs/glosario.md`
- [ ] T003 [P] **Person with Azure access, not an agent**: right after PR 1 reaches the test environment, sign in with each role from a browser, as the first part of section 7 of `specs/028-api-first-oauth/quickstart.md` says (R12). If a session is refused, the log gives its claim names, never values: record them in Confluence, revert and fix R2
- [ ] T004 [P] **Person with Azure access, not an agent**: run the second part of section 7 of `specs/028-api-first-oauth/quickstart.md` in the test environment, with test data only (R12). Record the results in Confluence, never in the repo. If tokens from other apps reach the API neither in `Authorization` nor with `azp` and `scp` in the platform header, stop US3 and US4 and rethink R2. If the header of an agent or a service uses names that T003 did not show, add them to `clasificarIdentidad()` and to `apps/api/test/auth.test.ts` before starting US3

**Checkpoint**: T003 blocks **promoting** T008 beyond the test environment: without it, staff could be locked out. T004 blocks US3 and US4
only.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: the API knows who is calling, no route is open by accident, and describing a response cannot silently hide a
field. It is safe to release alone, and worth releasing early.

- [x] T005 Write `docs/adr/0022-api-para-agentes-y-servicios.md`, in Spanish, before the code it decides: Entra as issuer, the three identities, the map of opened operations, omission by default, removal kept in the app and how a contract change is declared; add it to `docs/adr/README.md` (constitution, «Workflow and quality gates»)
- [x] T006 Add the error codes of [contracts/api.md](contracts/api.md) to `packages/shared/src/errors.ts`, their Spanish texts to `packages/shared/src/i18n/errores.es.json` and their HTTP status (400, 403, 409, 412, 422, 428, 429) to `apps/api/src/plugins/errores.ts`; extend `apps/api/test/errores.test.ts`
- [x] T007 Write failing table-driven tests in `apps/api/test/auth.test.ts` for `clasificarIdentidad(claims, clientIdPropio)`: every row of the R2 table, through `Authorization` and through `x-ms-client-principal`; an app-only token with role `empleado` is a service with empty `roles`; `scp` with a foreign `azp` is an agent; no `azp`, `scp` or `idtyp` in a Bearer is refused; a browser session is still a person with the same `id`, `roles` and `mfa`. Give the existing Bearer fixtures the claims of a real person token (`azp`, `scp`). Cover the long claim names of the platform header too, with invented values and the names T003 found: an agent or a service must never come out as a person because of them (R2)
- [x] T008 Implement `clasificarIdentidad()` and extend `Usuario` with `tipo` in `apps/api/src/plugins/auth.ts` ([data-model.md](data-model.md), «Identidad de la petición»); `cliente` arrives with US3, because until then it would always be empty: agents and services get 403 `CLIENTE_NO_AUTORIZADO`; `AUTH_MODE=dev` keeps giving a person; make T007 pass. Read `azp`/`appid`, `scp` and `idtyp` under every name T003 found. After releasing to the test environment, sign in with each role (T003) before promoting it (FR-010, SC-007)
- [x] T009 Write failing tests in `apps/api/test/acceso.test.ts`: walk every registered route without identity and expect 401, except the closed list of contracts/api.md and the QR routes; include `/api/docs`, its assets and `/api/openapi.json`; a non-public route that declares neither roles nor `soloIdentidad` stops the app from starting; a person with no role gets no data
- [x] T010 In `apps/api/src/app.ts` register authentication before Swagger, and in `apps/api/src/plugins/auth.ts` remove the contract and docs from `PUBLICAS`, make `requiereRol()` expose its roles, add `soloIdentidad` and the `onRoute` check (R4). Declare access on every route that lacks it in `apps/api/src/rutas/*.ts` **without changing who can use it today**; make T009 pass (depends on T008)
- [x] T011 [P] Create `packages/shared/src/privacidad.ts` with the `personal` mark (`false`, `'titular'`, `'profesional'`, `'libre'`) as typed zod metadata, and the `FechaHora` helper that turns `Date` into ISO text; test in `packages/shared/test/privacidad.test.ts` that the mark survives `.optional()`, `.nullable()` and `.extend()`; export from `packages/shared/src/index.ts` (R7, R8). A `uuid` needs a mark too (R8)
- [x] T012 In `apps/api/src/contrato.ts`, wired in `app.ts`, wrap the serializer so that with `NODE_ENV=test` it fails, naming the path but not the value, when a handler returns a field its schema does not describe, nested ones included; in production it drops the field (FR-003). Test both in `apps/api/test/contrato.test.ts` (R7)

**Checkpoint**: `pnpm lint && pnpm typecheck && pnpm test` passes and people notice nothing.

---

## Phase 3: User Story 1 — Contrato completo y fiable (Priority: P1)

**Goal**: anyone can read the contract and know what to ask, with which permission, and what comes back.

**Independent Test**: sections 1 and 2 of [quickstart.md](quickstart.md); validate the real responses of a medicine query
and of a month of receptions against the contract alone.

### Tests

- [x] T013 [US1] Extend `apps/api/test/contrato.test.ts` with failing checks: every operation has a unique `operationId`, a Spanish summary, a described response, its errors and who can use it; the generated contract equals `apps/api/openapi.json`; it contains no real tenant or client ID. Operations without a described response go in an explicit `SIN_DESCRIBIR` list that must match reality exactly, so it can only shrink. No `/api` route may be hidden from the contract except the one that serves it (FR-006)

### Implementation

- [x] T014 [US1] In `apps/api/src/contrato.ts` extend the Swagger `transform`: `operationId` from method and route, common errors in the shape of `errores.ts`, roles in `x-roles`, the OAuth scheme with `{tenant}` as placeholder, and `deprecated` with `x-sunset` when a route declares it (R6). The contract served by the app fills in the tenant
- [x] T015 [US1] Add the 34 missing Spanish summaries in `apps/api/src/rutas/*.ts` and regenerate `apps/api/openapi.json` with `pnpm --filter @mmx/api openapi`
- [x] T016 [US1] In `.github/workflows/ci.yml`, job `calidad`, fail when regenerating `apps/api/openapi.json` changes it (T013 checks it in the same job), and compare it with the base branch using the `oasdiff` image pinned by digest and without network, with declared exceptions in `apps/api/oasdiff-ignore.txt`. Changes are declared as ADR-22 says, with the 90-day rule (FR-004, FR-005)

Describe the responses. Each task creates its schema file in `packages/shared/src/schemas/respuestas/`, reuses the existing
schemas, marks **every** free text and `uuid` with `personal` (T011), wires the schema into the route, removes its operations from
`SIN_DESCRIBIR` and regenerates the contract. Start with what clients will use:

- [x] T017 [US1] `medicamentos.ts`: the 8 operations of `apps/api/src/rutas/medicamentos.ts`
- [x] T018 [US1] `recepciones.ts`: the `/api/recepciones*` operations of `apps/api/src/rutas/operativa.ts`
- [x] T019 [US1] `recetas.ts`: the 11 operations of `apps/api/src/rutas/recetas.ts`, including evaluation with `motivos` and `reglaVersion` (FR-022)
- [x] T020 [US1] `sustituciones.ts` and `pedidos.ts`: the `/api/sustituciones*` and `/api/pedidos*` operations of `apps/api/src/rutas/operativa.ts`
- [x] T021 [US1] `retiradas.ts`: the 6 operations of `apps/api/src/rutas/retiradas.ts`
- [x] T022 [US1] `trazabilidad.ts`: the 2 operations of `apps/api/src/rutas/trazabilidad.ts`, declaring JSON and file formats
- [x] T023 [US1] `conciliacion.ts` and `pendientes.ts`: the conciliation, ticket and discrepancy operations of `apps/api/src/rutas/registros.ts`, and `GET /api/pendientes`

**Checkpoint**: everything clients will use is described. US2 can start.

- [ ] T024 [US1] `operativa.ts`: what is left in `apps/api/src/rutas/operativa.ts` (dispensations, outbox, Siweb movements, retrospective movements)
- [ ] T025 [US1] `registros.ts`: registers, imports and `/api/demo/tpv` in `apps/api/src/rutas/registros.ts`, and `apps/api/src/rutas/reportes.ts`
- [ ] T026 [US1] `admin.ts`: every operation of `apps/api/src/rutas/admin.ts`
- [ ] T027 [US1] `asistente.ts` and `sistema.ts`: `apps/api/src/rutas/asistente.ts`, `apps/api/src/rutas/movil.ts` and `apps/api/src/rutas/sistema.ts`, declaring event streams as such
- [ ] T028 [US1] Delete `SIN_DESCRIBIR` from `apps/api/test/contrato.test.ts` and run the whole Playwright suite in `apps/web/e2e/` with `EXTRACTOR=fake`: no screen lost a field (SC-001)

**Checkpoint**: US1 complete.

---

## Phase 4: User Story 2 — Datos personales bajo control (Priority: P1)

**Goal**: no client can receive personal data, and every read of owner data by a person leaves a trace.

**Independent Test**: section 3 of [quickstart.md](quickstart.md), with invented sentinel values in every personal field.

### Tests

- [x] T029 [P] [US2] Write failing tests in `packages/shared/test/privacidad.test.ts` for the pure walk: omits each mark, at any depth, in arrays, unions and nullable values; omits unmarked text and unmarked uuids; keeps numbers, dates, enums and booleans; reports whether anything was omitted and whether owner data was present; on input, names the personal field and never its value; does not change the original object
- [x] T030 [P] [US2] Write failing tests in `apps/api/test/privacidad.test.ts`: opened operations have no unmarked text or `uuid`, IDs that point to the owner, the vet or staff are marked personal, and there is no `unknown`, `any` or schemaless `record`; a person's read of owner data, of a prescription image or of an export that carries it leaves one `acceso_api` row with who, when, operation and record, and nothing personal; if that row cannot be written the response is an error without data; no API response can be cached; technical logs and errors contain no sentinel

### Implementation

- [x] T031 [US2] Implement the walk in `packages/shared/src/privacidad.ts`; make T029 pass (R8)
- [x] T032 [US2] Create `apps/api/src/acceso.ts` with the 33 current operations opened in [contracts/acceso.md](contracts/acceso.md), each with area and `leer` or `escribir`. Extend `apps/api/test/acceso.test.ts`: every key is a registered route, and the map matches the two tables of that document except the rows marked «nueva», which arrive in T047
- [x] T033 [US2] Write migration `packages/db/migrations/0029_api_clientes.sql` with `cliente_api`, `acceso_api` and `idempotencia_api`, and `version` on `recepcion` and `pedido_pendiente` ([data-model.md](data-model.md)); append-only guard with purge after 1 year as in 0016; `mmx_app` without `UPDATE` or `DELETE` on `acceso_api` outside the purge. Add `packages/db/src/schema/api.ts` and the two columns in `packages/db/src/schema/entradas.ts` and `packages/db/src/schema/recetas.ts`
- [x] T034 [US2] Test the guards, the grants and the purge limit in `packages/db/test/postgres.int.test.ts` (depends on T033)
- [x] T035 [US2] Create `apps/api/src/plugins/clientes.ts` with the `preSerialization` step: for people, record in `acceso_api` when the walk finds owner data; for clients, omit and add `X-Datos-Omitidos: personales`. Declare owner data by hand on routes that send images or files. Make T030 pass (R8, R9)
- [x] T036 [US2] Send `Cache-Control: no-store` on every `/api` response from `apps/api/src/app.ts`, and remove the 5-minute caches in `apps/api/src/rutas/recetas.ts` and `apps/api/src/rutas/operativa.ts` (FR-029, R14)
- [x] T037 [US2] In the `transform` of `apps/api/src/contrato.ts` add `x-personal`, `x-area` and `x-modo` (an operation without `x-area` is for people only), and make personal fields optional in opened operations; extend `apps/api/test/contrato.test.ts` to check them against `apps/api/src/acceso.ts` (FR-002); regenerate `apps/api/openapi.json`
- [x] T038 [US2] Purge `acceso_api` after 1 year and `idempotencia_api` after 30 days in `apps/worker/src/jobs/retencion.ts`; test in `apps/worker/test/jobs.test.ts` with an injected clock

**Checkpoint**: US2 complete. Nothing is open to clients yet.

---

## Phase 5: User Story 3 — Un agente consulta y prepara trabajo (Priority: P2)

**Goal**: a person's agent reads what both may see and prepares drafts the person finishes in the app.

**Independent Test**: section 4 of [quickstart.md](quickstart.md).

**Needs**: T004 answered, and US2 complete.

### Part A — Client access and reading

- [ ] T039 [US3] Write failing tests in `apps/api/test/clientes.test.ts` with a registered agent: `API_CLIENTES=off` refuses it and leaves people alone; unregistered, removed or of another type gives `CLIENTE_NO_AUTORIZADO`; a missing permission gives `PERMISO_INSUFICIENTE` naming it; the person's role still limits it; removal works on the very next request; request 121 in a minute gives 429 with `Retry-After` and one refusal row per minute; every request, refused ones included, leaves its row, except that an unregistered program leaves at most one per minute and person; a manual-entry prescription follows the represented person's right to open it. Searches: a DNI or NIE as the whole text or as one word gives `DATO_PERSONAL_NO_ADMITIDO`; searching tickets by a name that is only in the notes returns nothing (FR-028)
- [ ] T040 [US3] In `apps/api/test/clientes.test.ts`, walk all the reserved operations as an agent with every permission and every role, and expect `ACTO_RESERVADO` and no business data changed (SC-005); walk all the readable ones with sentinels and expect none back (SC-004)
- [ ] T041 [P] [US3] Add `API_CLIENTES` (`off` | `lectura` | `escritura`, default `off`) to `packages/shared/src/config.ts`, `.env.example`, `AGENTS.md` and `infra/np/main.bicep`; test the default in `packages/shared/test/config.test.ts` (R5)
- [ ] T042 [US3] In `apps/api/src/plugins/clientes.ts` add the checks in the order of [contracts/api.md](contracts/api.md): switch, registration read on every request without cache, limit counted from `acceso_api`, opened operation, permission (and `scp` with `datos.leer` or `datos.escribir`), then the usual `requiereRol`. Write the access row before sending; if it fails, send no data. Make T039 and T040 pass
- [ ] T043 [US3] Give client calls their author, `agente:{clave}:{oid}` or `servicio:{clave}`, in `ctx()` of `apps/api/src/rutas/comun.ts`; test that a person's author does not change (R10)
- [ ] T044 [US3] Create `GET /api/admin/clientes` and `PUT /api/admin/clientes/:appId` in `apps/api/src/rutas/clientes.ts` and `apps/api/src/servicios/clientes.ts`: administration only, MFA on the `PUT`, audit entries for registering, changing and removing, last use in the list, no write permission in areas that do not allow it, no app ID in logs. Test in `apps/api/test/clientes.test.ts` (FR-012, FR-031)
- [ ] T045 [US3] Write failing tests, then add `GET /api/recetas` to `apps/api/src/rutas/recetas.ts` and `apps/api/src/servicios/recetas.ts` as described in contracts/api.md: dates, state, pages, no owner or vet for anyone, manual entries only for who can open them. If specs/024 is already merged, extend its search instead (R13)
- [ ] T046 [P] [US3] Write failing tests in `packages/reports/test/movimientos-api.test.ts`, then create the field-based movements in `packages/reports/src/movimientos-api.ts` from `RegistrosService`: totals equal to the current registers for the same period, stable order across pages (R13)
- [ ] T047 [US3] Add `GET /api/movimientos` to `apps/api/src/rutas/registros.ts`: 366 days and 100 rows at most, `psicotropos:leer` required to see psychotropics, `psicotroposOmitidos` otherwise; add this one and `GET /api/recetas` to `apps/api/src/acceso.ts` (depends on T045, T046)
- [ ] T048 [US3] Page `GET /api/pedidos`, `GET /api/retiradas`, `GET /api/pendientes` and `GET /api/conciliacion/tickets` for clients, 100 rows at most, with date filters on the first two, in `apps/api/src/rutas/operativa.ts`, `apps/api/src/rutas/retiradas.ts` and `apps/api/src/rutas/registros.ts`; the screen's calls keep their current result (FR-020). Check that the searches for medicines and lots have a cap of 100 or less and say when there is more, and add it where missing
- [ ] T049 [US3] Apply the reading differences of contracts/api.md: for clients `POST /api/recetas/:id/evaluar` passes `persistir = false` and refuses `forzados`, `fechaReferencia` and `retrospectivo` in `apps/api/src/rutas/recetas.ts`; `GET /api/trazabilidad/recorrido` accepts only `formato=json` in `apps/api/src/rutas/trazabilidad.ts`. Test that the saved evaluation and `audit_event` do not change. For clients, `GET /api/conciliacion/tickets` returns only tickets whose number contains the text, in `apps/api/src/rutas/registros.ts`, and every text search refuses a DNI or NIE with the existing `dniNieValido()`
- [ ] T050 [US3] Write failing tests in `apps/api/test/clientes-psicotropos.test.ts`, then require `psicotropos:leer` in every opened area except `medicamentos`: without it those lines are left out with `psicotroposOmitidos: true`, and a query on a single psychotropic, or a write on one, gives `PERMISO_INSUFICIENTE`; a medicine whose status is unknown counts as one. People see no change. Put the rule once in `apps/api/src/plugins/clientes.ts` (R15)

**Checkpoint**: agents can read with `API_CLIENTES=lectura`. Release here before starting to write.

### Part B — Writing

**Needs**: specs/023 merged, for `contieneDni()` in `packages/domain/src/dni.ts`. Do not copy it.

- [ ] T051 [US3] Write failing tests in `apps/api/test/clientes-escritura.test.ts`: 100 repeats leave one record and the same answer; same key with other content gives 422; a 4xx frees the key; an ambiguous failure stays in progress and gives 409; no key gives 400; no `If-Match` gives 428 and an old one 412; a repeat with its original `If-Match` returns the first result, not 412; with `lectura` every write gives `PERMISO_INSUFICIENTE`; the `version` in the order list works as `If-Match`; a request stuck in progress is resolved with a new key; `contactoTutor`, a DNI or a NIE in free text gives 422 with the field and not the value; no Siweb360 call is made. In `apps/api/test/privacidad.test.ts` check that no operation gives a person a full DNI except the controlled route of specs/023 (FR-026)
- [ ] T052 [US3] Write failing tests in `apps/api/test/recepciones-version.test.ts`: every change to a reception or its lines, by anyone, raises `version`; adding, accumulating and deleting a medicine line each leave an audit entry; finalising turns a client `empleado` into the person on the reception and its lines, and leaves people's as they are
- [ ] T053 [US3] In `apps/api/src/servicios/recepciones.ts` check state and version inside the transaction of `editar`, `descartar`, `anadirLinea`, `editarLinea`, `eliminarLinea`, `vincularSku` and `finalizar`, and raise `version`; pass `ContextoPeticion` to `eliminarLinea` and audit the three missing line changes; set `empleado` when finalising. Adapt `apps/api/src/rutas/operativa.ts`; make T052 pass (R10, R11, R14)
- [ ] T054 [US3] Do the same for order state changes in `apps/api/src/rutas/operativa.ts`: change, `version` and audit entry in one transaction; `finalizar` also raises the version of the orders it marks as received. Also put linking and unlinking a ticket and their audit entry in one transaction in `apps/api/src/servicios/conciliacion.ts`; test that a failed audit entry leaves no change
- [ ] T055 [US3] In `apps/api/src/plugins/clientes.ts` add `Idempotency-Key` for `POST` operations marked `escribir`, resolved before `If-Match`, storing the response already without personal data; `ETag` on receptions and orders, and `version` in the rows of their lists; and the check of personal fields and free text on input (R8, R11)
- [ ] T056 [US3] Apply the writing differences of contracts/api.md in `apps/api/src/rutas/operativa.ts` and `apps/api/src/servicios/recepciones.ts`: optional `distribuidorId` in `EditarRecepcionDto`; clients cannot name a supplier, attach `documentoId` or use `confirmarDuplicado`. Make T051 pass (depends on T053, T054, T055)
- [ ] T057 [US3] Test two simultaneous edits, an edit against a finalisation, and two simultaneous requests with one key in `apps/api/test/clientes.int.test.ts` with Testcontainers; add its `test:int` script to `apps/api/package.json` if missing
- [ ] T058 [US3] Return `preparadoPor`, the client's name taken from `audit_event`, in the reception, substitution and order responses of `apps/api/src/rutas/operativa.ts`, in the linked prescriptions of a ticket in `apps/api/src/rutas/registros.ts`, and in `packages/shared/src/schemas/respuestas/`
- [ ] T059 [US3] Show «Preparado por {nombre}», as text and before the finalise or confirm button, in `apps/web/src/paginas/recepciones.tsx`, `apps/web/src/paginas/sustitucion.tsx`, `apps/web/src/paginas/pendientes.tsx`, `apps/web/src/componentes/ticket-multi-rx.tsx` and `apps/web/src/componentes/tras-dispensar.tsx`; explain it in `packages/shared/src/ayuda/secciones.ts`; cover it in `apps/web/e2e/preparado-por.spec.ts` (FR-017e)

**Checkpoint**: US3 complete.

---

## Phase 6: User Story 4 — Un servicio accede por sí mismo (Priority: P3)

**Goal**: a company service in Azure reads or prepares drafts with its own identity and no stored secret.

**Independent Test**: section 5 of [quickstart.md](quickstart.md).

**Needs**: Part A of US3; Part B only for writing.

- [ ] T060 [US4] Write failing tests in `apps/api/test/clientes-servicio.test.ts`: `existencias:leer` reads stock and is refused elsewhere, naming the permission; a service without the `servicio` role is refused; with `empleado` or `admin` assigned in Entra it still cannot dispense; it never opens manual-entry prescriptions; its writes are signed `servicio:{clave}`; a removed service is refused on the next request
- [ ] T061 [US4] In `apps/api/src/plugins/auth.ts` and `apps/api/src/plugins/clientes.ts` require the `servicio` application role, and let a service through `requiereRol` only on opened operations it has permission for; make T060 pass
- [ ] T062 [P] [US4] Describe in `infra/np/README.md` how to register an agent and a service: v2 tokens, `idtyp`, `datos.leer` and `datos.escribir`, the `servicio` role, managed identity without secrets, and the `PUT` that registers it. Placeholders only, no real IDs. Add `allowedApplications` to `infra/np/main.bicep` as an unversioned parameter only if T004 showed it is needed

**Checkpoint**: US4 complete.

---

## Phase 7: Polish & cross-cutting

- [ ] T063 [P] Check `docs/adr/0022-api-para-agentes-y-servicios.md` against what was built, correct what changed and link it from ADR-06 in `docs/adr/`
- [ ] T064 [P] Update §7 and §9 of `SPEC.md`: clients, reserved acts, `acceso_api` and its retention
- [ ] T065 [P] Measure SC-008 in the local environment as section 6 of `specs/028-api-first-oauth/quickstart.md` says, in about a minute, and record the figures in the PR
- [ ] T066 Have someone outside the project follow `specs/028-api-first-oauth/quickstart.md` with only the contract and a registered client: first correct query in under 30 minutes (SC-002)
- [ ] T067 Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:int` and `pnpm build`, and all of `specs/028-api-first-oauth/quickstart.md`; check that no real ID, name or e-mail is in the diff
- [ ] T068 **Person, before turning it on in production**: review the data-processing record (RAT), confirm the 1-year retention of `acceso_api`, register each client in Entra and check that access tokens last no more than 90 minutes. Then move `API_CLIENTES` in `infra/np/main.bicep` to `lectura`, and later to `escritura`

---

## Dependencies & Execution Order

```text
Setup (T001–T002) ─▶ Foundational (T005–T012) ─▶ US1, up to T023 ─▶ US2 ─▶ US3 A ─▶ US3 B
                                                      │               ▲       │        ▲
                                                      └▶ T024–T028    │       └▶ US4   │
T003 (browser session) ─▶ promotion of T008
T004 (other apps) ────────────────────────────────────────────────────┘                │
specs/023 merged ──────────────────────────────────────────────────────────────────────┘
```

- US1 needs only the foundation. US2 needs the responses of T017–T023, because the marks live in them.
- T024–T028 can go alongside US2 and US3.
- US4 needs Part A of US3; it can be delivered before Part B, as read-only.

### Pull requests

| PR ([plan.md](plan.md)) | Tasks                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------- |
| 0                       | T003 before promoting PR 1, T004 before PR 4 (no code)                                 |
| 1                       | T001, T002, T005–T016                                                                  |
| 2                       | T017–T023, T029–T038                                                                   |
| 3                       | T024–T028                                                                              |
| 4                       | T039–T050, T060–T062                                                                   |
| 5                       | T051–T059                                                                              |
| Last                    | T063–T068; SPEC paragraphs can also go with the PR they describe; the ADR goes in PR 1 |

### Parallel opportunities

- **Setup**: T002, T003 and T004.
- **Foundational**: T011 alongside T006–T010.
- **US1**: the response tasks share `openapi.json` and `SIN_DESCRIBIR`, so they are not marked [P]. Different people can take
  different route files if they regenerate the contract when merging. T018, T020 and T024 share `operativa.ts`; T023 and
  T025 share `registros.ts`.
- **US2**: T029 and T030.
- **US3**: T041 and T046 alongside T039.
- **US4**: T062 alongside T060.
- **Polish**: T063, T064 and T065.

---

## Implementation Strategy

1. **MVP**: Setup, Foundational and US1. It gives a complete contract and closes today's gap where a service with a staff
   role passes for a person. Nothing is opened.
2. **US2**, before any client exists.
3. **US3 Part A and US4**, read-only, with `API_CLIENTES=lectura`.
4. **US3 Part B**, once specs/023 is merged and reading has worked for a while.

Stop at each checkpoint, run the project checks and release. With `API_CLIENTES=off` every PR can go to production.

## Phase 8: Convergence

Gaps in the code that no open task above covers. Each one says when it has to be done.

- [x] T069 Before T017: make the end-to-end run fail on undescribed fields too. `apps/web/playwright.config.ts` starts the API with `NODE_ENV=development`, where `apps/api/src/app.ts` uses the serializer that drops the field in silence, so T028 would not notice a field lost on a screen. Use the strict serializer whenever `NODE_ENV` is not `production`, and test it in `apps/api/test/contrato.test.ts` per FR-003 and plan: risk «Describir una respuesta quita un campo que usa la pantalla» (partial)
- [ ] T070 With T028: extend the check of T030 from the opened operations to every operation, inputs and responses, so that any text or `uuid` without a `personal` mark fails in `apps/api/test/privacidad.test.ts`. Until then, an unmarked owner field in an operation for people only would be read without leaving its trace per FR-023, US2/AC4 and FR-027 (missing)
- [ ] T071 Before T028: describe in the contract the body of the 8 `multipart/form-data` operations of `apps/api/src/rutas/recetas.ts`, `apps/api/src/rutas/operativa.ts`, `apps/api/src/rutas/registros.ts` and `apps/api/src/rutas/movil.ts` (parts, accepted types and limits); today `apps/api/openapi.json` gives them no `requestBody`. Make `apps/api/test/contrato.test.ts` fail when an operation that declares `consumes` has none per FR-002 and US1/AC1 (partial)
- [ ] T072 With T017–T027: say in the contract which stable error codes each operation can return, beyond the common ones. Today `error.code` is free text and everything except 400, 401, 403 and 404 falls into `default`. Take the codes from `CODIGOS_ERROR` and the status from `estadoHttp()`, in `apps/api/src/contrato.ts`, and check in `apps/api/test/contrato.test.ts` that every declared code exists per FR-002 and US1/AC1 (partial)
- [ ] T073 With T048: page `GET /api/trazabilidad/recorrido`, with date filters, and `GET /api/medicamentos/:nregistro/equivalentes` for clients, 100 rows at most and saying when there is more; both return everything today and T048 does not name them. The balance and the warnings of the history still cover all its movements, and the screen's calls keep their current result per FR-020 (missing)
- [ ] T074 Before T028: declare in the contract the conditions that a handler checks beyond the route's roles: MFA in `PUT /api/admin/asistente/consumo/limite` and `POST /api/admin/reglas/:id/aprobar`, administration with MFA for the full ID number in `POST /api/registros/dni/*` (specs/023), and the right to open manual-entry prescriptions. Today `x-roles` is the only thing the contract says, except for one summary that mentions MFA per FR-002 (partial)
- [x] T075 Give the error format of `contracts/api.md` to an unknown `/api` address: `apps/api/src/app.ts` answers only `{ error: { code } }`, without `mensaje` or `detalles`, and with no `WEB_DIST_DIR` it answers in Fastify's own format, which repeats the requested address. Test both cases, in `apps/api/test/acceso.test.ts` and `apps/api/test/estaticos.test.ts`, per FR-002 and FR-028 (contradicts)
- [x] T076 Make the `onRoute` check of `apps/api/src/plugins/auth.ts` also stop the app when a route outside `/api` is registered, except the static files of the web app: today such a route would be public and missing from the contract, and nothing would say so. No route does it now. Test it in `apps/api/test/acceso.test.ts` per FR-006, FR-007 and FR-008 (partial)

## Phase 9: Convergence

Gaps found after Phase 8 that no open task above covers. T077 and T078 go before releasing the first PR.

- [x] T077 CRITICAL: keep the query text out of the technical log. Fastify logs the whole address of every request, so what someone types in `GET /api/conciliacion/tickets?search=` reaches the log; `REDACCION` in `apps/api/src/app.ts` only covers headers and named fields. Log the address without what follows `?`, for every route, and test with an invented name and phone, in `apps/api/test/errores.test.ts`, that neither appears per Constitution III and FR-028 (contradicts)
- [x] T078 Stop sending the ID token from the web app: with the Azure token store on, `apps/web/src/lib/auth.tsx` sends it as `Bearer`, `clasificarIdentidad()` refuses it and nobody could get in. The platform header already identifies the person. Correct the comment in that file and the last line of R2 in `specs/028-api-first-oauth/research.md`, which says the web app does not use it, and check in `apps/web/e2e/sesion.spec.ts` that `/api/me` is requested without `Authorization` per FR-010 and SC-007 (contradicts)
- [ ] T079 Before T048 and T049: send the text of the ticket search in the body, as `POST /api/trazabilidad/buscar` already does, instead of in the address of `GET /api/conciliacion/tickets`, which also searches the ticket notes. Change `apps/api/src/rutas/registros.ts`, `apps/web/src/paginas/pendientes.tsx` and the operation's row in `contracts/acceso.md` and `contracts/api.md`; T048 and T049 then apply to the new operation. Declare the change in `apps/api/oasdiff-ignore.txt`; no client uses it yet, so the 90 days do not apply per FR-028 and the edge case «Datos personales en una dirección o un filtro» (contradicts)
- [ ] T080 Before T042: tell an expired access apart from an invalid one in `apps/api/src/plugins/auth.ts`. Both answer «Token no válido» today; with an expired one, keep 401 `NO_AUTORIZADO` and say that it has expired and must be renewed. Test it in `apps/api/test/auth.test.ts` per the edge case «Acceso caducado a mitad de una consulta por partes» (partial)

## Phase 10: Convergence

Gaps found in the review after Phase 9 that no open task above covers. Both go in the first PR.

- [x] T081 Refuse to start in production with `AUTH_MODE=entra` and without `AUTH_EASYAUTH=true`, in `packages/shared/src/config.ts`: since T078 the platform header is the only way in for the web app, so without it the app starts and nobody can get in. Test both cases in `packages/shared/test/config.test.ts`, update the production configurations of the existing tests and say it in `.env.example`. `infra/main.bicep` and `infra/np/main.bicep` already set it, also for the jobs, per FR-010 and the constitution's startup checks (partial)
- [x] T082 Give the error format of `contracts/api.md` to an address with a broken `%` code, such as `/api/recetas/%zz?q=Ana`: Fastify refuses it before `registrarErrores()` runs and repeats the whole address in English. Answer 400 `VALIDACION` through the `frameworkErrors` option in `apps/api/src/app.ts`, and test in `apps/api/test/errores.test.ts` that neither the answer nor the log has the text of the search per FR-002 and FR-028 (contradicts)

## Phase 11: Convergence

Gaps found in the review of the second block that no open task above covers. T083, T084 and T085 go before merging this branch.

- [x] T083 CRITICAL: right before merging, and after T084, give `packages/db/migrations/0029_api_clientes.sql` the next free number and, in `packages/db/migrations/meta/_journal.json`, a `when` higher than every migration in `main`. Another branch has its own 0029 with the same `when` (1795300000000), and Drizzle skips without warning any migration that is not newer than the last one applied: `acceso_api` would not exist and prescriptions with owner data would not open. Check in `packages/db/test/` that `when` strictly increases along the journal, and update the number in `data-model.md` and `plan.md` per Constitution III and FR-027 (contradicts)
- [x] T084 Bring `origin/main` into this branch and solve its conflicts (11 files). Add to the described responses what `main` now sends: `contactos` in `GET /api/pendientes` (`packages/shared/src/schemas/respuestas/pendientes.ts`) and `avisos` in the confirmation of a prescription (`ConfirmacionGuardada` in `packages/shared/src/schemas/respuestas/recetas.ts`); in production an undescribed field is dropped in silence. Mark their texts with `personal`, give `GET /api/analisis/descarga` its file formats, describe any new operation that still has no response instead of adding it to `apps/api/test/sin-describir.ts`, classify the new operations in `contracts/acceso.md`, regenerate `apps/api/openapi.json` and run every check, Playwright included, per FR-003, FR-004 and FR-017c (partial)
- [x] T085 Accept in the `historial` of `SustitucionRespuesta` (`packages/shared/src/schemas/respuestas/sustituciones.ts`) the states that no longer exist: `VALIDADA` was removed from `EstadoSustitucion` without changing the saved rows, and a substitution that has it in its history now answers 500. Use `TextoPublico` there and keep the list for the current `estado`. Test it in `apps/api/test/respuestas.test.ts` with an old row per FR-003 and FR-010 (partial)
- [ ] T086 With T042: declare the response header `X-Datos-Omitidos` in the opened operations of the contract, in `apps/api/src/contrato.ts`; today the API sends it and only `contracts/api.md` mentions it, so whoever reads just the contract cannot know that data was left out. Check it in `apps/api/test/contrato.test.ts` per FR-002, FR-025 and US2/AC1 (partial)
