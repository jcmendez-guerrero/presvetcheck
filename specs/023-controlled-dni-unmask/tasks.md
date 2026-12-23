---

description: "Tareas de specs/023: consulta justificada del DNI completo"
---

# Tasks: Consulta justificada del DNI completo

**Input**: Design documents from `specs/023-controlled-dni-unmask/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/api.md](contracts/api.md), [contracts/ui.md](contracts/ui.md)

**Tests**: incluidos; los exigen la constitución (principio II) y los criterios SC-002 a SC-007. Se escriben antes que la
implementación de su fase y deben fallar primero. Solo con datos inventados, como `12345678Z`.

**Organization**: por historia de usuario.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (ficheros distintos, sin depender de tareas sin terminar de su fase)
- **[Story]**: historia a la que pertenece (US1, US2, US3)

---

## Phase 1: Setup

**Purpose**: partir de una base limpia

- [X] T001 Comprobar que `pnpm i && pnpm lint && pnpm typecheck && pnpm test` pasa antes de empezar, y anotar en specs/023-controlled-dni-unmask/tasks.md si `020-registries-table-navigation` ya está en `main` (lo necesitan T023, T024, T026, T033, T038 y T039). **2026-12-20: 020 ya está en `main` y fusionada en esta rama**

---

## Phase 2: Foundational (bloquea todas las historias)

**Purpose**: justificación, permisos y datos comunes. También cierra la exportación sin motivo que existe hoy, para que
ninguna entrega parcial la deje abierta.

### Tests

- [X] T002 [P] Casos `it.each` de `contieneDni` en packages/domain/test/dni.test.ts (nuevo): DNI y NIE con y sin separadores, en minúsculas, con letra incorrecta y dentro de una frase → sí; ocho cifras sin letra, número de expediente, código nacional y texto vacío → no
- [X] T003 [P] Ampliar packages/shared/test/rules-and-i18n.test.ts: `motivos-dni.v1.yaml` carga con los cuatro códigos de data-model.md, solo `OTRA_OBLIGACION` exige explicación, se rechazan códigos repetidos, y `DNI_NO_CONSTA` y `DNI_ILEGIBLE` tienen texto en español
- [X] T004 [P] Ampliar packages/reports/test/registros.int.test.ts: `salidas()` devuelve `tieneDni` y `dniRetira` para venta online, receta con titular, psicótropo e importada; `tieneDni` es verdadero aunque `incluirPropietario` sea falso; `dniRetira` sale enmascarado salvo con `dniCompleto`
- [X] T005 Cambiar en apps/api/test/flujos.test.ts el caso «online correcto: DNI cifrado en BD…»: con `dniCompleto=1`, administración con doble factor recibe ahora el DNI enmascarado, y no se crea ningún apunte `exportar_dni_completo`

### Implementation

- [X] T006 En packages/domain/src/dni.ts, añadir los patrones de DNI y NIE con letra y `contieneDni(texto)`; importarlos desde packages/assistant/src/pii.ts en lugar de los dos literales de `FIJOS`. packages/assistant/test/pii.test.ts debe seguir pasando sin cambios
- [X] T007 [P] Crear config/rules/motivos-dni.v1.yaml (`version: motivos-dni.v1` y los cuatro motivos, con un comentario de que están pendientes de validar por protección de datos) y añadir `MotivosDniRulesSchema`, `motivosDni` en `RulesBundle` y su entrada en `RULE_FILES` en packages/shared/src/rules.ts
- [X] T008 [P] Añadir `DNI_NO_CONSTA` y `DNI_ILEGIBLE` a packages/shared/src/errors.ts y packages/shared/src/i18n/errores.es.json; 422 para ambos en apps/api/src/plugins/errores.ts
- [X] T009 [P] Crear packages/shared/src/schemas/consulta-dni.ts y exportarlo desde packages/shared/src/index.ts: `JustificacionDni`, `FiltrosDni` (`desde` ≤ `hasta`), cuerpos y respuestas de contracts/api.md, con las longitudes de data-model.md. Sin importar `packages/domain`: el rechazo de DNI en los textos va en el servicio (T012)
- [X] T010 En packages/reports/src/datos.ts, añadir `dniRetira` y `tieneDni` a `Salida` y rellenarlos en `salidas()` y `salidasImportadas()` (`dniRetira` nulo en las importadas). Completar los objetos `Salida` de packages/reports/test/exportaciones.test.ts que dejen de compilar
- [X] T011 Quitar `dniCompleto` de `RegistrosQuery` en apps/api/src/schemas.ts y su rama (rol, doble factor y apunte) de `GET /api/registros/salidas` en apps/api/src/rutas/registros.ts, que pasa siempre `dniCompleto: false`. La opción interna de `RegistrosService` se conserva
- [X] T012 Crear apps/api/src/servicios/consulta-dni.ts con `ConsultaDniService`: `exigirPermiso(usuario, entidad, entidadId, ctx)` (rol `admin` y doble factor; si falla guarda `dni_denegado` con `causa: 'rol' | 'mfa'` y lanza `PROHIBIDO` con un mensaje distinto para cada caso; si el apunte falla, deniega igual) y `validarJustificacion` (motivo de la lista, explicación si la exige, `contieneDni` en cada texto → `VALIDACION` con el campo y sin repetir el texto; devuelve la justificación con `motivoVersion` `motivos-dni.v1@hash8`)
- [X] T013 Crear apps/api/src/rutas/consulta-dni.ts con `GET /api/registros/dni/motivos` (solo administración) y registrarlo en apps/api/src/app.ts; añadir `*.dniRetira`, `*.retira`, `*.referencia`, `*.destinatario` y `*.explicacion` que falten en `REDACCION`

**Checkpoint**: no existe ninguna forma de obtener un DNI completo desde Registros, y los permisos y la justificación
están listos.

---

## Phase 3: User Story 1 - Ver el DNI completo de una salida por un motivo legal (Priority: P1) 🎯 MVP

**Goal**: administración consulta el DNI de una salida con motivo y referencia, y la ficha de una receta dispensada deja de
ser un atajo.

**Independent Test**: con una salida de psicótropo con DNI de quien retira, consultarlo; se ve completo, se vuelve a
ocultar solo y queda un apunte sin el DNI. La ficha de esa receta lo enseña enmascarado.

### Tests for User Story 1

- [X] T014 [P] [US1] Crear apps/api/test/consulta-dni.test.ts con `POST /api/registros/dni/consulta`: 200 con propietario y quien retira diferenciados; salida importada; salida anulada; 403 y apunte `dni_denegado` para empleado, veterinaria responsable y administración sin doble factor; 400 sin motivo, sin referencia, sin explicación en `OTRA_OBLIGACION` y con un DNI en cada texto, sin que la respuesta lo repita; 404; `DNI_NO_CONSTA`; `DNI_ILEGIBLE` con un cifrado dañado; `Cache-Control: no-store`
- [X] T015 [US1] En apps/api/test/consulta-dni.test.ts, añadir las dos pruebas del rastro: si `appendAudit` falla, la respuesta no es 200 ni contiene el DNI (FR-014); tras una consulta, un error y una denegación, ningún registro de `audit_event` contiene `12345678`, ni siquiera enmascarado (SC-004)
- [X] T016 [P] [US1] Casos `it.each` de `resolverDni` en packages/domain/test/dni.test.ts: máscara sin tocar → conserva; DNI nuevo → lo usa; vacío → nulo; máscara de otro DNI o cualquier texto con `*` → `DNI_INVALIDO`; máscara sin nada guardado → `DNI_INVALIDO`
- [X] T017 [P] [US1] Crear apps/api/test/receta-dni-enmascarado.test.ts: antes de dispensar, la ficha trae el DNI completo; después, la respuesta entera de `GET /api/recetas/:id` no contiene `12345678` para ningún rol (titular, `extraido`, `extraccion.receta.titularDni` con su evidencia y `ocrTexto`, también sin letra); sigue así al anular la dispensación; y con la máscara sin tocar, `PUT …/registro` y `PUT …/confirmacion` de una receta `DISPENSADA_PARCIAL` conservan el DNI cifrado original y permiten dispensar el resto

### Implementation for User Story 1

- [X] T018 [US1] Añadir `resolverDni(recibido, guardado, mascara)` en packages/domain/src/dni.ts. Recibe la máscara calculada, porque `maskDni` está en packages/db y el dominio no puede depender de él
- [X] T019 [US1] En apps/api/src/servicios/recetas.ts, aplicar `resolverDni` al titular en `confirmar` y en `completarRegistro`, antes de calcular los cambios y de cifrar. **Debe ir en el mismo commit que T020**: enmascarar sin esto borraría DNI
- [X] T020 [US1] Añadir `enmascararFicha` en apps/api/src/servicios/recetas.ts y usarla solo en la ruta `GET /api/recetas/:id` de apps/api/src/rutas/recetas.ts, cuando `primeraDispensacionAt` no es nulo: `maskDni` en los campos de DNI y, en todos los textos de `extraccion`, los patrones de `dni.ts` más cualquier grupo aislado de ocho cifras. `RecetasService.obtener` no cambia, porque `DispensacionesService` necesita el dato real
- [X] T021 [US1] Añadir en packages/reports/src/datos.ts `dniDeSalida(id)`: busca una dispensación o una salida importada de una importación no anulada y devuelve `{ propietario, retira }` descifrados, o nulo si no existe; un fallo al descifrar lanza `DNI_ILEGIBLE`
- [X] T022 [US1] Añadir `consultar` en apps/api/src/servicios/consulta-dni.ts y `POST /api/registros/dni/consulta` en apps/api/src/rutas/consulta-dni.ts. Orden: permiso, justificación, leer el dato, confirmar la transacción del apunte `dni_consulta` y responder con `no-store`
- [X] T023 [US1] Añadir `salidasConDni?: (string | null)[]` a `Tabla` en packages/reports/src/formato.ts y en apps/web/src/lib/registros-tabla.ts; rellenarlo en `tablasSalidas` y en `tablaTodasSalidas` (packages/reports/src/movimientos.ts) con el mismo orden que `filas`, y enviarlo en apps/api/src/rutas/registros.ts solo en JSON y solo a administración. Probar en packages/reports/test/exportaciones.test.ts que el índice coincide tras ordenar y que CSV y XLSX no cambian
- [X] T024 [US1] Crear apps/web/src/componentes/consulta-dni.tsx con `CamposJustificacion` y `DialogoDni` según contracts/ui.md (temporizador de 120 s, dato solo en el estado del diálogo, sin TanStack Query para la respuesta), y añadir la acción «Ver DNI completo» en apps/web/src/componentes/tabla-registro.tsx usando `tabla.salidasConDni[i]` con el índice original de la fila. Sin doble factor, enseñar el aviso
- [X] T025 [P] [US1] En `DatosRegistro` de apps/web/src/paginas/revision.tsx, no avisar de «letra incorrecta» si el DNI es la máscara sin tocar y enseñar la ayuda de contracts/ui.md
- [X] T026 [US1] Crear apps/web/e2e/consulta-dni.spec.ts con `page.route` y reloj simulado: la acción no aparece para empleado ni en filas sin DNI; tras ordenar y filtrar se pide el id correcto; el DNI se ve y a los 2 minutos desaparece; cerrar con Escape lo borra

**Checkpoint**: MVP. Se puede responder a un requerimiento sobre una salida concreta, y la ficha ya no enseña el DNI.

---

## Phase 4: User Story 2 - Exportar los DNI que pide un requerimiento (Priority: P2)

**Goal**: exportación acotada, con recuento previo y justificación.

**Independent Test**: con salidas de dos medicamentos en el mismo periodo, exportar uno; el fichero solo trae sus DNI y el
apunte guarda motivo, filtros y número de DNI.

### Tests for User Story 2

- [X] T027 [US2] Ampliar apps/api/test/consulta-dni.test.ts con `exportacion/vista-previa` y `exportacion`: filtros por código nacional y lote (sin distinguir mayúsculas); el recuento coincide con el fichero; una salida con dos DNI cuenta dos; columna `DNI DE QUIEN RETIRA`; celda vacía sin DNI; XLSX y CSV; `DNI_NO_CONSTA` sin fichero ni apunte; denegaciones con apunte; 400 sin motivo o sin referencia; apunte con filtros, formato, `numSalidas` y `numDni`; si el apunte falla, no hay fichero
- [X] T028 [P] [US2] Ampliar packages/reports/test/exportaciones.test.ts: las columnas de las plantillas A, B y C y de «Todas las salidas» son exactamente las de antes sin la opción nueva (SC-006)

### Implementation for User Story 2

- [X] T029 [US2] Añadir la opción `dniRetira` a `tablaTodasSalidas` en packages/reports/src/movimientos.ts, que agrega la columna `DNI DE QUIEN RETIRA` al final; por defecto no sale
- [X] T030 [US2] Añadir `vistaPrevia` y `exportar` en apps/api/src/servicios/consulta-dni.ts: salidas del periodo con `dniCompleto: true`, filtro por código nacional y lote, recuento, fichero en memoria con `aXlsx` o `aCsv`, apunte `dni_exportacion` confirmado y solo entonces la entrega. Sin copia en Blob
- [X] T031 [US2] Añadir `POST /api/registros/dni/exportacion/vista-previa` y `POST /api/registros/dni/exportacion` en apps/api/src/rutas/consulta-dni.ts con `enviarFichero`
- [X] T032 [US2] Permitir en `descargar` de apps/web/src/lib/api.ts un cuerpo opcional, que envía con `POST`; las llamadas actuales no cambian
- [X] T033 [US2] Añadir `ExportarDni` en apps/web/src/componentes/consulta-dni.tsx (Comprobar → recuento → descargar o cancelar; cambiar un filtro obliga a comprobar otra vez) y la tarjeta «DNI completo por obligación legal» en apps/web/src/paginas/registros.tsx, visible para administración; ampliar apps/web/e2e/consulta-dni.spec.ts con este recorrido

**Checkpoint**: US1 y US2 funcionan por separado.

---

## Phase 5: User Story 3 - Revisar quién ha visto DNI completos y por qué (Priority: P3)

**Goal**: lista revisable y recuento semanal.

**Independent Test**: hacer una consulta, una exportación y un intento denegado; salen los tres con sus datos y sin ningún
DNI.

### Tests for User Story 3

- [X] T034 [US3] Ampliar apps/api/test/consulta-dni.test.ts con `GET /api/registros/dni/consultas`: administración y veterinaria responsable sí, empleado 403; filtro por fechas en Europe/Madrid; orden descendente; denegadas incluidas; apunte antiguo `exportar_dni_completo` con motivo nulo; sin `12345678` en la respuesta
- [X] T035 [P] [US3] Añadir «9 Consultas de DNI» a las hojas esperadas en apps/worker/test/jobs.test.ts, con el recuento de una semana con apuntes y de otra a cero

### Implementation for User Story 3

- [X] T036 [US3] Añadir `listar(desde, hasta)` en apps/api/src/servicios/consulta-dni.ts, que lee `audit_event` por acción y periodo, y `GET /api/registros/dni/consultas` en apps/api/src/rutas/consulta-dni.ts
- [X] T037 [P] [US3] Añadir la hoja «9 Consultas de DNI» en packages/reports/src/semanal.ts: consultas, exportaciones y denegadas de la semana, siempre presente
- [X] T038 [US3] Añadir `ListaConsultasDni` en apps/web/src/componentes/consulta-dni.tsx y enseñarla en la tarjeta de apps/web/src/paginas/registros.tsx a administración y veterinaria responsable (esta última, sin la parte de exportar)
- [X] T039 [US3] Ampliar apps/web/e2e/consulta-dni.spec.ts: la veterinaria responsable ve la lista y no la exportación; el empleado no ve la tarjeta; la lista vacía enseña su mensaje

**Checkpoint**: las tres historias funcionan.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T040 [P] Actualizar SPEC.md: §4.7 (administración con doble factor en lugar del garante, ficha enmascarada desde la primera dispensación), §7 (rutas nuevas), §9.1 y §9.2 (motivo, rastro y finalidad)
- [X] T041 [P] Añadir «Consulta de DNI» a docs/glosario.md y actualizar la mención a la exportación con DNI completo en infra/README.md
- [X] T042 [P] Actualizar packages/shared/src/ayuda/secciones.ts: secciones de registros, reporte semanal y datos del titular
- [X] T043 Regenerar apps/api/openapi.json con `pnpm --filter @mmx/api openapi`
- [ ] T044 Ejecutar `pnpm lint && pnpm typecheck && pnpm test`, `pnpm test:int` y la prueba Playwright apps/web/e2e/consulta-dni.spec.ts, y recorrer los diez escenarios de specs/023-controlled-dni-unmask/quickstart.md, cronometrando el 1 (menos de 1 minuto, SC-001) y el 4 con los psicótropos de un mes (menos de 10 minutos, SC-005)
  - 2026-12-23: comprobaciones en verde sobre `0ab4b4f` y los diez escenarios recorridos con un guion automático contra
    la web y la API reales en local (datos sintéticos). La aplicación responde en menos de 1 s en el 1 y en el 4 (una
    sola salida de psicótropo). Falta el cronometraje con una persona y con los psicótropos de un mes (SC-001, SC-005).

### Revisión del 2026-12-20 (`/speckit-analyze`)

- [X] T046 Ampliar los patrones de packages/domain/src/dni.ts (DNI pegado a una palabra y separadores poco habituales) y ocultar en la ficha el documento conocido con cualquier separador; casos en packages/domain/test/dni.test.ts y apps/api/test/receta-dni-enmascarado.test.ts (FR-005, FR-013)
- [X] T047 Tapar los DNI en los textos libres de `appendAudit` (packages/db/src/audit.ts) y en todas las líneas de log de apps/api/src/app.ts y apps/worker/src/contexto.ts; probar que un apunte no se puede cambiar ni borrar (FR-017, FR-020)
- [X] T048 Comprobar el permiso antes de validar el cuerpo en apps/api/src/rutas/consulta-dni.ts y explicar el plazo de 5 años en el 404 (FR-016)
- [X] T049 Añadir `TipoDocumento` y `documentoValido`, y el componente apps/web/src/componentes/campo-documento.tsx en la venta y en los psicótropos, con su prueba apps/web/e2e/documento-identidad.spec.ts (FR-005a)

### Antes de producción (lo hacen personas, no bloquea el código)

- [ ] T045 Quien lleva la protección de datos valida los motivos de config/rules/motivos-dni.v1.yaml, decide si los apuntes necesitan un plazo de conservación (research.md R1), valida que se admitan otros documentos (R13) y añade la finalidad al Registro de Actividades de Tratamiento

---

## Dependencies & Execution Order

```text
Setup (T001) → Foundational (T002–T013) → US1 (T014–T026) ─┐
                                        → US2 (T027–T033) ─┼→ Polish (T040–T044)
                                        → US3 (T034–T039) ─┘
