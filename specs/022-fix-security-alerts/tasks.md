# Tasks: Corrección de las alertas de seguridad abiertas (diciembre de 2026)

**Input**: Design documents from `specs/022-fix-security-alerts/`

**Prerequisites**: plan.md, spec.md, research.md, quickstart.md (no hay data-model.md ni contracts/: no cambian datos ni interfaces)

**Tests**: solo se añade el caso patológico que exige FR-006. El resto se comprueba con las suites existentes, sin
modificar sus resultados esperados (FR-011).

**Organization**: por historia de usuario. US1 y US2 son P1; US3 es P2.

**Entrega** (FR-010), en 2 PR que salen de `origin/main`:

- **PR 1**, rama `022-fix-security-alerts`: todas las tareas salvo las marcadas como PR 2. Incluye esta carpeta de spec.
- **PR 2**, rama `022-fix-fraccion-regex`: T009 a T011.

**Entorno**: Node 22 (`nvm use`) y pnpm 9.15.9. Si Docker funciona con Colima, `pnpm test:int` necesita
`DOCKER_HOST=$(docker context inspect --format '{{.Endpoints.docker.Host}}')` y
`TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`.
La prueba «rendimiento con 5 años de registros» de packages/reports agotó su límite en el ensayo, con Docker saturado. En
T011 y T019 ya pasa en local; T021 y T022 exigen que pase también en la integración continua.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (otro fichero, sin dependencias pendientes)
- **[Story]**: historia a la que pertenece (US1…US3)

**Refrescar el bloqueo** (research R2), usado en T003 y T013: añadir a `pnpm.overrides` de `package.json` los forzados
temporales que indique la tarea, ejecutar `pnpm i --lockfile-only`, quitar solo esos forzados y ejecutar `pnpm i`. No usar
`pnpm update`: modifica entradas ajenas. Los forzados temporales no se versionan.

---

## Phase 1: Setup

- [X] T001 Instalar con `pnpm i --frozen-lockfile` en la rama `022-fix-security-alerts` y anotar como línea base los avisos de `pnpm audit` sobre `pnpm-lock.yaml`; si aparece alguno que no esté en el Contexto de specs/022-fix-security-alerts/spec.md, aplicar la regla de «Avisos nuevos durante el trabajo»

No hay fase de tareas comunes previas: ninguna historia necesita otra base.

---

## Phase 2: User Story 1 - Proteger el sistema en producción (Priority: P1) 🎯 MVP

**Goal**: ninguna librería de ejecución ni el código propio conservan vulnerabilidades conocidas.

**Independent Test**: `pnpm audit` no muestra unzipper, fast-xml-parser ni glob; `pnpm build` pasa; las pruebas de `packages/reports`, `apps/api` y `packages/domain` pasan sin cambiar sus resultados esperados.

### Dependencias de ejecución (PR 1)

- [X] T002 [US1] En `pnpm.overrides` de package.json, sustituir `"glob@>=10 <14.0.2": "^14.0.3"` por `"glob@>=10 <14.0.6": "^14.0.6"` y añadir `"unzipper@<0.12.5": "^0.12.5"`
- [X] T003 [US1] Refrescar pnpm-lock.yaml con los forzados temporales `"fast-xml-parser@^5": "^5.12.1"` y `"glob@^14": "^14.0.6"`, y comprobar que no queda ninguna copia de glob entre 13.0.5 y 14.0.5, de fast-xml-parser anterior a 5.12.1 ni de unzipper anterior a 0.12.5 (depende de T002)
- [X] T004 [P] [US1] Añadir `external: ['@aws-sdk/client-s3']` en apps/api/tsup.config.ts, con un comentario de una línea: unzipper (vía exceljs) solo lo carga para leer ZIP de S3, que no se usa
- [X] T005 [P] [US1] Añadir el mismo `external` y comentario en apps/worker/tsup.config.ts
- [X] T006 [US1] En la tabla de docs/adr/0016-dependencias-vulnerables-y-excepciones.md, actualizar EXC-04 (rango, destino, GHSA-qxr8-q827-836c y GHSA-c6wh-w8c3-cv3g, «Revisar cuando» con glob ≥ 14.0.6) y añadir EXC-08: forzado de unzipper, GHSA-2756-j7rr-9464, motivo de research R3 incluido el `external` de T004 y T005, revisar cuando exceljs pida unzipper ≥ 0.12.5 o se sustituya (depende de T002)
- [X] T007 [US1] Ejecutar `pnpm build`, comprobar que los dos paquetes compilados arrancan: `node dist/worker.js` en apps/worker muestra la lista de jobs y `node dist/main.js` en apps/api, con PostgreSQL y Azurite de docker-compose.yml, `pnpm db:migrate` ya ejecutado y los valores de .env.example, responde en `/api/ready`; después, pasar `pnpm --filter @mmx/reports --filter @mmx/api --filter @mmx/worker test` (depende de T003, T004 y T005)

