---

description: "Lista de tareas de 025-large-table-ux"
---

# Tareas: Tablas grandes más fáciles de leer

**Entrada**: documentos de diseño en `specs/025-large-table-ux/`

**Requisitos previos**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/ui-tablas.md](contracts/ui-tablas.md), [quickstart.md](quickstart.md)

**Tests**: obligatorios por la constitución (principio II). Se escriben antes del código que prueban y deben fallar. La
web no tiene jsdom: las funciones puras van con Vitest y la interacción con Playwright, con la API simulada mediante
`page.route`. Solo datos inventados.

## Formato: `[ID] [P?] [Historia] Descripción`

- **[P]**: se puede hacer en paralelo (ficheros distintos, sin depender de una tarea sin terminar)
- **[Historia]**: US1 a US5 de spec.md

---

## Fase 1: Preparación

- [X] T001 Ejecutar `pnpm i` en el worktree `025-large-table-ux` y confirmar que `pnpm lint && pnpm typecheck && pnpm test` y `pnpm --filter @mmx/web test:e2e -- registros-tabla retiradas` están en verde antes de empezar. Anotar los ms de la prueba de rendimiento como referencia

---

## Fase 2: Base (bloquea a todas las historias)

**Objetivo**: qué columnas son el medicamento, las esenciales y las numéricas, y el estilo de fila y la cabecera que ordena, compartidos por las tres tablas.

- [X] T002 [P] Crear primero `packages/reports/test/columnas-registro.test.ts` (debe fallar) y después `packages/shared/src/columnas-registro.ts`, exportado desde `packages/shared/src/index.ts`, con `columnaMedicamento`, `esNumerica` y `noEsenciales` y los conjuntos de nombres de research R4. La prueba genera cada tabla con listas vacías (salidas A, B y C con internas al final, con y sin propietario en A; entradas, psicótropos, bajas, todas las salidas, y entradas y salidas) y comprueba con `it.each`: que hay columna de medicamento; las numéricas exactas; código nacional, lote y nº de receta no numéricos; las esenciales exactas y 12 como máximo (SC-004)
- [X] T003 [P] Añadir a `apps/web/src/componentes/ui.tsx` la constante `FILA_TABLA` (`group`, borde superior, `bg-superficie`, `even:bg-fondo`, y `bg-pedir-bg` con `hover` y `focus-within`; siempre colores opacos; y, al resaltar, línea de 2 px en `--color-marca` arriba y abajo como sombra interior de cada celda, research R3) y el componente `CabeceraOrden`: `<th scope="col">` con `aria-sort`, botón con el nombre y ↑, ↓ o ↕, y propiedades para la clase, la alineación a la derecha y contenido adicional tras el botón. Tomar el marcado del que ya hay en `apps/web/src/componentes/tabla-registro.tsx`

**Punto de control**: ninguna pantalla cambia todavía.

---

## Fase 3: Historia 1 - Saber siempre de qué medicamento es cada valor (Prioridad: P1) 🎯 MVP

**Objetivo**: medicamento y acciones fijos a la izquierda, filas fáciles de seguir y números a la derecha.

**Prueba independiente**: abrir «Todas las salidas» con más de 100 filas, desplazarse hasta la última columna y hacia abajo, y ver siempre el medicamento y la cabecera.

### Tests de la historia 1 (escribirlos primero; deben fallar)

- [X] T004 [P] [US1] Añadir a `apps/web/src/lib/registros-tabla.test.ts` casos `it.each` para `enPantalla(columnas, [])`: medicamento en primera, tercera y cuarta posición, que pasa al principio con el resto en orden oficial; y la lista de entrada no se modifica
- [X] T005 [P] [US1] En `apps/web/e2e/registros-tabla.spec.ts`, adaptar `celda()` a la celda fija `<th scope="row">` sin rebajar ninguna comprobación (research R9) y añadir un `describe` para la historia 1: con el medicamento en tercera columna aparece primero; tras desplazar en ambos sentidos, la celda fija y la cabecera siguen dentro del marco y la cabecera queda por encima; fondo opaco e igual al de su fila, en claro y en oscuro; la fila cambia de fondo y muestra la línea de marca en todas sus celdas, incluida la fija, con el ratón y con el foco en un botón, con contraste ≥ 3:1 en ambos temas (`contrastRatio` de `apps/web/e2e/helpers.ts`); con la tabla desplazada, recorrer con Tab y Mayús+Tab los filtros y los botones de fila y comprobar que el rectángulo del control enfocado no se cruza con el de la columna fija ni con el de la cabecera, salvo que esté dentro de ellas (FR-016); filas contiguas con fondo distinto; unidades a la derecha y código nacional a la izquierda; nombre largo en dos líneas que se despliega con el foco; fila sin nombre con «—»; la copia con cabecera conserva el orden oficial. Ampliar la prueba de 768 y 375 px: la celda fija no supera la mitad del marco y sus botones se pueden pulsar

