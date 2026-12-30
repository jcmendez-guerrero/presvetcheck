# Tasks: Persona destinataria en la trazabilidad por lote

**Input**: Design documents from `/specs/036-traceability-recipient/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/api.md](./contracts/api.md), [contracts/ui.md](./contracts/ui.md),
[quickstart.md](./quickstart.md)

**Tests**: incluidos; los exige la constitución (principio II). En cada historia se escriben antes y deben fallar.

**Organization**: por historia de usuario. Sin fase de preparación: no hay dependencias, configuración ni migraciones.

## Phase 1: Foundational (bloquea US1 a US4)

**Purpose**: el contrato y el cálculo de destinatarios, sin exponerlos todavía

- [x] T001 Añadir `DestinatariosBody` (`cn`, `lote` obligatorio, `uso`), `Destinatario` y `DestinatariosResponse`, con sus tipos inferidos, a `packages/shared/src/schemas/trazabilidad.ts` (contracts/api.md); corregir el comentario de cabecera del fichero
- [x] T002 [P] Añadir `rega?: string | null` a `Salida` en `packages/reports/src/salidas.ts` y rellenarlo en `salidas()` de `packages/reports/src/datos.ts` solo con `incluirPropietario`; nulo en `salidasImportadas()`. Sin tocar ninguna columna exportada (R3)
- [x] T003 Escribir en `packages/reports/test/trazabilidad.test.ts` los casos (`it.each`) de `destinatariosDe()`: con receta, online, tienda sin datos, importada, solo dirección, solo nombre, REGA, `borrable` (solo venta propia en la tienda), dato `ILEGIBLE`, anulada (en el mapa, no en el recuento), fracción, lote con otras mayúsculas o espacios, otro lote excluido, y que el resultado nunca lleva `dni`; e invariante de SC-003
- [x] T004 Implementar `destinatariosDe(salidas, lote)` en `packages/reports/src/trazabilidad.ts` con `claveLote`, `ILEGIBLE` y `totalesDe` (R2, R4, data-model.md); hacer pasar T003

**Checkpoint**: `pnpm typecheck` y los tests pasan; nada nuevo visible

---

## Phase 2: User Story 1 - Ver a quién se entregó cada envase de un lote (Priority: P1) 🎯 MVP

**Goal**: el recorrido de un lote muestra a la persona destinataria de cada entrega, con el acceso apuntado

**Independent Test**: un lote con entrega con receta, online y en la tienda sin datos muestra dos destinatarios y una
«Persona no identificada»

### Tests

- [x] T005 [P] [US1] Tests de API en `apps/api/test/trazabilidad.test.ts` para `POST /api/trazabilidad/destinatarios`: los tres roles; 401 sin sesión y 403 con un usuario sin ningún rol; 400 sin lote; 404 sin apunte si no hay movimientos; `no-store`; titular de la receta, comprador online, alta manual e importada; ningún DNI en la respuesta, tampoco enmascarado; un apunte con `cn`, `lote`, `uso: 'pantalla'` y `entregas`, sin datos personales. Mantener los tests que prueban que `recorrido` y `buscar` no llevan datos personales
- [x] T006 [P] [US1] Tests en `apps/web/e2e/trazabilidad.spec.ts`: nombre, teléfono y dirección en su fila; «Persona no identificada» y «Sin datos de contacto»; «—» en entradas y retiradas; en el medicamento completo no se llama a la ruta; una sola petición al volver a la pestaña

### Implementation

- [x] T007 [US1] Implementar `destinatarios()` en `apps/api/src/servicios/trazabilidad.ts`: salidas con `incluirPropietario: true, dniCompleto: false`, `destinatariosDe()` y `appendAudit` (`trazabilidad_destinatarios`) confirmado antes de devolver; 404 sin apunte si el lote no tiene movimientos (R5)
- [x] T008 [US1] Añadir `POST /api/trazabilidad/destinatarios` (respuesta JSON) a `apps/api/src/rutas/trazabilidad.ts` con `ROLES.lecturaRegistros` y `no-store`, y `*.destinatarios` a `REDACCION` en `apps/api/src/app.ts`; hacer pasar T005
- [x] T009 [US1] Añadir a `apps/web/src/paginas/trazabilidad.tsx` la consulta de destinatarios solo con lote (`gcTime: 0`, `staleTime: Infinity`, `retry: false`, sin recarga al recuperar el foco, R6) y la columna «Persona destinataria», con `print:hidden`; hacer pasar T006

**Checkpoint**: MVP utilizable: se ve a quién avisar y cada acceso queda apuntado

---

## Phase 3: User Story 2 - Sacar la lista de personas a avisar (Priority: P1)

**Goal**: recuento de entregas localizables y lista descargable

**Independent Test**: lote con entregas de 2, 1 y 1 envases, dos con contacto: el resumen y las tres filas de la lista
cuadran

### Tests

- [x] T010 [P] [US2] Tests de `tablaAvisar()` en `packages/reports/test/trazabilidad.test.ts`: columnas de contracts/api.md, vigentes con y sin contacto, sin anuladas, dos entregas a la misma persona en dos filas
- [x] T011 [P] [US2] Tests de API en `apps/api/test/trazabilidad.test.ts` con `uso: 'lista'`: Excel, nombre de fichero, contenido sin DNI y su apunte
- [x] T012 [P] [US2] Tests en `apps/web/e2e/trazabilidad.spec.ts`: recuento, fracciones, descarga y aviso de movimientos sin lote junto al recuento

### Implementation

- [x] T013 [US2] Implementar `tablaAvisar()` en `packages/reports/src/trazabilidad.ts` y exportarla; hacer pasar T010
- [x] T014 [US2] Responder a `uso: 'lista'` con `aXlsx` en `apps/api/src/rutas/trazabilidad.ts`; hacer pasar T011
- [x] T015 [US2] Añadir el bloque «Personas a avisar» con el recuento y la descarga (`descargar` ya admite cuerpo) a `apps/web/src/paginas/trazabilidad.tsx`; hacer pasar T012

**Checkpoint**: se puede atender una retirada de principio a fin

---

## Phase 4: User Story 3 - Entregar el informe con o sin destinatarios (Priority: P2)

**Goal**: el informe solo lleva destinatarios si se pide cada vez

**Independent Test**: los dos informes del mismo lote; solo el pedido con destinatarios los contiene

### Tests

- [x] T016 [P] [US3] Tests en `packages/reports/test/trazabilidad.test.ts`: `tablasTrazabilidad(r)` igual que antes; con destinatarios, sus tres columnas al final de «Salidas» y la fila «Contiene datos personales»
- [x] T017 [P] [US3] Tests de API en `apps/api/test/trazabilidad.test.ts` con `uso: 'informe'` e `'impreso'`: contenido, apunte y ningún DNI
- [x] T018 [P] [US3] Tests en `apps/web/e2e/trazabilidad.spec.ts`: en `emulateMedia('print')` no hay destinatarios ni recuento, tampoco con la casilla marcada; solo tras «Imprimir» con apunte correcto, con la advertencia, y se ocultan otra vez en `afterprint`; la casilla se desmarca tras cada uso; si `impreso` falla, no se abre la impresión

### Implementation

- [x] T019 [US3] Añadir el parámetro opcional de destinatarios a `tablasTrazabilidad()` en `packages/reports/src/trazabilidad.ts`; hacer pasar T016
- [x] T020 [US3] Responder a `uso: 'informe'` e `'impreso'` en `apps/api/src/servicios/trazabilidad.ts` y `apps/api/src/rutas/trazabilidad.ts`; hacer pasar T017
- [x] T021 [US3] Añadir la casilla «Incluir destinatarios en el informe» y las dos salidas a `apps/web/src/paginas/trazabilidad.tsx` (R7); hacer pasar T018

---

## Phase 5: User Story 4 - Acreditar quién ha visto los destinatarios (Priority: P2)

**Goal**: ningún dato sale sin su apunte y los apuntes se pueden revisar. El apunte ya se escribe desde US1; aquí se prueba
el fallo, se avisa en pantalla y se añade la lista

**Independent Test**: con el apunte fallando, el recorrido se ve sin destinatarios y no se entrega ninguna descarga

### Tests

- [x] T022 [P] [US4] Tests en `apps/api/test/trazabilidad.test.ts`: con `appendAudit` fallando, los cuatro usos responden error sin datos personales; un apunte por acceso; ni la respuesta de error ni el log contienen nombre, teléfono o dirección; y en `apps/api/test/asistente-linea.test.ts`, que el contexto del asistente no los lleva
- [x] T023 [P] [US4] Tests en `apps/web/e2e/trazabilidad.spec.ts`: con la ruta fallando, el recorrido completo, el aviso, «Reintentar», y casilla y lista desactivadas
- [x] T024 [P] [US4] Tests en `apps/api/test/trazabilidad.test.ts` para `GET /api/trazabilidad/destinatarios/consultas`: 200 con los dos roles, 403 para `empleado`, fechas de Madrid, orden, nombre actual o identificador, y ningún dato de destinatarios
- [x] T025 [P] [US4] Test en `apps/web/e2e/trazabilidad.spec.ts`: «Consultas de destinatarios» con filtro de fechas, y ausente para `empleado`

### Implementation

- [x] T026 [US4] Añadir el aviso, «Reintentar» y la desactivación a `apps/web/src/paginas/trazabilidad.tsx`, y corregir lo que T022 descubra en `apps/api/src/servicios/trazabilidad.ts`; hacer pasar T022 y T023
- [x] T027 [US4] Extraer de `apps/api/src/servicios/consulta-dni.ts` la función que guarda el nombre en `usuario` junto al apunte y usarla también en `apps/api/src/servicios/trazabilidad.ts` (R5); los tests de `consulta-dni` no cambian
- [x] T028 [US4] Añadir el esquema de la lista a `packages/shared/src/schemas/trazabilidad.ts`, `consultas()` al servicio y la ruta a `apps/api/src/rutas/trazabilidad.ts`; hacer pasar T024
- [x] T029 [US4] Crear `apps/web/src/componentes/consulta-destinatarios.tsx` y mostrarlo en `apps/web/src/paginas/registros.tsx` junto a «Consultas de DNI»; hacer pasar T025

---

## Phase 6: User Story 5 - Anotar el contacto de quien compra sin receta en la tienda (Priority: P2)

**Goal**: contacto voluntario, mínimo, con su finalidad a la vista, borrable y fuera de los registros

**Independent Test**: dos ventas del mismo lote, una con contacto; las dos se confirman y solo la primera muestra a su
destinatario. No depende de las demás historias para vender; sí de US1 para verlo en el recorrido

### Tests

- [x] T030 [P] [US5] Casos de `validarContactoVoluntario()` en `packages/domain/test/venta-sustitucion.test.ts`: nulo, vacío, los dos, solo uno, espacios, con dirección, con documento. Los de `validarPropietario` no cambian
- [x] T031 [P] [US5] Tests de API en `apps/api/test/flujos.test.ts`: venta en la tienda sin datos, con los dos, con uno (400), con documento o dirección (400 sin repetir el dato); el pedido online y la dispensación con receta, igual que antes
- [x] T032 [P] [US5] Tests en `apps/web/e2e/documento-identidad.spec.ts`: en la tienda, solo nombre y teléfono con su finalidad, «Confirmar venta» activo sin datos y desactivado con uno solo; el caso online existente no cambia
- [x] T033 [P] [US5] Tests de API en `apps/api/test/dispensacion-anulacion.test.ts` para `DELETE /api/dispensaciones/:id/contacto`: los estados de contracts/api.md; vacía también dirección, documento y `dni_hash` antiguos; todos los envases de la venta; `dispensacion` idéntica; apunte sin los datos; si el apunte falla, no se borra nada
- [x] T034 [P] [US5] Tests en `packages/reports/test/exportaciones.test.ts`: `tablaTodasSalidas` con `incluirPropietario` deja vacío el propietario de la venta en la tienda, no el de receta ni online, y con `dniRetira` lo mantiene
- [x] T035 [P] [US5] Test en `apps/web/e2e/trazabilidad.spec.ts`: «Borrar contacto» solo en entregas borrables y para los dos roles, con confirmación, y la fila pasa a «Persona no identificada»

### Implementation

- [x] T036 [US5] Implementar `validarContactoVoluntario()` en `packages/domain/src/venta.ts`, con `DomainError('VALIDACION')` y mensaje en español; hacer pasar T030
- [x] T037 [US5] Llamarla en la venta sin receta presencial de `apps/api/src/servicios/dispensaciones.ts`, sin tocar la llamada de la dispensación con receta; hacer pasar T031
- [x] T038 [US5] Cambiar la tarjeta 3 de `apps/web/src/paginas/venta.tsx` en presencial (contracts/ui.md) y no enviar dirección ni documento, tampoco si se escribieron antes de cambiar de canal; hacer pasar T032
- [x] T039 [US5] Implementar `borrarContacto()` en `apps/api/src/servicios/dispensaciones.ts` (R8) y su ruta en `apps/api/src/rutas/operativa.ts`; hacer pasar T033
- [x] T040 [US5] Vaciar el propietario de la venta en la tienda en `tablaTodasSalidas()` de `packages/reports/src/movimientos.ts`, salvo con `dniRetira`; hacer pasar T034
- [x] T041 [US5] Añadir «Borrar contacto» con confirmación a `apps/web/src/paginas/trazabilidad.tsx`; hacer pasar T035

---

## Phase 7: Polish & Cross-Cutting

- [x] T042 [P] Añadir «Persona destinataria» y actualizar «Trazabilidad» en `docs/glosario.md`
- [x] T043 [P] Actualizar «Trazabilidad» (cómo localizar a quien recibió un lote, borrar un contacto y revisar las consultas) y «Venta sin receta» en `packages/shared/src/ayuda/secciones.ts`
- [x] T044 [P] Actualizar `SPEC.md`: §4.7 (contacto voluntario), §7 (rutas nuevas), §8 punto 10c, §9.1 y §9.2 (acceso apuntado, finalidad, borrado, nombre del personal y registro de tratamientos)
- [x] T045 [P] Anotar en `specs/022-medicine-lot-traceability/spec.md` que specs/036 sustituye la historia 4, FR-019 a FR-021 y SC-006, y en su `tasks.md` que T028 a T034 no se harán
- [x] T046 Ampliar la prueba de volumen de `packages/reports/test/trazabilidad.int.test.ts` con destinatarios cifrados y comprobar SC-006; ejecutar `pnpm test:int`
- [x] T047 Ejecutar `pnpm lint && pnpm typecheck && pnpm test`, `pnpm test:e2e` y el recorrido manual de `specs/036-traceability-recipient/quickstart.md`, cronometrando SC-001; en la revisión, comprobar que no se guarda ninguna copia de listas ni informes (FR-017)

---

## Dependencies & Execution Order

- **Foundational** (T001 a T004) bloquea US1 a US4. T003 va antes de T004.
- **US1** bloquea US2, US3 y US4, que amplían su ruta y su página.
- **US2, US3 y US4** no dependen entre sí, pero editan los mismos ficheros: se hacen en serie.
- **US5**: la venta y los registros no dependen de nada; T035 y T041 (botón de borrado) necesitan US1.
- **Polish** al final; T042 a T045 pueden ir en paralelo.

### Parallel Opportunities

- T001 con T002; T005 con T006; T010 a T012; T016 a T018; T022 con T023; T030 a T032; T042 a T045.
- US5, salvo T035 y T041, junto a US1 a US4.

## Implementation Strategy

1. **MVP**: Foundational y US1. Ya se ve a quién avisar y queda apuntado.
2. **Primer PR**: MVP, US2, US3, US4 y la parte de documentación que les toca.
3. **Segundo PR**: US5, con su Ayuda y `SPEC.md` §4.7. Es un cambio de la venta y se revisa mejor aparte.
4. **Antes de usarlo con datos reales**: la revisión del registro de tratamientos que pide la spec, fuera del código.