- [X] T008 [US1] Comprobar packages/reports/src/blob.ts contra Azurite (docker-compose.yml) con un guion temporal que no se versiona: `AzureBlobStore.crear` con la cadena de .env.example, `put`, `get` y `delete` de un fichero sintético en `recetas`, y además un listado y una operación sobre un contenedor inexistente, que son las respuestas XML que lee fast-xml-parser. Esperado: mismos bytes y tipo, listado correcto y error `ContainerNotFound`. Ninguna prueba existente usa el almacén real (FR-004; depende de T003)

### Código propio (PR 2, rama `022-fix-fraccion-regex` desde `origin/main`)

- [X] T009 [US1] En packages/domain/test/fraccion.test.ts, añadir a la tabla de textos interpretables tres casos con paréntesis sin cerrar o anidados: «(1 comprimido» → 1 comprimido, «1 fracción de ((2) comprimidos)» → 2 comprimido y «3 comprimidos (1 blíster (de 3» → 3 comprimido, los tres con `fraccionesEnvase` nulo; y añadir un `it.each` con textos patológicos de 100 000 caracteres (paréntesis de apertura repetidos; «1 fraccion» seguido de espacios; paréntesis de apertura seguidos de «1 pipeta») que compruebe que `parseFraccion` tarda menos de 1 s, con la misma ayuda `ms` de packages/domain/test/unidades-formato.test.ts. Son pruebas de **regresión**: pasan también con el código actual (research R5)
- [X] T010 [US1] En `parseFraccion` de packages/domain/src/fraccion.ts, dejar `const limpio = normalizeText(texto);` sin los dos `.replace` ni el `.trim()` posteriores, y ajustar el comentario para decir que `normalizeText` ya quita los paréntesis (depende de T009)
- [X] T011 [US1] Pasar en la rama del PR 2 las comprobaciones comunes de specs/022-fix-security-alerts/quickstart.md, incluidas `pnpm build`, `pnpm test:int` y `pnpm test:e2e` (FR-011), sin cambiar las tablas existentes de packages/domain/test/fraccion.test.ts (depende de T010)

**Checkpoint**: producción protegida; el PR 2 se puede fusionar por separado.

---

## Phase 3: User Story 2 - Proteger los equipos de desarrollo y la integración continua (Priority: P1)

**Goal**: ninguna herramienta de desarrollo conserva vulnerabilidades conocidas, incluidas las que GitHub no muestra.

**Independent Test**: `pnpm audit` no muestra vite, cross-spawn, minimatch ni semver; lint, compilación y pruebas de navegador pasan.

- [X] T012 [US2] Subir `vite` a `^6.4.6` en apps/web/package.json y, en `pnpm.overrides` de package.json, sustituir `"minimatch@>=9 <11.0.1": "^11.0.3"` por `"minimatch@>=9 <11.0.8": "^11.0.8"`
- [X] T013 [US2] Refrescar pnpm-lock.yaml con los forzados temporales `"cross-spawn@^7": "^7.1.1"`, `"semver@^7": "^7.8.6"`, `"semver@^6": "^6.3.2"` y `"minimatch@^11": "^11.0.8"`, y comprobar con `git diff origin/main -- pnpm-lock.yaml` que solo cambia lo descrito en research R2 (depende de T003 y T012)
- [X] T014 [US2] Actualizar EXC-05 en docs/adr/0016-dependencias-vulnerables-y-excepciones.md: rango, destino, GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4 y GHSA-hqmv-qgp3-jx75, y «Revisar cuando» con minimatch ≥ 11.0.8 (depende de T006 y T012)
- [X] T015 [US2] Pasar `pnpm lint`, `pnpm build` y `pnpm test:e2e` con el pnpm-lock.yaml nuevo (depende de T013)

**Checkpoint**: `pnpm audit` no encuentra ninguna vulnerabilidad (SC-002).

---

## Phase 4: User Story 3 - Dejar al día el registro de excepciones (Priority: P2)

**Goal**: el registro, los forzados y los avisos ignorados en la integración continua coinciden.

**Independent Test**: cada entrada de `pnpm.overrides` tiene una fila vigente y no queda ningún `allow-ghsas` ni ningún descarte vigente.

- [X] T016 [US3] Confirmar con `gh api advisories/GHSA-gcqx-w48m-w2h4` que el aviso sigue retirado y con `gh api advisories/GHSA-g3hv-75wg-m249` que su rango no incluye minimatch 3 ni 5; después, pasar EXC-01 y EXC-06 a «retirada (fecha)» en docs/adr/0016-dependencias-vulnerables-y-excepciones.md, con el motivo y sin borrar las filas, y ampliar la decisión 4 de esa ADR: una excepción también se retira cuando su aviso se retira o deja de afectar a las versiones instaladas (depende de T014)
- [X] T017 [P] [US3] Quitar las tres líneas `allow-ghsas` del job `dependencias` en .github/workflows/ci.yml y cambiar su comentario para decir que hoy no hay descartes vigentes y que, si los hay, se listan ahí según la ADR-16
- [X] T018 [US3] Comparar las claves de `pnpm.overrides` de package.json con las filas vigentes de docs/adr/0016-dependencias-vulnerables-y-excepciones.md (EXC-02, 03, 04, 05, 07 y 08) y corregir cualquier diferencia (depende de T016 y T017)

**Checkpoint**: SC-005 cumplido.

---

## Phase 5: Cierre

- [X] T019 Ejecutar en la rama del PR 1 las comprobaciones comunes de specs/022-fix-security-alerts/quickstart.md, incluidas `pnpm test:int` y `pnpm test:e2e`, y repetir `pnpm audit` (depende de T007, T008, T015 y T018)
- [ ] T020 Comprobar el emparejamiento del móvil con `pnpm demo` en una red de confianza, según specs/022-fix-security-alerts/quickstart.md (necesita una persona con un móvil; depende de T015)
- [ ] T021 Abrir los 2 PR cuando lo pida el usuario: PR 1 `fix(deps)` y PR 2 `fix(seguridad)`; el PR 2 indica que se han revisado las tablas de packages/domain/test/fraccion.test.ts; comprobar en el PR 1 que el job de integración continua pasa entero, incluida la prueba «rendimiento con 5 años de registros» de packages/reports/test/trazabilidad.int.test.ts, y no darlo por listo para fusionar hasta entonces (depende de T011 y T019)
- [ ] T022 Tras fusionar, lo que solo se hace con T021 completa, comprobar con las órdenes finales de specs/022-fix-security-alerts/quickstart.md que GitHub muestra 0 alertas abiertas de dependencias y de código (SC-001; depende de T021)

---

## Dependencies & Execution Order

```text
T001 → T002 → T003 ─┬→ T007, T008 ─────────┐
T004, T005 ─────────┘                      │
T002 → T006 → T014 → T016 ─┬→ T018 ────────┼→ T019 ─┬→ T021 → T022
T012 → T013 (tras T003) → T015 ────────────┘        │
T017 ──────────────────────┘                        │
T009 → T010 → T011 (PR 2) ──────────────────────────┘
```

- US1 y US2 son independientes en valor, pero comparten package.json, pnpm-lock.yaml y la ADR-16: se hacen en serie.
- US3 va después, porque la tabla debe recoger ya los forzados de US1 y US2.
- El PR 2 no comparte ficheros con el PR 1 y se puede hacer y fusionar en cualquier momento.

## Parallel Opportunities

- T004 y T005, a la vez que T002 y T003.
- T009 a T011 en su propia rama, a la vez que todo el PR 1.
- T017, a la vez que cualquier tarea de US2.

## Implementation Strategy

1. **MVP**: US1 (T001 a T011). Protege producción; sus dos mitades se pueden fusionar por separado.
2. **Después**: US2, que cierra los dos avisos críticos de desarrollo y deja `pnpm audit` a cero.
3. **Por último**: US3 y el cierre. PR 1 se entrega completo, con el registro al día, como exige la ADR-16.