### Implementación de la historia 1

- [X] T006 [US1] Añadir `enPantalla` a `apps/web/src/lib/registros-tabla.ts` según data-model.md, con `columnaMedicamento` de `@mmx/shared`. T004 en verde
- [X] T007 [US1] En `apps/web/src/componentes/tabla-registro.tsx`: marco con `@container`; margen de desplazamiento en los controles y `scrollIntoView` al llegar con el teclado para que la parte fija no tape el foco (research R1); pintar cabeceras, filtros y celdas a partir de `enPantalla` con índices oficiales, memorizado para no romper `memo` en `Filas`; unir medicamento y acciones en un `<th scope="row" aria-label={nombre}>` fijo (`left-0`, `z-10`, `bg-inherit`, ancho `min(20rem, 45cqw)`, `flex-wrap`, `line-clamp-2` que se quita con `group-has-focus-visible`, y `title`); esquina de la cabecera fija; `FILA_TABLA`, `CabeceraOrden` y números a la derecha. Admitir tres botones por fila (spec 023). T005 en verde

**Punto de control**: la historia 1 se puede entregar sola.

---

## Fase 4: Historia 2 - Ver y quitar los filtros que están actuando (Prioridad: P1)

**Objetivo**: los filtros activos se leen y se quitan encima de la tabla.

**Prueba independiente**: filtrar por dos columnas alejadas, desplazar la tabla hasta que no se vean y quitar cada filtro por separado.

### Tests de la historia 2 (escribirlos primero; deben fallar)

- [X] T008 [P] [US2] Añadir a `apps/web/src/lib/registros-tabla.test.ts` casos `it.each` para `filtrosActivos`: ninguno; solo búsqueda («Búsqueda», columna `null`); varias columnas con la búsqueda primero; texto de solo espacios que no cuenta; texto tal como se escribió
- [X] T009 [P] [US2] Añadir a `apps/web/e2e/registros-tabla.spec.ts` un `describe` para la historia 2: los escenarios US2-1 a US2-5; quitar uno con el teclado deja el foco en «Buscar en toda la tabla» y actualiza el recuento; «Quitar filtros» los quita todos y conserva el orden; la cabecera filtrada incluye «con filtro»; «Orden: CADUCIDAD, ascendente» junto al recuento; un texto de 200 caracteres no ensancha la página; y el filtro puesto desde la ficha del medicamento también aparece

### Implementación de la historia 2

- [X] T010 [US2] Añadir `filtrosActivos(columnas, filtros)` a `apps/web/src/lib/registros-tabla.ts`, con `normalizeText` para descartar los vacíos. T008 en verde
- [X] T011 [US2] En `apps/web/src/componentes/tabla-registro.tsx`: lista «Filtros activos» según `contracts/ui-tablas.md`, usada también para decidir si se ve «Quitar filtros»; foco al buscador al quitar uno; embudo y texto oculto en la cabecera filtrada; orden en el texto con `role="status"`, manteniendo `data-testid="recuento"` solo sobre «N de M filas». T009 en verde

**Punto de control**: las historias 1 y 2 cubren los dos riesgos de lectura (P1).

---

## Fase 5: Historia 3 - Dejar a la vista solo las columnas que hacen falta (Prioridad: P2)

**Objetivo**: ocultar columnas sin perder datos ni filtros, con aviso permanente.

**Prueba independiente**: en «Todas las salidas», elegir «Solo lo esencial», comprobar columnas y aviso, copiar una fila completa y pulsar «Mostrar todas».

### Tests de la historia 3 (escribirlos primero; deben fallar)

