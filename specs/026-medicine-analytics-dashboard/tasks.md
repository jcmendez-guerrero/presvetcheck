# Tasks: Panel de análisis de entradas y salidas de medicamentos

**Input**: Design documents from `/specs/026-medicine-analytics-dashboard/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: incluidas. La constitución (principio II) las exige y la especificación mide el cuadre y la privacidad.

**Organization**: por historia de usuario. `[P]`: fichero distinto y sin depender de una tarea pendiente de su fase.

**Estado**: código completo (T001–T073 y T078–T085). Solo quedan las comprobaciones de la fase 14, que necesitan personas o el entorno de
pruebas y se hacen antes de activar el panel en producción.

Reglas para todas las tareas: datos de prueba inventados; ningún servicio real; textos en castellano claro.

---

## Phase 1: Setup

- [x] T001 Instalar dependencias con `pnpm i` y comprobar que `pnpm lint`, `pnpm typecheck` y `pnpm test` pasan antes de empezar; anotar cualquier fallo previo en specs/026-medicine-analytics-dashboard/tasks.md
- [x] T002 [P] Añadir `ANALYTICS_DASHBOARD: z.enum(['enabled','disabled']).default('disabled')` con `TODO(decision D-16)` en packages/shared/src/config.ts y su valor por defecto en packages/shared/test/config.test.ts
- [x] T003 [P] Documentar `ANALYTICS_DASHBOARD` (qué activa, por defecto `disabled`, no activar en producción sin D-16) en .env.example y añadirla a la lista de variables de AGENTS.md

---

## Phase 2: Foundational

**Purpose**: acceso, interruptor, consulta validada y ruta vacía. Bloquea todas las historias.

- [x] T004 Crear los esquemas comunes: `AnalisisPeriodo` (`desde ≤ hasta`, máximo 5 años), `AnalisisQuery` estricta (`medicamento`: 6–7 cifras o huella de 16 hexadecimales; `especie`, `centro`, `profesional`: huella; `tipo`), `FilaClasificacion` y `Clasificacion` según data-model.md; en packages/shared/src/schemas/analisis.ts, exportado desde packages/shared/src/index.ts
- [x] T005 [P] Añadir `ROLES.analisis = ['veterinaria_responsable','admin']` en apps/api/src/plugins/auth.ts
- [x] T006 [P] Devolver `analisisHabilitado` en `/api/config/publica` en apps/api/src/rutas/sistema.ts y añadirlo al tipo de configuración en apps/web/src/lib/auth.tsx
- [x] T007 [P] Tabla de casos de las utilidades puras: `huella` estable y sin el texto original; `clasificar` ordena por valor y nombre, separa «Sin identificar» y calcula porcentajes con total 0; `periodoAnterior` tiene los mismos días justo antes (fin de mes y año bisiesto); `tramos` por día ≤ 31, semana desde el lunes ≤ 182 y mes, con ceros; en packages/reports/test/analisis.test.ts
- [x] T008 Implementar `huella`, `clasificar`, `periodoAnterior` y `tramos` como funciones puras, sin leer el reloj, en packages/reports/src/analisis.ts, exportado desde packages/reports/src/index.ts (depende de T004 y T007)
- [x] T009 Crear `rutasAnalisis` con un `preHandler` común (rol y, si el interruptor está apagado, `NO_ENCONTRADO`), `Cache-Control: no-store` y rechazo de `hasta` posterior a hoy según `d.clock`; en apps/api/src/rutas/analisis.ts, registrada en apps/api/src/app.ts (depende de T002, T004 y T005)

**Checkpoint**: configuración, roles y utilidades listos; aún no hay cifras.

---

## Phase 3: User Story 1 - Actividad y medicamentos más recetados (Priority: P1) 🎯 MVP

**Goal**: cifras principales, variación, evolución y medicamentos más recetados y dispensados.

**Independent Test**: con datos conocidos, cifras y orden coinciden con el recuento del registro del mismo periodo.

### Pruebas

- [x] T010 [P] [US1] Tabla de casos de `agregarActividad`: sustitución (A recetado, B dispensado); receta con dos medicamentos y entregada en dos veces (una receta, tramo de la primera entrega del periodo); fracción (receta sí, envase no); importada sin cantidad numérica (receta sí, envase no, suma en `sinEnvases`, también en el periodo anterior); sin `prescrito`; sin código nacional; empate alfabético; porcentaje acumulado; antibiótico sí, no y sin clasificar; sustitución sin contar importadas; filtros de medicamento (prescrito o dispensado) y de tipo; `opciones` sin filtrar; `anterior` `null` frente a `0`; periodo vacío; en packages/reports/test/analisis.test.ts
- [x] T011 [P] [US1] Integración con PostgreSQL: salida anulada no cuenta; fecha original en otro mes; borde de medianoche en Madrid; importación anulada; retirada anulada fuera del periodo y justificación sustituida no cuentan; recepción abierta o descartada no cuenta; importada con la cantidad en texto llega con `envases` `null`, no `0`; y **cuadre** de recetas y envases con `salidas()` y `entradas()` del mismo periodo; en packages/reports/test/registros.int.test.ts
- [x] T012 [P] [US1] Pruebas de API: 401 sin sesión, 403 como empleado, 200 como veterinaria responsable y como admin, 404 con el interruptor apagado, 400 con fechas invertidas, futuras, más de 5 años o parámetro no admitido; descarga XLSX de cada bloque de esta historia con las mismas cifras, 400 si lleva un filtro que su consulta no admite, y `audit_event` `exportar_analisis`; sin descarga si falla la auditoría; en apps/api/test/analisis.test.ts
- [x] T013 [P] [US1] Pruebas puras de la web: periodos predefinidos (también 1 de enero y 29 de febrero), lectura y escritura de filtros en la URL descartando valores no válidos, diez primeros + «Otros», «Periodo en curso» solo si termina hoy en Madrid, filtro cuya clave no está en `opciones`, y texto de variación («+12 %», «−5 %», «Sin datos anteriores», actual con anterior 0); en apps/web/src/lib/analisis.test.ts

### Implementación

- [x] T014 [US1] Definir las respuestas `Actividad` y `Movimientos` (de esta, por ahora, `cifras` y `evolucion`), con `generadoAt`, según data-model.md; en packages/shared/src/schemas/analisis.ts
- [x] T015 [US1] Añadir a `RegistrosService` `salidasAnalisis(desde, hasta): SalidaAnalisis[]`, con selección explícita de columnas (ninguna del titular ni `receta.confirmacion`), `fechaRegistro`, `dispensacionVigente`, importadas vigentes y antibiótico por presentación → medicamento; código a seis cifras como `cn6`; en packages/reports/src/datos.ts
- [x] T016 [US1] Añadir a `RegistrosService` `bajasVigentes(desde, hasta)`: retiradas sin anulación en ninguna fecha y justificaciones de salida no sustituidas, sin duplicar las vinculadas a un albarán (research R3); en packages/reports/src/datos.ts (después de T015)
- [x] T017 [US1] Implementar `agregarActividad(filas, periodo, filtros)` con cifras, evolución, recetados, dispensados, sustituciones, antibióticos y opciones; en packages/reports/src/analisis.ts (depende de T008, T010 y T014)
- [x] T018 [US1] Implementar `agregarMovimientos` con las cifras de recibidos y retirados y su evolución, y el filtro de medicamento; en packages/reports/src/analisis.ts (después de T017)
- [x] T019 [US1] Añadir `GET /api/analisis/actividad` y `GET /api/analisis/movimientos`, leyendo de una vez el periodo y el anterior; en apps/api/src/rutas/analisis.ts (depende de T009 y T015–T018)
- [x] T020 [US1] Añadir `GET /api/analisis/descarga` para `resumen-actividad`, `resumen-movimientos`, `evolucion-actividad`, `evolucion-movimientos`, `recetados` y `dispensados`, según la tabla de descargas de contracts/api-analisis.md: solo XLSX con `aXlsx`, construido con la misma respuesta que la pantalla, y `appendAudit` antes de enviar; en apps/api/src/rutas/analisis.ts (después de T019)
- [x] T021 [US1] Implementar periodos, «Periodo en curso», filtros de la URL y sin datos, «Otros» y variación en apps/web/src/lib/analisis.ts (depende de T013)
- [x] T022 [P] [US1] Crear `TablaBarras` (tabla con barra decorativa desde cero, «Ver todos», fila como botón de filtro) y `Evolucion` (SVG con tabla desplegable; series distintas por etiqueta y forma), con los tokens de `estilos.css`; consultar antes la skill `dataviz`; en apps/web/src/componentes/graficos.tsx
- [x] T023 [US1] Crear la página según contracts/ui-panel-analisis.md: periodo, filtros de medicamento y tipo, filtros activos, cuatro cifras, evolución, dos listas, porcentajes, definición y cobertura por bloque, avisos de entregas sueltas y de salidas sin envases contables, «Sin código nacional», «Periodo en curso», «Filtro sin datos en este periodo», hora de los datos, y estados de carga, vacío y error con «Reintentar» por grupo; `staleTime` de 15 minutos; en apps/web/src/paginas/analisis.tsx (depende de T006, T021 y T022)
- [x] T024 [US1] Añadir la ruta `/analisis` a ancho completo, con `validateSearch`, en apps/web/src/main.tsx; y «Análisis» en «Registros y Consultas», solo con rol e interruptor, en apps/web/src/componentes/sidebar.tsx, actualizando apps/web/src/componentes/layout-adversarial.test.tsx si cuenta los enlaces
- [x] T025 [US1] Prueba de extremo a extremo con `page.route`: abrir, cambiar periodo, filtrar por medicamento y quitarlo, enlace con un filtro sin datos, periodo vacío, fallo de un grupo sin afectar al otro, y menú oculto para empleado; activar `ANALYTICS_DASHBOARD` en apps/web/playwright.config.ts; en apps/web/e2e/analisis.spec.ts

**Checkpoint**: US1 funciona y se puede entregar sola.

---

## Phase 4: Centros y profesionales — SUSTITUIDA por la fase 13

Se hizo y después se retiró por protección de datos (spec, Clarifications). Se conserva como historial: **no volver a
implementarla**. La US2 vigente está en la fase 13.

- [x] T026 [P] Tabla de casos: mismo nombre y distinto número; mismo número en dos colegios; importada sin colegio que se une al único coincidente, y que no se une si hay dos; sin número → «Sin identificar»; tres grafías de un centro → una fila con la más frecuente; dos centros parecidos no se unen; cobertura sobre recetas distintas, no sobre salidas; filtros por centro y profesional; en packages/reports/test/analisis.test.ts
- [x] T027 [P] Prueba de API: `profesionales` solo trae nombre, número, colegio y centro; teléfono, correo y dirección del veterinario, con valores reconocibles, no aparecen en la respuesta ni en el XLSX; en apps/api/test/analisis.test.ts
- [x] T028 Añadir `centros` y `profesionales` a `Actividad` y sus claves a los filtros y opciones en packages/shared/src/schemas/analisis.ts
- [x] T029 Implementar la identidad de profesionales y centros (research R5) y sus clasificaciones en packages/reports/src/analisis.ts; si specs/027 ya está en `main`, leer el centro de cada receta en packages/reports/src/datos.ts (depende de T026 y T028)
- [x] T030 Añadir los bloques `centros` y `profesionales` a la descarga en apps/api/src/rutas/analisis.ts
- [x] T031 Pintar los dos bloques, con sus filtros, «Sin identificar» y, si specs/027 no está, el aviso del último centro conocido; indicar en entradas y retiradas que esos filtros no se aplican; en apps/web/src/paginas/analisis.tsx
- [x] T032 Añadir a apps/web/e2e/analisis.spec.ts elegir un profesional, ver el filtro activo y quitarlo, comprobando que la URL solo lleva la clave

---

## Phase 5: User Story 3 - Especies (Priority: P2)

**Goal**: distribución por especie y filtro.

**Independent Test**: con tres especies y ventas sin receta, los porcentajes salen solo de las recetas.

- [x] T033 [P] [US3] Tabla de casos: ventas sin receta excluidas; «Perro», «PERRO » y «perro» son una; sin especie → «Sin identificar»; el filtro de especie cambia recetados y solo incluye salidas con receta; en packages/reports/test/analisis.test.ts
- [x] T034 [US3] Añadir `especies` a `Actividad`, filtros y opciones en packages/shared/src/schemas/analisis.ts e implementarla en packages/reports/src/analisis.ts (depende de T033)
- [x] T035 [US3] Añadir el bloque `especies` a la descarga en apps/api/src/rutas/analisis.ts y a la página, con «Solo salidas con receta», en apps/web/src/paginas/analisis.tsx; ampliar apps/web/e2e/analisis.spec.ts con el filtro de especie

**Checkpoint**: actividad completa.

---

## Phase 6: User Story 5 - Entradas, salidas y retiradas (Priority: P3)

**Goal**: comparación por medicamento, proveedores y motivos de retirada.

**Independent Test**: solo suma la recepción finalizada; la retirada anulada no suma.

Va antes que la US4 porque no toca datos del titular ni depende del fichero del INE.

- [x] T036 [P] [US5] Tabla de casos: medicamento solo con entradas, solo con salidas o solo con retiradas; unión por seis cifras; proveedores y motivos por envases; filtro de medicamento en las tres columnas; salida sin cantidad numérica en `sinEnvases`; en packages/reports/test/analisis.test.ts
- [x] T037 [US5] Completar `Movimientos` con `porMedicamento`, `sinEnvases`, `proveedores` y `motivos` en packages/shared/src/schemas/analisis.ts y en `agregarMovimientos` de packages/reports/src/analisis.ts (depende de T036)
- [x] T038 [US5] Añadir `movimientos`, `proveedores` y `motivos` a la descarga en apps/api/src/rutas/analisis.ts, con su prueba en apps/api/test/analisis.test.ts
- [x] T039 [US5] Pintar los tres bloques con «Esta diferencia no es el stock actual» y el aviso de salidas sin envases contables en apps/web/src/paginas/analisis.tsx y ampliar apps/web/e2e/analisis.spec.ts

**Checkpoint**: todo salvo localidades.

---

## Phase 7: User Story 4 - Localidades sin datos personales (Priority: P3)

**Goal**: entregas por municipio, sin poder identificar a ningún cliente.

**Independent Test**: con localidades de 2, 5 y 20 titulares, la de 2 no se nombra ni se deduce, y nada de lo que recibe el
navegador contiene datos de titulares.

- [x] T040 [US4] Comprobar en ine.es las condiciones de reutilización de la relación de municipios y anotarlas en specs/026-medicine-analytics-dashboard/research.md (R6). **Si no permiten incluirla en un repositorio público, parar la US4 y consultarlo**
- [x] T041 [US4] Con el visto bueno para la descarga, generar packages/reports/src/municipios-ine.json (`fuente`, `fecha`, `municipios: [código, nombre]`) (depende de T040)
- [x] T042 [P] [US4] Tabla de casos de `municipioDe`: «C/ FALSA 1 - 28100, Madrid - Alcobendas» → Alcobendas; «Calle Toledo 5, Madrid» → Madrid; nombre con dos formas; «Coruña, A»; nombre repetido en dos provincias, con y sin código postal; código postal de otra provincia; solo calle; texto con nombre de persona; vacío; en packages/reports/test/localidades.test.ts
- [x] T043 [US4] Tabla de casos de `agregarLocalidades`: tres medicamentos en una visita son tres entregas y un titular; 4 y 5 titulares; misma persona con y sin DNI cuenta una vez; sin datos que la distingan no ayuda al mínimo; «Otras» con 5 o más y con menos (`otras` y `cobertura` nulas, porcentajes sobre las nombradas); sin localidades; meses completos (periodo a medias, último día de mes, ningún mes completo); en packages/reports/test/localidades.test.ts
- [x] T044 [P] [US4] Prueba de privacidad de API: titulares con nombre, teléfono, DNI, dirección, animal y explotación de valores únicos, en `propietario`, en la receta cifrada y en importadas; 0 apariciones en las respuestas de los tres endpoints, XLSX, errores, trazas capturadas y auditoría, también si falla el descifrado; filtros en `/localidades` → 400; en apps/api/test/analisis.test.ts
- [x] T045 [US4] Definir la respuesta estricta `Localidades` en packages/shared/src/schemas/analisis.ts
- [x] T046 [US4] Implementar `municipioDe`, `mesesCompletos` y `agregarLocalidades`, con el mínimo de 5 como constante, en packages/reports/src/localidades.ts, exportado desde packages/reports/src/index.ts (depende de T041–T043 y T045)
- [x] T047 [US4] Añadir `titularesAnalisis(desde, hasta): EntregaTitular[]` a `RegistrosService`, con `propietario`, si falta `titularDeReceta`, y las importadas; solo entregas vigentes y sin escribir trazas; en packages/reports/src/datos.ts
- [x] T048 [US4] Añadir `GET /api/analisis/localidades` y su descarga; cualquier fallo responde un error genérico sin el dato ni la causa original; en apps/api/src/rutas/analisis.ts (depende de T046 y T047)
- [x] T049 [US4] Pintar el bloque con carga propia, meses usados, cobertura, localidades ocultas, sin mes completo y filtros que no se aplican, en apps/web/src/paginas/analisis.tsx; ampliar apps/web/e2e/analisis.spec.ts con esos estados y con el fallo solo de este bloque

**Checkpoint**: todas las historias completas.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [x] T050 Medir con dos años de datos (50.000 salidas por año) la vista «último año», que lee también el anterior: las tres consultas en paralelo, 20 repeticiones y p95 < 3 s, y anotar tiempo y equipo en specs/026-medicine-analytics-dashboard/quickstart.md; insertar los datos con `generate_series` para que dure alrededor de un minuto; en packages/reports/test/registros.int.test.ts. Si no se cumple, agregar en SQL (research R1)
- [x] T051 [P] Comprobar teclado, foco, nombres accesibles, contraste en claro y oscuro, y ausencia de desplazamiento horizontal a 768 y 375 px en apps/web/e2e/analisis.spec.ts
- [x] T052 [P] Añadir la sección de ayuda «analisis» en packages/shared/src/ayuda/secciones.ts y los términos «Análisis», «Más recetados», «Más dispensados» y «Localidad agregada» en docs/glosario.md
- [x] T053 [P] Actualizar SPEC.md: §7 (API), §8 (pantalla), §9.2 (finalidad y localidad agregada) y §13 (D-16, por defecto `disabled`, decide protección de datos); y añadir la duda al índice docs/dudas.md con el siguiente número libre, sin crear la tarea de Jira sin permiso
- [x] T054 Regenerar apps/api/openapi.json con `pnpm --filter @mmx/api openapi` y comprobar que solo añade `/api/analisis/*` y `analisisHabilitado`
- [x] T055 Recorrer la tabla de specs/026-medicine-analytics-dashboard/quickstart.md en el navegador y corregir lo que falle
- [x] T056 [P] Añadir `ANALYTICS_DASHBOARD` con valor `disabled` a `envBase` en infra/np/main.bicep; activarla ahí solo si el entorno no tiene datos reales o D-16 está resuelta
- [x] T057 Ejecutar, en paralelo cuando sean independientes, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:int` y `pnpm --filter @mmx/web test:e2e`, y anotar el resultado en specs/026-medicine-analytics-dashboard/tasks.md

**Resultados (2026-12-22)**

- T001: sin fallos previos en `pnpm lint`, `pnpm typecheck` y `pnpm test`.
- T050: p95 de 1,6 y 2,6 s en dos medidas (detalle en quickstart.md). Se leen una sola vez veterinarios, catálogo y titulares, y los
  envases de «Movimientos» se suman en SQL.
- T051: el botón «Preguntar» del asistente, anterior a este panel, no llega a AA en modo oscuro (2,62). La prueba lo excluye.
- T054: además de lo previsto, recoge `ventas_dia`, que ya estaba en el código y faltaba en el fichero.
- T055: recorrido con salidas importadas inventadas y la API real; los demás pasos, con las pruebas de API, PostgreSQL y navegador.
  El lector de pantalla no se ha probado con una persona: solo nombres, papeles y avisos.
- T057: lint y tipos sin errores; 2.288 pruebas unitarias; 64 con PostgreSQL; 137 de navegador.

---

## Dependencies & Execution Order

```text
Setup (T001–T003) → Foundational (T004–T009) → US1 (T010–T025) ─┬→ US3 (T033–T035)
                                                                 ├→ US5 (T036–T039)
                                                                 └→ US4 (T040–T049) → US2 (T068–T071, T073)
Final (T050–T057) y convergencia (T058–T067) → documentación (T072) → validación antes de activar (T074–T077)
```

- US3, US4 y US5 dependen de la página y la consulta de US1, pero no entre sí. La US2 necesita además la US4. Comparten `analisis.ts` (esquemas,
  agregación, ruta) y la página: con una sola persona, en el orden de las fases.
- US4 depende además de la licencia del INE (T040). Su bloqueo no retrasa las demás.
- specs/027 mejora la US2, pero no la bloquea.
- Dentro de cada historia: pruebas que fallan → esquemas → consultas → agregación → ruta → pantalla → extremo a extremo.

## Cobertura de requisitos

| Requisitos                     | Tareas                                   |
| ------------------------------ | ---------------------------------------- |
| FR-001, FR-002                 | T002, T005, T006, T009, T012, T024, T074 |
| FR-003, FR-004, FR-005         | T004, T013, T021, T023, T049, T070, T080 |
| FR-006, FR-007, FR-008         | T007, T008, T010, T011, T015–T019, T060  |
| FR-009, FR-010, FR-011, FR-012 | T010, T013, T017, T022, T023             |
| FR-013, FR-014, FR-015         | T062, T065, T067, T068, T071             |
| FR-016                         | T033–T035                                |
| FR-017, FR-018                 | T016, T018, T036–T039, T059              |
| FR-019, FR-023, FR-024         | T040–T042, T044, T046–T048               |
| FR-020, FR-021, FR-022         | T043, T046, T049, T065, T079             |
| FR-025, FR-026, FR-027, FR-028 | T022, T023, T051, T058, T061             |
| FR-029                         | T012, T020, T035, T038, T048             |
| FR-030, FR-031, FR-032         | T069–T071, T073, T078, T081              |
| SC-001, SC-006                 | T077                                     |
| SC-002                         | T011                                     |
| SC-003, SC-004                 | T044, T071, T073, T078                   |
| SC-005                         | T050, T075                               |
| SC-007                         | T051, T076                               |

## Parallel Example

```text
US1, pruebas:         T010, T011, T012, T013
US1, implementación:  T022 mientras avanza la API (T014–T020); T021 al terminar T013
US4, pruebas:         T042 y T043 (mismo fichero, seguidas) con T044
Final:                T051, T052, T053, T056; T050 sola, para no alterar la medida
Validación:           T075, T076 y T077 a la vez; T074 no depende de ellas
```

## Implementation Strategy

1. **MVP**: fases 1–3. Validar el cuadre con el registro (T011) antes de seguir: si no cuadra, nada de lo demás sirve.
2. **Ampliar**: US3 y US5; cada una es entregable.
3. **Localidades** al final, US4 y después US2, con su prueba de privacidad (T044) escrita antes que la consulta.
4. Desplegar siempre con el interruptor apagado hasta resolver D-16 (resuelta el 2026-12-25).

## Phase 9: Convergence

- [x] T058 Mostrar la fecha además de la hora de los datos en apps/web/src/paginas/analisis.tsx, con su comprobación en apps/web/e2e/analisis.spec.ts per FR-025 (partial)
- [x] T059 No elegir un nombre vacío al agrupar medicamentos y, si no hay ninguno, mostrar el código nacional, en packages/reports/src/analisis.ts, con su caso en packages/reports/test/analisis.test.ts per FR-017 (partial)

## Phase 10: Convergence

- [x] T060 Contar envases de las salidas importadas solo si su cantidad es un número sin más en packages/reports/src/datos.ts, con pruebas que pasen por la importación en packages/reports/test/registros.int.test.ts per US1/AC10, FR-006 (contradicts)
- [x] T061 Mostrar los meses y la cobertura cuando no se reconoce ninguna localidad en apps/web/src/paginas/analisis.tsx per FR-026 (partial)
- [x] T062 Agrupar «S.L.» y «SL» en packages/reports/src/analisis.ts, con su caso en packages/reports/test/analisis.test.ts per FR-014 (partial)
- [x] T063 No dejar el filtro activo en «Cargando…» si fallan las salidas en apps/web/src/paginas/analisis.tsx per plan: contrato de la pantalla (partial)
- [x] T064 Avisar y ofrecer «Reintentar» si falla al actualizar datos ya cargados en apps/web/src/paginas/analisis.tsx per plan: contrato de la pantalla (partial)

## Phase 11: Convergence

- [x] T065 No contar dos veces a la misma persona, ni separar un centro, por escribir sus iniciales con o sin puntos en packages/reports/src/analisis.ts, con casos en packages/reports/test/localidades.test.ts y analisis.test.ts per FR-020, FR-014 (partial)
- [x] T066 Mantener «Filtro sin datos en este periodo» si falla al actualizar en apps/web/src/paginas/analisis.tsx per plan: contrato de la pantalla (partial)

## Phase 12: Convergence

- [x] T067 Comparar los nombres de centros y personas sin signos ni espacios («Pet's Clinic» y «Pets Clinic»), sin cambiar medicamentos, números ni municipios, en packages/reports/src/analisis.ts y localidades.ts, con sus casos per FR-014 (partial)

## Phase 13: User Story 2 - Localidad de los centros y filtro por localidad (Priority: P2)

**Goal**: ver de qué localidades son los centros y filtrar por localidad del cliente o del centro, sin identificar a nadie.

**Independent Test**: con una localidad de 5 veterinarios, 5 centros y 5 clientes y otra de un solo veterinario, solo la
primera se nombra y se puede filtrar, y ningún nombre ni número de colegiado sale del servidor.

Sustituye lo hecho para centros y profesionales en las fases anteriores (fase 4, T062, T065, T067). Va después de la US4
porque necesita los titulares para aplicar el mínimo.

- [x] T068 [US2] Retirar profesionales y centros de esquemas, respuestas, filtros, descargas y pantalla en packages/shared/src/schemas/analisis.ts, packages/reports/src/analisis.ts, apps/api/src/rutas/analisis.ts y apps/web/src/paginas/analisis.tsx per FR-013
- [x] T069 [US2] Recuento de recetas por localidad del centro y opciones de localidad en packages/reports/src/localidades.ts y datos.ts per FR-030
- [x] T070 [US2] Filtro por localidad del cliente o del centro, con mínimo de 5, agrupación y sin combinar, en localidades.ts, la ruta y la pantalla per FR-031, FR-032
- [x] T071 [US2] Pruebas de mínimos, resta, privacidad y errores en packages/reports/test/, apps/api/test/analisis.test.ts, apps/web/src/lib/analisis.test.ts y apps/web/e2e/analisis.spec.ts per SC-003, SC-004
- [x] T072 Actualizar SPEC.md, docs/dudas.md, docs/glosario.md, ayuda, openapi.json y los documentos de este spec
- [x] T073 [US2] Agrupar con las localidades que no reúnen el mínimo las siguientes más pequeñas, también en las opciones de filtro, para que restar del total no acote la oculta; en packages/reports/src/localidades.ts, con su caso en packages/reports/test/localidades.test.ts per FR-031, SC-004

**Resultados (2026-12-22)**: lint y tipos sin errores; 2.296 pruebas unitarias; 56 de informes con PostgreSQL; 138 de navegador.
La prueba de velocidad pasa con el equipo tranquilo (p95 de 1,7 s) y falló tres veces con él muy cargado (quickstart.md).

Tras el análisis de coherencia:

- [x] T078 [US2] Exigir el mínimo en cada mes con datos a localidades, filas, porcentajes y opciones de filtro, y ocultar en todo el periodo lo que no se vea en un mes; en packages/reports/src/localidades.ts, con su caso en packages/reports/test/localidades.test.ts per FR-031, SC-004
- [x] T079 [US4] Aplicar a la localidad del cliente el mínimo de titulares, veterinarios y centros; en packages/reports/src/localidades.ts, con sus casos en packages/reports/test/localidades.test.ts y apps/api/test/analisis.test.ts per FR-020, US2/AC2
- [x] T080 Explicar el mínimo por mes y que alguna localidad puede faltar para proteger a otra, en apps/web/src/paginas/analisis.tsx y packages/shared/src/ayuda/secciones.ts, y corregir spec.md, SPEC.md y los documentos de este spec per FR-005, FR-006, SC-005

**Resultados tras T078–T080**: lint y tipos sin errores; 2.298 pruebas unitarias; 56 de informes con PostgreSQL (p95 de 1,1 s; con
localidad, 0,8 s como máximo); 138 de navegador.

**Checkpoint**: todas las historias vigentes completas.

## Phase 14: Validación antes de activar en producción

Sin código. `ANALYTICS_DASHBOARD` sigue en `disabled` hasta terminarlas. Anotar cada resultado en
specs/026-medicine-analytics-dashboard/quickstart.md, sin datos personales ni nombres internos.

- [x] T074 Obtener de la persona responsable de protección de datos la confirmación de D-16: base jurídica, alta en el RAT y aviso a los clientes; cerrar DUDA-31 en docs/dudas.md y D-16 en SPEC.md per FR-002
- [ ] T075 [P] Medir en el entorno de pruebas, con datos inventados, la vista «último año» sin filtro y con localidad: menos de 3 s en el 95 %; anotarlo en specs/026-medicine-analytics-dashboard/quickstart.md per SC-005
- [ ] T076 [P] Recorrer el panel con un lector de pantalla real y anotar el resultado en specs/026-medicine-analytics-dashboard/quickstart.md per SC-007
- [ ] T077 [P] Hacer la sesión con personas (menos de 30 segundos para los cinco más recetados; 4 de 5 explican la diferencia) y anotarla, sin nombres, en specs/026-medicine-analytics-dashboard/quickstart.md per SC-001, SC-006

## Phase 15: Convergence

- [x] T081 Decidir una sola vez qué localidades de clientes se ven, para el bloque y para el filtro: si no, «Otras localidades» menos una filtrable daba la oculta; en packages/reports/src/localidades.ts, con su caso en packages/reports/test/localidades.test.ts per FR-031, SC-004 (partial)

## Phase 16: Convergence

Resultado de la revisión de simplicidad y riesgo (ponytail-review).

- [x] T082 Limitar el periodo a 2 años, porque cinco podían agotar la memoria del servidor, en packages/shared/src/schemas/analisis.ts, con sus casos en apps/api/test/analisis.test.ts y apps/web/src/lib/analisis.test.ts per FR-003, SC-005 (partial)
- [x] T083 Contar recetas distintas con una sola función en packages/reports/src/analisis.ts y localidades.ts per plan: agregación pura (unrequested)
- [x] T084 Calcular los porcentajes de la pantalla con una sola función en apps/web/src/lib/analisis.ts y apps/web/src/paginas/analisis.tsx per FR-010 (unrequested)
- [x] T085 No exportar lo que solo usa su fichero en packages/shared/src/schemas/analisis.ts, packages/reports/src/analisis.ts y localidades.ts per plan: agregación pura (unrequested)

## Phase 17: Derecho de oposición

T074 confirmada el 2026-12-25. T075 a T077 siguen pendientes.

- [x] T086 Crear `oposicion_estadisticas` y `oposicion_dato` en packages/db/migrations/0031_oposicion_estadisticas.sql y packages/db/src/schema/recetas.ts per FR-033
- [x] T087 Registrar, retirar y marcar en packages/reports/src/oposiciones.ts, y excluir en packages/reports/src/datos.ts, con sus casos en packages/reports/test/registros.int.test.ts per FR-033, SC-005
- [x] T088 Marcar lo nuevo al guardarlo en apps/api/src/servicios/dispensaciones.ts, recetas.ts e importaciones.ts, con sus casos en apps/api/test/analisis.test.ts per FR-033
- [x] T089 Rutas en apps/api/src/rutas/analisis.ts y formulario en apps/web/src/paginas/analisis.tsx, con sus casos en apps/web/e2e/analisis.spec.ts per FR-033
- [x] T090 Cerrar D-16 y DUDA-31 y activar el panel en infra/np/main.bicep per FR-002

## Phase 18: Convergence

- [x] T091 No impedir registrar ni retirar una oposición por un dato cifrado dañado: tratar solo ese dato como ausente y seguir con los demás, en packages/reports/src/oposiciones.ts, con su caso en apps/api/test/analisis.test.ts per FR-033 (partial)
- [x] T092 [P] Probar que una receta ya dispensada, guardada de nuevo con el DNI enmascarado (specs/023), sigue sin contar si la oposición coincide solo por DNI, en apps/api/test/analisis.test.ts per FR-033, Constitution II (partial)
- [x] T093 [P] Pasar la ayuda «Ver un DNI completo» de la sección «Análisis» a «Registros y reportes», donde está el botón, en packages/shared/src/ayuda/secciones.ts per FR-019 (unrequested)
- [x] T094 [P] Poner al día plan.md y data-model.md de este spec: la migración 0031, las dos rutas de oposición y el interruptor activado en infra/np per plan: almacenamiento y endpoints (contradicts)