020 en main ──→ T023, T024, T026, T033, T038, T039
```

- **US2 y US3** no dependen del servidor de US1. En la web, T033 y T038 reutilizan el fichero que crea T024.
- **US3** se prueba sola insertando apuntes, pero solo tiene contenido real tras US1 o US2.
- **Dentro de Foundational**: T006 antes de T012; T007, T008 y T009 antes de T012; T012 antes de T013; T005 con T011.
- **Dentro de US1**: T018 → T019 + T020 (mismo commit); T010 → T021 → T022; T023 → T024 → T026.
- **Sin esperar a 020**: Foundational, T014–T022, T025, T027–T032 y T034–T037.

## Parallel Opportunities

- Foundational: T002, T003 y T004 a la vez; después T007, T008 y T009.
- US1: T014, T016 y T017 a la vez; T025 junto a T021 y T022.
- US2: T028 junto a T027. US3: T035 junto a T034, y T037 junto a T036.
- apps/api/test/consulta-dni.test.ts, apps/api/src/servicios/consulta-dni.ts y apps/web/src/componentes/consulta-dni.tsx
  los comparten las tres historias: una persona cada vez.

### Ejemplo: User Story 1

```text
T014 apps/api/test/consulta-dni.test.ts
T016 packages/domain/test/dni.test.ts
T017 apps/api/test/receta-dni-enmascarado.test.ts
```

## Implementation Strategy

1. **MVP**: Setup + Foundational + US1. Resuelve los psicótropos, cierra la exportación sin motivo y la ficha.
2. **US2**: hasta entregarla no hay exportación con DNI completo; los requerimientos se atienden salida a salida.
3. **US3**: el rastro ya se guarda desde US1; aquí se hace visible.

Si 020 tarda, se puede entregar antes el servidor con la ficha enmascarada, pero la consulta no tendría botón: hasta
entonces nadie podría ver un DNI completo desde la app.

## Phase 7: Convergence

- [X] T050 CRITICAL: en apps/web/src/componentes/consulta-dni.tsx, sustituir la interfaz `Motivos` y los tipos del recuento y de la lista escritos a mano por los inferidos de `RespuestaMotivosDni`, `RespuestaVistaPreviaDni` y `RespuestaConsultasDni` (exportar los tipos en packages/shared/src/schemas/consulta-dni.ts) per Constitution I (contradicts)
- [ ] T051 Comprobar con una sesión real de administración con doble factor, en el entorno de pruebas, que la API recibe `amr` con `mfa` (`usuarioDesdeClaims` y `usuarioDesdePrincipal` en apps/api/src/plugins/auth.ts); si no llega, nadie puede ver un DNI en producción: corregir la detección sin relajar la exigencia, con prueba en apps/api/test/auth.test.ts, y documentarlo en infra/README.md per FR-001 (partial)
- [X] T052 Enseñar en «Consultas de DNI» el nombre de la persona y no su id de Entra: en apps/api/src/servicios/consulta-dni.ts, crear o actualizar su fila de la tabla existente `usuario` (packages/db/src/schema/config.ts) en cada consulta, exportación o intento denegado, sin cambiar el apunte; devolver el nombre en `listar`, o el id si no consta; enseñarlo en apps/web/src/componentes/consulta-dni.tsx; probarlo en apps/api/test/consulta-dni.test.ts y actualizar data-model.md, contracts/api.md y apps/api/openapi.json. Sin migración per US3/AC1, FR-015a, FR-018 (partial)
- [X] T053 Enseñar en `alcance()` de apps/web/src/componentes/consulta-dni.tsx el `salidaId` de las consultas de una salida (el mismo «ID DISPENSACIÓN» de los registros), y comprobarlo en apps/web/e2e/consulta-dni.spec.ts per US3/AC1 (partial)
- [X] T054 Poner al día los documentos: en data-model.md, el filtro `cn` compara las 6 primeras cifras (el mismo medicamento puede constar con 6 o con 7), no es coincidencia exacta; en spec.md, el estado ya no espera a `specs/020` per FR-009 (contradicts)
- [X] T055 Permitir «Comprobar» en `ExportarDni` sin rellenar antes la justificación, que se sigue exigiendo al descargar; ampliar apps/web/e2e/consulta-dni.spec.ts per FR-009 (partial)
- [X] T056 Tras un error de validación en apps/web/src/componentes/consulta-dni.tsx, llevar el foco al primer campo con `aria-invalid`, para que se anuncie con lector de pantalla; ampliar apps/web/e2e/consulta-dni.spec.ts per US1/AC3 (partial)

## Phase 8: Convergence

- [X] T057 CRITICAL: en apps/worker/src/jobs/retencion.ts, borrar las filas de `usuario` cuyo `updated_at` tenga más de 5 años (se renueva con cada consulta, exportación o intento denegado) e incluir su número en el resumen; los apuntes no cambian y la lista pasa a enseñar el id. Probar en apps/worker/test/jobs.test.ts que se borra un nombre antiguo, se conserva uno reciente y la cadena de auditoría sigue íntegra per Constitution: Regulatory compliance (partial)
- [X] T058 Documentar que la app guarda el nombre del personal que consulta un DNI: en SPEC.md §9.2, el dato, su finalidad, su plazo y que debe constar en el Registro de Actividades de Tratamiento; en specs/023-controlled-dni-unmask/research.md, la decisión de guardarlo en `usuario` y no en el apunte per FR-015a, Constitution V (partial)

## Phase 9: Convergence

- [X] T059 En `salidas()` y `salidasImportadas()` de packages/reports/src/datos.ts, que un dato cifrado dañado no impida cargar el resto: hoy un solo DNI ilegible hace fallar con 500 todo el periodo en Registros y no se llega a «Ver DNI completo» de ninguna salida. No descifrar lo que no se ha pedido y, en las tablas normales, enseñar «no se puede leer» solo en ese dato, con `tieneDni` verdadero para que la consulta individual dé `DNI_ILEGIBLE`. Probar en apps/api/test/consulta-dni.test.ts `/api/registros/todas-salidas` y `/api/registros/salidas`, con y sin datos del propietario, y en packages/reports/test/registros.int.test.ts per Edge case «El DNI guardado no se puede leer», US1/AC1 (partial)
- [X] T060 En `vistaPrevia` y `exportar` de apps/api/src/servicios/consulta-dni.ts, responder 422 `DNI_ILEGIBLE`, sin fichero ni apunte, si el DNI de una salida que cumple los filtros no se puede leer, en lugar de un 500 que pide reintentar; una salida dañada fuera de los filtros no debe afectar. Probar los dos casos en apps/api/test/consulta-dni.test.ts y añadirlo a contracts/api.md. Depende de T059 per Edge case «El DNI guardado no se puede leer», FR-009 (partial)

## Phase 10: Convergence

- [X] T061 En `enmascararFicha` de apps/api/src/servicios/recetas.ts, ocultar desde la primera dispensación los DNI que estén en cualquier texto de `extraido`, `correcciones` y `lineas`, con `sinDnis` como ya se hace en `extraccion`: hoy, si la lectura puso el DNI en otro campo (nombre del titular, indicación), la API lo entrega completo aunque se corrigiera al revisar. Si la web no usa alguno de esos campos, vale más no enviarlo. Probar en apps/api/test/receta-dni-enmascarado.test.ts con el DNI leído en `titular.nombre` y en `indicacion` per FR-013, SC-007 (partial)
- [X] T062 Ocultar también en `confirmacion` los DNI que la persona dejó en campos que no son el del documento (nombre del titular, indicación, identificación del animal, textos de las líneas), en apps/api/src/servicios/recetas.ts. Al guardar en `confirmar` y `completarRegistro`, un texto que vuelve enmascarado sin tocar MUST conservar el guardado, como hace `conservarDni` con el documento, para no escribir la máscara encima. Probar lectura y guardado en apps/api/test/receta-dni-enmascarado.test.ts. Depende de T061 per FR-013, SC-007 (partial)

## Phase 11: Convergence

- [X] T063 En packages/reports/src/datos.ts, cuando no se pide el DNI completo, ocultar con `ocultarConocidos` los DNI escritos en el nombre, el móvil y la dirección del propietario, en las tres procedencias (propietario de la venta, titular de la receta y salida importada), usando como conocidos los documentos de esa salida: hoy cualquier rol que lee los registros los obtiene completos al incluir los datos del propietario, en pantalla, CSV y XLSX, sin motivo ni apunte. La exportación controlada no cambia, ni tampoco las celdas sin documento (SC-006). Probar `todas-salidas` y `salidas` en apps/api/test/consulta-dni.test.ts, con el DNI en el nombre de una salida importada y del titular de una receta, y anotarlo en contracts/api.md per FR-010, FR-012 (partial)

## Phase 12: Convergence

- [X] T064 En `TEXTO_LIBRE` de packages/db/src/audit.ts, añadir `motivoAlta` y `custodiaPapel`: hoy un DNI escrito en el motivo o en el lugar del papel de un alta manual queda completo en un apunte que no se puede corregir ni borrar. Probar en apps/api/test/consulta-dni.test.ts, junto a la prueba de los textos libres de la auditoría, que los dos salen tapados y que `idPlataforma` no cambia per FR-017, SC-004 (partial)
- [X] T065 Tapar con `taparDnis` los DNI de los textos que escribe el personal al generar los registros y el reporte semanal, en packages/reports/src/datos.ts y semanal.ts: motivo del alta manual y lugar del papel (registro de salidas con receta y hojas 2A y 8), motivo del forzado (hoja 4b) y notas de bajas y movimientos. Hoy cualquier rol que lee el registro de salidas los ve completos sin pedir los datos del propietario. El dato guardado y las celdas sin DNI no cambian (SC-006). Probar con un DNI en cada texto en packages/reports/test/registros.int.test.ts o en apps/api/test/consulta-dni.test.ts, y anotarlo en contracts/api.md per FR-012, SC-004 (partial)

## Phase 13: Convergence

- [X] T066 En `TEXTO_LIBRE` de packages/db/src/audit.ts, añadir `fuente`: hoy un DNI escrito en la fuente de una exclusión de sustitución (`exclusion_crear`) queda completo en un apunte que no se puede corregir ni borrar. Ampliar la prueba de los textos libres de la auditoría en apps/api/test/consulta-dni.test.ts per FR-017, SC-004 (partial)
- [X] T067 Tapar con `taparDnis`, al enseñarlos, los DNI escritos en la nota general, las notas de línea y el motivo de anulación de una retirada (`detalle` en apps/api/src/servicios/retiradas.ts, que pinta el albarán imprimible) y en el motivo de anulación de `GET /api/importaciones` (apps/api/src/servicios/importaciones.ts). El registro de bajas ya tapa esas notas y el albarán no. El dato guardado no cambia. Probar en apps/api/test/consulta-dni.test.ts y anotarlo en contracts/api.md per FR-012 (partial)

## Phase 14: Convergence

- [X] T068 Tapar los DNI del garante y del medio de la autorización en la hoja «3 Sustituciones» de packages/reports/src/semanal.ts, con prueba en apps/api/test/consulta-dni.test.ts per SC-004 (partial)
- [X] T069 Tapar, al enseñarlos, los DNI de los demás textos que escribe el personal: motivo y fuente de `GET /api/admin/exclusiones` (apps/api/src/rutas/admin.ts), motivo de `GET /api/pedidos` (apps/api/src/rutas/operativa.ts), motivo de descarte de `GET /api/recepciones/:id` (apps/api/src/servicios/recepciones.ts) y consentimiento, aviso, urgencia, autorización y rechazo del detalle de una sustitución (apps/api/src/servicios/sustituciones.ts). El dato guardado no cambia. Probar en apps/api/test/consulta-dni.test.ts y anotarlo en contracts/api.md per FR-012 (partial)

## Phase 15: Convergence

- [X] T070 Tapar, al enseñarlas, la nota de la justificación en `listarMovimientos` (packages/siweb/src/conciliacion-movimientos.ts) y la nota de cierre (`resolution`) en `GET /api/admin/outbox` (apps/api/src/rutas/admin.ts). El dato guardado no cambia. Probar en apps/api/test/consulta-dni.test.ts y anotarlo en contracts/api.md per FR-012 (partial)

## Phase 16: Convergence

- [X] T071 Tapar también `equivalencia` en el detalle de una sustitución (apps/api/src/servicios/sustituciones.ts): al sobreescribirla, el motivo se copia ahí. Probar en apps/api/test/consulta-dni.test.ts per FR-012 (partial)