- [X] T012 [P] [US3] Añadir a `apps/web/src/lib/registros-tabla.test.ts` casos `it.each` para `enPantalla` con ocultas: el medicamento no se oculta aunque esté en la lista; nombres ocultos que ese registro no tiene se ignoran; todas ocultas deja solo el medicamento. Las esenciales de cada registro ya las prueba T002
- [X] T013 [P] [US3] Añadir a `apps/web/e2e/registros-tabla.spec.ts` un `describe` para la historia 3: los escenarios US3-1 a US3-8; «1 columna oculta» y «N columnas ocultas»; mismas filas al ocultar una columna con filtro y orden; aviso de que la búsqueda incluye las ocultas; copia con todas las columnas y su aviso; la descarga XLSX pide la misma dirección; se mantienen al recargar el mismo registro, otro registro tiene las suyas y al salir y volver se ven todas; todo con teclado. Ampliar la prueba de rendimiento con ocultar una columna en menos de 1 s (SC-006)

### Implementación de la historia 3

- [X] T014 [US3] Completar `enPantalla` con las columnas ocultas en `apps/web/src/lib/registros-tabla.ts`. T012 en verde
- [X] T015 [US3] En `apps/web/src/paginas/registros.tsx`, guardar `Record<string, string[]>` de columnas ocultas por `tabla.nombre` y pasar a `TablaRegistro` `ocultas` (con una lista vacía estable si no hay) y `onOcultas`. No guardarlo en el navegador ni en la dirección (FR-012)
- [X] T016 [US3] En `apps/web/src/componentes/tabla-registro.tsx`, añadir el `<details>` «Columnas» (casillas en un `fieldset`, medicamento marcado y desactivado, «Solo lo esencial» con `noEsenciales` de `@mmx/shared`, «Mostrar todas», altura máxima con desplazamiento), el número de ocultas en el texto con `role="status"`, el aviso de la búsqueda y el del diálogo de copia, según `contracts/ui-tablas.md`. La copia sigue recibiendo `tabla.columnas` y la fila completa. T013 en verde

**Punto de control**: con cualquier columna oculta, la copia y la exportación son idénticas a las de antes (SC-005).

---

## Fase 6: Historia 4 - Las tres tablas funcionan igual (Prioridad: P3)

**Objetivo**: Recepciones y Retiradas con las mismas filas; Retiradas con orden, recuento y «Quitar filtros».

**Prueba independiente**: en Retiradas, filtrar, ordenar y quitar filtros; comprobar el resaltado en ambas.

### Tests de la historia 4 (escribirlos primero; deben fallar)

- [X] T017 [P] [US4] Añadir a `apps/web/e2e/retiradas.spec.ts`, con `**/api/retiradas**` y `**/api/recepciones?**` simuladas: ordenar por fecha entre años distintos, por líneas (2 antes que 10) y por estado, en ambos sentidos y con `aria-sort`; «0 retiradas», «1 retirada» y «N retiradas»; «Orden: Fecha, ascendente» en el mismo `role="status"`; con una respuesta retrasada al filtrar, la tabla y ese texto siguen en la página hasta que llega; «Quitar filtros» visible también sin resultados, que limpia los campos y conserva el orden; aviso con 500 filas y no con 499; enlace correcto en cada fila tras ordenar; y el resaltado con ratón y con foco en Retiradas y en Recepciones

### Implementación de la historia 4

- [X] T018 [P] [US4] En `apps/web/src/paginas/recepciones-tabla.tsx`, usar `FILA_TABLA` (quitando `divide-y` y el resaltado propio) y `CabeceraOrden`. La fila sigue abriendo la recepción. `apps/web/src/paginas/recepciones-tabla.test.tsx` en verde sin cambios de comportamiento
- [X] T019 [US4] En `apps/web/src/paginas/retiradas.tsx`, pasar las retiradas a `Tabla` con las celdas tal como se ven y ordenar con `ordenar()` de `apps/web/src/lib/registros-tabla.ts`; pintar con `CabeceraOrden` y `FILA_TABLA`; `placeholderData: keepPreviousData`; recuento y orden en un único `role="status"` siempre montado; «Quitar filtros» junto a los filtros; y el aviso de las 500 (research R8). T017 en verde

**Punto de control**: la API y `apps/api/openapi.json` no cambian.

---

## Fase 7: Historia 5 - Llegar rápido a cualquier página de un registro largo (Prioridad: P3)

**Objetivo**: ir a la primera, a la última o a una página concreta.

