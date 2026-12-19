---

description: "Lista de tareas de 020-registries-table-navigation"
---

# Tareas: Tabla de registros navegable

**Entrada**: documentos de diseño en `specs/020-registries-table-navigation/`

**Requisitos previos**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/api-ficha-medicamento.md](contracts/api-ficha-medicamento.md),
[contracts/ui-tabla-registros.md](contracts/ui-tabla-registros.md), [quickstart.md](quickstart.md)

**Tests**: obligatorios por la constitución (principio II). Se escriben antes del código que prueban y deben fallar. La
web no tiene jsdom: las funciones puras van con Vitest y la interacción con Playwright, interceptando la API con
`page.route` como en `apps/web/e2e/busqueda-medicamentos.spec.ts`. Solo datos inventados.

## Formato: `[ID] [P?] [Historia] Descripción`

- **[P]**: se puede hacer en paralelo (ficheros distintos, sin depender de una tarea sin terminar)
- **[Historia]**: US1, US2 o US3 de spec.md

---

## Fase 1: Preparación

- [X] T001 Crear la rama `020-registries-table-navigation` desde `origin/main`, llevar a ella `specs/020-registries-table-navigation/` y confirmar que `pnpm lint && pnpm typecheck && pnpm test` está en verde antes de empezar

---

## Fase 2: Base (bloquea a todas las historias)

**Objetivo**: la tabla vive en su propio componente, paginada y con sitio para las acciones de fila. Aún no filtra.

- [X] T002 Crear `apps/web/src/componentes/tabla-registro.tsx` con `TablaRegistro({ tabla, desde, hasta })` a partir de la tabla de `apps/web/src/paginas/registros.tsx`. Exportar desde ahí el tipo `Tabla`, con celdas `string | number | null`. Pintar 100 filas por página con «Anterior» y «Siguiente» (patrón de `apps/web/src/paginas/recepciones-tabla.tsx`), `<th scope="col">`, y el título con `role="status"` en el recuento de filas. Cada fila conserva su índice original como `key`
- [X] T003 Usar `<TablaRegistro/>` en `apps/web/src/paginas/registros.tsx`. `ver()` guarda `{ tabla, desde, hasta, carga }` con las fechas de esa petición, no las del formulario (research R10); `carga` es un contador que se usa como `key` para reiniciar la tabla. Si llegan respuestas desordenadas, solo cuenta la última petición. No tocar los botones de exportación

**Punto de control**: los seis registros se ven como antes, de 100 en 100.

---

## Fase 3: Historia 1 - Filtrar y ordenar la tabla de registros (Prioridad: P1) 🎯 MVP

**Objetivo**: encontrar filas con un buscador general, filtros por columna y orden.

**Prueba independiente**: con más de 500 filas, buscar parte de un lote y ver solo sus filas; ordenar por fecha; quitar los filtros y volver a verlas todas.

### Tests de la historia 1 (escribirlos primero; deben fallar)

- [X] T004 [P] [US1] Crear `apps/web/src/lib/registros-tabla.test.ts` con tablas `it.each` para `indexar`, `filtrar` y `ordenar`: mayúsculas, tildes y espacios de más; buscador y varias columnas a la vez; celda vacía que no coincide; texto que se queda vacío al normalizar y no filtra; números como celda; fechas dd/mm/aaaa entre años distintos; números con punto y con coma; columna mixta de lotes como texto; «2 cajas» antes que «10 cajas»; vacías al final en ambos sentidos; filas iguales en su orden original; la entrada no se modifica
- [X] T005 [P] [US1] Crear `apps/web/e2e/registros-tabla.spec.ts` interceptando `**/api/registros/**`, con un `describe` para la historia 1: los escenarios US1-1 a US1-7; un filtro que encuentra una fila de otra página y vuelve a la página 1; `aria-sort`; buscar y ordenar solo con teclado; y que la descarga XLSX pide la misma dirección con y sin filtros (FR-008)

### Implementación de la historia 1

- [X] T006 [US1] Crear `apps/web/src/lib/registros-tabla.ts`, sin E/S: `indexar(tabla)` (texto de cada celda con `normalizeText` de `@mmx/shared`), `filtrar(indice, { general, porColumna })` → índices de fila, y `ordenar(tabla, indices, orden)` con el tipo decidido por columna (research R4). T004 en verde
- [X] T007 [US1] Añadir a `apps/web/src/componentes/tabla-registro.tsx` el buscador, los filtros por columna, el orden en las cabeceras, «N de M filas», «Quitar filtros» y el mensaje sin resultados, según `contracts/ui-tabla-registros.md`. `indexar` con `useMemo`, texto con `useDeferredValue`, y página 1 al filtrar u ordenar. T005 en verde

**Punto de control**: la historia 1 se puede entregar sola.

---

## Fase 4: Historia 2 - Copiar una fila de forma limpia (Prioridad: P1)

