# Tasks: DNI visible al introducir los datos y enmascarado después

**Input**: Design documents from `specs/038-visible-dni-data-entry/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/api.md, quickstart.md

**Tests**: incluidas; la constitución (principio II) exige pruebas. En las historias 1 y 2 se escriben antes y deben
fallar primero, salvo las que fijan algo que ya funciona (se indica).

**Formato**: `[ID] [P?] [Historia] Descripción`. **[P]**: se puede hacer en paralelo (otro fichero, sin dependencias).

## Phase 1: Setup

- [x] T001 Comprobar que `pnpm i && pnpm lint && pnpm typecheck && pnpm test` pasa antes de empezar; si algo falla, anotarlo en specs/038-visible-dni-data-entry/tasks.md

No hay dependencias, configuración ni migraciones nuevas.

## Phase 2: Foundational

Sin tareas: los datos y la función que tapa la ficha ya existen.

---

## Phase 3: User Story 1 - Comprobar el DNI al completar el registro (Priority: P1) 🎯 MVP

**Goal**: con el registro pendiente, la ficha enseña el DNI completo aunque la receta ya esté dispensada.

**Independent Test**: dispensar con el registro para después, abrir la ficha, ver el DNI entero, cambiarlo y guardar.

### Tests

- [x] T002 [US1] En apps/api/test/receta-dni-enmascarado.test.ts, añadir el caso «con el registro pendiente se ve completo»: confirmar con `registroDiferido: true` y el DNI también en `extraccion` y en otro campo, dispensar solo una parte y comprobar, con los dos roles que abren recetas, que `GET /api/recetas/:id` trae el DNI completo en `confirmacion`, `extraido` y `extraccion.ocrTexto`; después dispensar el resto y comprobar lo mismo (FR-001, FR-003)
- [x] T003 [US1] En el mismo fichero, añadir: `PUT /api/recetas/:id/registro` con otro DNI entero guarda el nuevo, y sin tocarlo conserva el original (FR-002)

### Implementation

- [x] T004 [US1] En apps/api/src/servicios/recetas.ts, hacer que `enmascararFicha` devuelva la ficha sin tapar también si `f.confirmacion?.registroDiferido` es verdadero y `f.registroCompletadoAt` es nulo, y actualizar su comentario (R1). No tocar `conservarDni` (R3). **Va en el mismo commit que T008**

**Checkpoint**: el fallo comunicado está resuelto. No se publica sin la historia 2.

---

## Phase 4: User Story 2 - El DNI se oculta al terminar la introducción de datos (Priority: P1)

**Goal**: al completar el registro, el DNI se tapa en la ficha y nadie puede volver a destaparlo por esa vía. Los informes
no lo enseñan nunca.

**Independent Test**: completar el registro, abrir la ficha y ver el registro de salidas con datos del propietario: el DNI
completo no sale.

### Tests

- [x] T005 [US2] En apps/api/test/receta-dni-enmascarado.test.ts, añadir: tras completar el registro, la respuesta entera de `GET /api/recetas/:id` no contiene el DNI con ninguno de los dos roles, tampoco después de anular la dispensación; con el registro aún pendiente, anular no lo tapa (FR-005)
- [x] T006 [US2] En el mismo fichero, añadir una tabla de casos (`it.each`) con la receta dispensada en parte y con toda la entrega anulada: sin registro pendiente, `PUT /api/recetas/:id/confirmacion` con `registroDiferido: true` no destapa el DNI ni añade la receta a `GET /api/pendientes`; con el registro pendiente, un borrador (`comprobadoConOriginal: false`, `registroDiferido: false`) lo conserva pendiente y el DNI sigue completo, y confirmar con `registroDiferido: false` lo cierra y tapa el DNI (FR-005, R2)
- [x] T007 [US2] En el mismo fichero, añadir pruebas que fijan lo que ya funciona. Con el registro pendiente, no contienen el DNI completo: `GET /api/registros/salidas` y `GET /api/registros/todas-salidas` con `incluirPropietario=1`, la exportación de salidas, el reporte semanal y `POST /api/recetas/:id/evaluar`. Guardar la máscara `****5678Z` conserva el original; otra máscara da `DNI_INVALIDO` sin el DNI en el mensaje; y ningún `audit_event` de la receta contiene el DNI. El asistente no necesita prueba nueva: apps/api/test/asistente-linea.test.ts ya comprueba que no recibe datos del titular, y no depende del registro (FR-006, FR-008, FR-010)

### Implementation

- [x] T008 [US2] En apps/api/src/servicios/recetas.ts, dentro de `confirmar`, sustituir la condición `estado === 'DISPENSADA_PARCIAL'` que protege `registroDiferido` por `primeraDispensacionAt` no nulo, y guardarlo como verdadero solo si `anterior` ya lo tenía y la petición es un borrador o también lo pide; actualizar el comentario (R2, tabla de transiciones de data-model.md)
- [x] T009 [P] [US2] En apps/web/src/paginas/revision-dni.test.tsx, cambiar la ayuda esperada a «Oculto porque el registro ya está completado» y, en apps/web/src/paginas/revision.tsx, el texto a «Oculto porque el registro ya está completado. Para cambiarlo, escribe el documento entero.» (FR-007)
- [x] T010 [P] [US2] En packages/shared/src/ayuda/secciones.ts, sección «Datos personales y conservación», explicar que el DNI del titular se ve mientras se introducen los datos y se oculta, salvo los últimos caracteres, al completar el registro (FR-007)

**Checkpoint**: historias 1 y 2 completas; se pueden publicar juntas.

---

## Phase 5: User Story 3 - Ver lo que se escribe en cualquier formulario (Priority: P2)

**Goal**: fijar con pruebas que los formularios enseñan el DNI mientras se escribe.

**Independent Test**: el valor escrito aparece entero en el campo.

- [x] T011 [US3] En apps/web/src/paginas/revision-dni.test.tsx, comprobar que `DatosRegistro` (receta, alta manual y registro) y `CampoDocumento` (venta y psicótropo) enseñan `12345678Z` entero y en un campo de texto normal; revisar en apps/web/src/paginas/analisis.tsx que el campo de la oposición también lo es (FR-004). Mantener en verde el caso `12345678A` de ese fichero, que ya comprueba el aviso de letra incorrecta (historia 1, escenario 4)

---

## Phase 6: Polish & Cross-Cutting Concerns

- [x] T012 [P] Actualizar SPEC.md §4.7 («Presencial con receta»): el DNI se ve completo hasta completar el registro o, si no queda pendiente, hasta la primera dispensación (specs/023 y specs/038)
- [x] T013 [P] En specs/023-controlled-dni-unmask/spec.md, anotar en FR-013, SC-007, el escenario 7 de la historia 1 y la aclaración del 2026-12-19 que specs/038 los sustituye en parte
- [x] T014 Ejecutar `pnpm lint && pnpm typecheck && pnpm test`, comprobar que apps/api/test/consulta-dni.test.ts pasa sin haberlo modificado (FR-009), y hacer el recorrido a mano de specs/038-visible-dni-data-entry/quickstart.md
- [ ] T015 Antes de publicar en producción, informar a quien lleva la protección de datos de que el DNI queda a la vista del personal hasta completar el registro, junto con la validación pendiente de specs/023, y anotar el resultado en specs/038-visible-dni-data-entry/spec.md

---

## Dependencies & Execution Order

- T001 → historias 1 y 2 → T014 → T015.
- **Historia 1**: T002 y T003 (mismo fichero, en orden) → T004.
- **Historia 2**: T005 a T007 (mismo fichero, en orden) → T008. T009 y T010 no dependen de nada.
- **T004 y T008 van en el mismo commit**: T004 solo permitiría destapar un DNI con una petición.
- **Historia 3**: T011 después de T009 (mismo fichero). No depende de la API.
- T012 y T013 en cualquier momento, en el mismo PR.

## Parallel Example

```text
Una persona: T002 → T003 → T005 → T006 → T007 → T004 + T008   (API)
Otra:        T009 → T011, T010, T012, T013                    (textos, web y documentos)
```

## Implementation Strategy

**MVP**: historias 1 y 2 juntas, porque la 1 sola debilita la protección del DNI. La historia 3 solo añade pruebas. Todo
cabe en un PR.

## Phase 7: Convergence

- [x] T016 Deshacer en specs/023-controlled-dni-unmask/spec.md los cambios de formato y dejar solo las cuatro notas de T013 per T013 (unrequested)
- [x] T017 Ajustar a 120 caracteres el comentario de `enmascararFicha` en apps/api/src/servicios/recetas.ts per Constitution I (partial)