**Prueba independiente**: con 5.000 filas, ir a la última página, a la 25 y a la primera.

### Tests de la historia 5 (escribirlos primero; deben fallar)

- [X] T020 [P] [US5] Añadir a `apps/web/e2e/registros-tabla.spec.ts` un `describe` para la historia 5: «Última», «Primera» y la página 25 de 50 con Intro, desde su primera fila y con «Página 25 de 50» en un `role="status"`; 0, 51, 2,5 y vacío muestran «Escribe un número entre 1 y 50.» con `role="alert"` y no cambian de página; el error desaparece al ir a una página válida o al filtrar; botones desactivados en los extremos; sin controles con una sola página

### Implementación de la historia 5

- [X] T021 [US5] En `apps/web/src/componentes/tabla-registro.tsx`, añadir «Primera», «Última» y el formulario «Ir a la página» con campo de texto numérico y botón «Ir», según `contracts/ui-tablas.md`, reutilizando `irA`. T020 en verde

---

## Fase 8: Remates

- [X] T022 [P] Actualizar `packages/shared/src/ayuda/secciones.ts`: en `registros`, medicamento fijo, filtros activos, «Columnas» (la copia y los ficheros llevan todas) e ir a una página; en `retiradas`, ordenar y quitar filtros. Comprobar `packages/assistant/test/indice.test.ts`
- [X] T023 Ejecutar `pnpm lint && pnpm typecheck && pnpm test` y `pnpm --filter @mmx/web test:e2e`, todo en verde, y comprobar con `git diff --stat origin/main` que no cambian `apps/api`, `packages/reports/src` ni `pnpm-lock.yaml`
- [X] T024 Hacer el recorrido de `specs/025-large-table-ux/quickstart.md`, incluidos oscuro, contraste alto, 200 % y lector de pantalla. Anotar en ese fichero los tiempos de SC-006 y lo que no se haya podido comprobar (el lector de pantalla real queda anotado allí como pendiente). La prueba con el personal (SC-007) queda para la farmacia

---

## Dependencias y orden

- **Fase 1 → Fase 2 → Historia 1**. La historia 1 cambia el marcado de la fila: va antes que la 2, la 3 y la 5.
- **Historias 2, 3 y 5**: independientes en función, pero tocan `tabla-registro.tsx`; una detrás de otra. La 3 reutiliza el texto de orden de la 2 (US3-6); si se hace antes, ese texto pasa a la 3.
- **Historia 4**: solo necesita la fase 2; se puede hacer a la vez que cualquier otra.
- **Fase 8**: al terminar las historias que se vayan a entregar.
- **Spec 023**: cambia los mismos ficheros en su rama. Si se integra antes, traer `main` y poner «Ver DNI completo» en la celda fija.

### En paralelo

- Fase 2: T002 y T003.
- Historia 1: T004 y T005. Historia 2: T008 y T009. Historia 3: T012 y T013.
- Historia 4: T017 y T018, y toda la historia junto a la 1, la 2, la 3 o la 5.
- T022 en cualquier momento, una vez fijados los textos.

## Estrategia

1. **MVP**: fases 1 a 3. Corrige el riesgo principal: leer un valor en la fila equivocada.
2. **P1 completo**: añadir la historia 2.
3. **Después**: historia 3, y luego la 4 y la 5.

Un commit por historia (`feat(registros): …`, `feat(retiradas): …`) y un único PR.

## Fase 9: Convergence

- [X] T025 Hacer que la fila activa se distinga también con los colores forzados del sistema (contraste alto), que quitan el fondo y la sombra: contorno en las celdas en `FILA_TABLA` de `apps/web/src/componentes/ui.tsx`, con su caso en `apps/web/e2e/registros-tabla.spec.ts`, per FR-003 y caso límite «contraste alto» (partial)

## Fase 10: Convergence

Incluye los cinco hallazgos de la revisión del código (ponytail). Las pruebas van primero y deben fallar.