**Objetivo**: copiar una fila para una hoja de cálculo, con o sin cabecera, o como texto.

**Prueba independiente**: copiar una fila y pegarla en una hoja vacía, cada valor en su columna; copiarla como texto y ver «Columna: valor».

### Tests de la historia 2 (escribirlos primero; deben fallar)

- [X] T008 [P] [US2] Añadir a `apps/web/src/lib/registros-tabla.test.ts` tablas `it.each` para `filaParaHoja` y `filaComoTexto`: orden de columnas; con y sin cabecera; vacías y `null` (celda vacía o «—»); tabulador, salto de línea y comillas; `=1+1`, `@SUMA(A1)`, `+SUMA(A1)` y `-SUMA(A1)` con apóstrofo delante; `-5`, `+34 600 000 000` y `00123` sin cambios
- [X] T009 [P] [US2] Añadir a `apps/web/e2e/registros-tabla.spec.ts` un `describe` para la historia 2, con permisos de portapapeles: las tres opciones en dos acciones; fila correcta con la tabla filtrada y ordenada, con todas sus columnas; «Fila copiada» anunciado; foco de vuelta en el botón de la fila; Escape cierra; y, con `navigator.clipboard.writeText` y `document.execCommand` forzados a fallar, texto seleccionado con instrucciones

### Implementación de la historia 2

- [X] T010 [US2] Añadir a `apps/web/src/lib/registros-tabla.ts` `filaParaHoja(columnas, fila, conCabecera)` y `filaComoTexto(columnas, fila)` según research R5. T008 en verde
- [X] T011 [US2] Crear `apps/web/src/componentes/dialogo-copia.tsx`: diálogo con `useFocusTrap` de `apps/web/src/lib/a11y.ts` que recibe un título y una lista de opciones `{ etiqueta, texto }`, copia con `copiarAlPortapapeles`, avisa al terminar y, si falla, enseña el texto en un `<textarea readOnly>` seleccionado con «Pulsa Ctrl+C (o Cmd+C en Mac) para copiarlo». Devolver el foco al botón de origen aunque el método alternativo de copia lo haya quitado (research R6)
- [X] T012 [US2] En `apps/web/src/componentes/tabla-registro.tsx`, añadir la primera columna fija (`sticky left-0`, con fondo propio) con el botón «Copiar fila», cuyo nombre accesible incluye el medicamento; abrir el diálogo con las tres opciones y el aviso de ceros a la izquierda; anunciar «Fila copiada» con `role="status"` unos segundos. T009 en verde

**Punto de control**: las historias 1 y 2 funcionan sin cambios en la API.

---

## Fase 5: Historia 3 - Ver la ficha organizada de un medicamento (Prioridad: P2)

**Objetivo**: ver los datos de un medicamento y sus movimientos del periodo por lote.

**Prueba independiente**: con dos lotes, entradas, salidas y una baja, abrir «Ver medicamento» y comprobar datos, lotes, movimientos y totales.

### Tests de la historia 3 (escribirlos primero; deben fallar)

- [X] T013 [P] [US3] Crear `packages/reports/test/ficha.test.ts` para `agruparPorLote`: dos lotes con totales; salida anulada visible que no suma; baja y su anulación que se compensan; los tres tipos de salida; fracción con 0 envases → `conFracciones`; altas aparte; importados marcados; sin lote al final; dos caducidades del mismo lote; lotes parecidos sin unir; movimientos por fecha; y un instante a las 23:30 UTC que cae al día siguiente en Madrid, en invierno y en verano
- [X] T014 [P] [US3] Crear `apps/api/test/registros-ficha.test.ts` con el arranque de `apps/api/test/recepciones-lista.test.ts`: respuesta 200 válida con `FichaMedicamento`; totales iguales a los de `/api/registros/entradas`, `todas-salidas` y `bajas` para el mismo código, lote y periodo (SC-005); importación anulada excluida; alta justificada solo en un psicótropo; fuera del catálogo con movimientos → `catalogo: null`; en el catálogo sin movimientos → `lotes: []`; ninguno → 404; código o fechas no válidos → 400; sin usuario → 401; los roles de `lecturaRegistros` → 200; y, con un propietario guardado, la respuesta no contiene ninguno de sus datos aunque se pida `incluirPropietario=1` (FR-020)
- [X] T015 [P] [US3] Añadir a `apps/web/e2e/registros-tabla.spec.ts` un `describe` para la historia 3: los escenarios US3-1 a US3-8; la petición usa el periodo de la tabla aunque cambie el formulario; error con «Reintentar» y tabla usable; y apertura y cierre con teclado

### Implementación de la historia 3