- [X] T026 En `apps/web/src/paginas/retiradas.tsx`, mientras `q.isPlaceholderData` sea verdadero, atenuar la tabla con `aria-busy` (como `ListaResultados` de `apps/web/src/componentes/estado-busqueda.tsx`, pero sin `inert`) y añadir «Actualizando…» al `role="status"` del recuento. Ampliar en `apps/web/e2e/retiradas.spec.ts` el caso de la respuesta retrasada: el aviso se ve hasta que llega y después desaparece, per FR-015 y FR-016 (partial)
- [X] T027 En `apps/web/src/componentes/tabla-registro.tsx`, enseñar entero el nombre del medicamento en pantallas táctiles (`any-pointer-coarse:line-clamp-none`), porque ahí no hay ratón ni foco de teclado para leerlo. Añadir a `apps/web/e2e/registros-tabla.spec.ts` un caso con contexto táctil: el nombre largo se lee entero, los botones se pueden pulsar y la columna fija no supera la mitad del marco. Añadir la excepción al caso límite «Nombre de medicamento muy largo» de `spec.md` y a «Nombre largo» de `research.md`, per US1 y caso límite «nombre muy largo» (partial)
- [X] T028 Definir el máximo de 500 retiradas una sola vez en `packages/shared` y usarlo en `apps/web/src/paginas/retiradas.tsx` (en lugar de `LIMITE_API`) y en el `.limit(500)` de `apps/api/src/servicios/retiradas.ts`. No cambia el comportamiento de la API ni `apps/api/openapi.json`, per research R8 (partial)
- [X] T029 Corregir el comentario de `onFocus` en `apps/web/src/componentes/tabla-registro.tsx`: los botones solo se desplazan con el teclado, pero los campos de texto también al pulsarlos con el ratón, per FR-016 y research R1 (partial)
- [X] T030 Quitar el tipo repetido: usar `Orden['sentido']` de `apps/web/src/lib/registros-tabla.ts` o `Sentido` de `apps/web/src/componentes/ui.tsx`, pero solo uno, per plan: compartir solo lo que usan varias tablas (unrequested)
- [X] T031 Ejecutar `pnpm lint && pnpm typecheck && pnpm test` y las pruebas `registros-tabla` y `retiradas` de `pnpm --filter @mmx/web test:e2e`, todo en verde, per Constitution II (partial)

## Fase 11: Convergence

Incluye los cuatro hallazgos de la segunda revisión del código (ponytail). Las pruebas van primero y deben fallar.

- [X] T032 En `apps/web/src/componentes/tabla-registro.tsx`, al desactivarse el botón de página que se acaba de pulsar («Primera» y «Última» siempre; «Anterior» y «Siguiente» en los extremos), llevar el foco al texto «Página N de M», con `tabIndex={-1}`; hoy se pierde. Comprobarlo con el teclado para los cuatro botones en `apps/web/e2e/registros-tabla.spec.ts` y anotarlo en `specs/025-large-table-ux/contracts/ui-tablas.md`, per FR-016 y FR-019 (partial)
- [X] T033 En `apps/web/src/paginas/retiradas.tsx`, poner «Actualizando…» en un `<span aria-hidden>` dentro del `role="status"`: se sigue viendo, pero el lector de pantalla no lo repite con cada tecla. Comprobar el `aria-hidden` en `apps/web/e2e/retiradas.spec.ts` y anotarlo en `contracts/ui-tablas.md`, per FR-016 (partial)
- [X] T034 Al quitar filtros, llevar el foco al recuento, con `tabIndex={-1}`, y no a un campo de texto, que en una tableta puede abrir el teclado en pantalla: `quitar` en `apps/web/src/componentes/tabla-registro.tsx` y «Quitar filtros» en `apps/web/src/paginas/retiradas.tsx`. Quitar las referencias `buscador` y `primero` y, si nadie más la usa, la propiedad `ref` de `Campo` en `apps/web/src/componentes/ui.tsx`. Cambiar el destino del foco en `contracts/ui-tablas.md`, `registros-tabla.spec.ts` y `retiradas.spec.ts`, per US2/AC4 y FR-016 (partial)
- [X] T035 En `apps/web/src/paginas/retiradas.tsx`, sin filtros y sin retiradas, decir «Todavía no hay retiradas.», como en Recepciones; «No hay retiradas con estos filtros.» queda solo para cuando hay alguno. Añadir el caso a `apps/web/e2e/retiradas.spec.ts`, per historia 4 (partial)
- [X] T036 Ejecutar `pnpm lint && pnpm typecheck && pnpm test` y las pruebas `registros-tabla`, `retiradas`, `foco-visible` y `contraste` de `pnpm --filter @mmx/web test:e2e`, todo en verde, per Constitution II (partial)