- [X] T016 [US3] Crear `packages/shared/src/schemas/registros.ts` con los esquemas zod `MovimientoFicha`, `TotalesFicha`, `LoteFicha` y `FichaMedicamento` de `contracts/api-ficha-medicamento.md`, con tipos inferidos, y exportarlo en `packages/shared/src/index.ts`
- [X] T017 [US3] Crear `packages/reports/src/ficha.ts` con `agruparPorLote({ entradas, salidas, bajas, altas })` → `{ lotes, totales }`, pura, según data-model.md; usar `fechaEntrada` y `plantillaDe`, y exportarla en `packages/reports/src/index.ts`. T013 en verde
- [X] T018 [US3] Añadir `GET /api/registros/medicamento/:cn` en `apps/api/src/rutas/registros.ts` con `preHandler: lectura` y parámetros zod. Pedir `reg.entradas`, `reg.salidas` (con `incluirPropietario: false, dniCompleto: false`) y `reg.bajas`; si es psicótropo, añadir de `reg.psicotropos` solo `ALTA` y `ANULACIÓN ALTA`; comparar el código por sus 6 primeras cifras; leer el catálogo con `MedicamentosService` (`presentacion`, `info`, `resumen`) sin `verificar`; 404 con `DomainError('NO_ENCONTRADO')`. T014 en verde
- [X] T019 [US3] Regenerar `apps/api/openapi.json` con `pnpm --filter @mmx/api openapi` y comprobar que el diff solo añade esta ruta
- [X] T020 [US3] Crear `apps/web/src/componentes/ficha-medicamento.tsx`: panel lateral con `useQuery`, `useFocusTrap` y el contenido de `contracts/ui-tabla-registros.md`, incluido el aviso de que no es el stock actual. «Copiar ficha» copia directamente el resumen de datos y totales por lote (solo hay un formato, así que no abre `DialogoCopia`) y comparte con él la alternativa manual, `CopiaManual`
- [X] T021 [US3] En `apps/web/src/componentes/tabla-registro.tsx`, añadir «Ver medicamento» en la columna de acciones si la celda `CÓDIGO NACIONAL` tiene 6 o 7 cifras, y abrir la ficha con el periodo de la tabla. «Filtrar la tabla por este medicamento» sustituye los demás filtros por el de esa columna. T015 en verde

**Punto de control**: las tres historias funcionan.

---

## Fase 6: Acabado

- [X] T022 [P] Actualizar la sección `registros` de `packages/shared/src/ayuda/secciones.ts` con filtrar, copiar una fila y ver un medicamento, en castellano claro, y ajustar `packages/assistant/test/indice.test.ts` si cambia el índice
- [X] T023 [P] Añadir «Ficha del medicamento» a la tabla de `docs/glosario.md`
- [X] T024 [P] Añadir a `apps/web/e2e/registros-tabla.spec.ts` los casos de 768 px y 375 px: las acciones de fila siguen visibles al desplazar la tabla en horizontal
- [X] T025 Ejecutar `pnpm lint && pnpm typecheck && pnpm test` y `pnpm test:e2e`, todo en verde
- [X] T026 Medir SC-002 con 5.000 filas y 36 columnas simuladas en Playwright, sin nada más en marcha: menos de 1 s al filtrar y al ordenar. Anotar los tiempos en `specs/020-registries-table-navigation/quickstart.md`
- [X] T027 Hacer el recorrido de `specs/020-registries-table-navigation/quickstart.md`, incluido pegar en Excel y en Google Sheets y el lector de pantalla, y anotar lo que no se haya podido comprobar. La prueba con el personal (SC-001, SC-006) la organiza la farmacia

---

## Dependencias y orden

- **Fase 1 → Fase 2 → historias → Fase 6**.
- **US1** y **US2** solo dependen de la base.
- **US3** necesita `DialogoCopia` (T011) para «Copiar ficha», la columna de acciones (T012) y los filtros (T007) para «Filtrar la tabla por este medicamento». Su parte de API (T013, T014, T016 a T019) solo depende de T001.
- Dentro de cada historia: tests, funciones puras, API, interfaz.
- T004 y T008, y T005, T009, T015 y T024, comparten fichero: [P] vale frente a otros ficheros, no entre ellas.
- T026 va sola: otra tarea en marcha falsea los tiempos.

## Ejemplos en paralelo

```text
US1: T004 (funciones puras) y T005 (Playwright)
US2: T008 (funciones puras) y T009 (Playwright)
US3: T013 (agrupación), T014 (API) y T015 (Playwright)
La API de la US3 (T013, T014, T016 a T019) mientras se hacen US1 y US2 en la web
Acabado: T022, T023 y T024
```

## Estrategia

1. **MVP**: fases 1 a 3. La tabla ya se puede filtrar y ordenar.
2. **Segunda entrega**: historia 2, también solo en la web.
3. **Tercera entrega**: historia 3, con el endpoint nuevo.

Parar en cada punto de control y validar la historia antes de seguir. Commits con Conventional Commits, solo cuando se pidan.

**Fuera de alcance**: las recepciones descartadas en el registro de psicótropos (research R11) van en un trabajo aparte.
