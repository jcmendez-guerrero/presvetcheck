# Quickstart: validar las tablas grandes

## Requisitos

```bash
pnpm i && pnpm dev
pnpm db:migrate && pnpm db:seed
```

Usa solo datos inventados. Para el paso 9 hacen falta más de 200 filas; la prueba de Playwright las simula.

## Pruebas automáticas

```bash
pnpm --filter @mmx/reports test -- columnas-registro
pnpm --filter @mmx/web test -- registros-tabla
pnpm --filter @mmx/web test:e2e -- registros-tabla retiradas contraste-wcag
pnpm lint && pnpm typecheck && pnpm test
```

`apps/api/openapi.json` no debe cambiar.

## Recorrido

| # | Acción | Resultado esperado | Spec |
|---|---|---|---|
| 1 | Abrir cada registro y desplazar hasta la última columna y hacia abajo | Medicamento, acciones y cabecera siempre a la vista, sin textos superpuestos | US1-1/2/3 |
| 2 | Pasar el ratón por una fila y recorrerla con Tab | Fila resaltada entera, con línea de color arriba y abajo; el nombre largo se despliega con el foco. Con Tab y Mayús+Tab por filtros y botones, el control enfocado nunca queda tapado | US1-4, FR-016 |
| 3 | Mirar unidades, precios, código nacional y lote | Los dos primeros a la derecha; los otros a la izquierda | US1-5 |
| 4 | Filtrar por lote y por veterinario y desplazar la tabla | Los dos filtros se ven encima; se quitan por separado y el foco va al buscador | US2 |
| 5 | «Columnas» → «Solo lo esencial» → «Mostrar todas» | Columnas según [research](./research.md) R4; aviso de ocultas; vuelven en su orden | US3-1/2/3/4 |
| 6 | Con columnas ocultas, copiar con cabecera y descargar el XLSX | Todas las columnas en orden oficial; el diálogo lo avisa | US3-5, US1-6 |
| 7 | Filtrar y ordenar por una columna y ocultarla | Mismas filas; filtro y orden se siguen leyendo encima | US3-6 |
| 8 | Ocultar columnas, cambiar el periodo y recargar; ver otro registro; salir y volver | Se mantienen; el otro tiene las suyas; al volver se ven todas | US3-7, FR-012 |
| 9 | «Última», «Primera», ir a la 2, a la 0 y a la 999 | Las tres primeras abren; las otras avisan y no cambian de página | US5 |
| 10 | Retiradas: ordenar por fecha y por líneas; filtrar sin resultados; quitar filtros | Orden correcto; el botón sigue disponible; vuelven todas | US4-1/2 |
| 11 | Recepciones: pasar por las filas con ratón y teclado, y abrir una | Mismo resaltado; se abre | US4-3 |
| 12 | Repetir 1 y 5 a 768 px, a 375 px, en oscuro, en contraste alto y al 200 % | La parte fija no pasa de la mitad del ancho; todo se lee | FR-005 |
| 13 | Repetir 4, 5, 9 y 10 con VoiceOver o NVDA | Se anuncian filas, columnas ocultas, orden y página; en Retiradas, recuento y orden | FR-016 |

La prueba con el personal (SC-007) la hace la farmacia.

## Resultado (22/12/2026)

- **SC-006**, 5000 filas en Chromium: ordenar 49 ms, filtrar 31 ms, ocultar una columna 18 ms.
- **Pasos 1 a 11**: comprobados con Playwright y datos inventados, salvo la descarga del XLSX con columnas ocultas del
  paso 6. La descarga no usa la elección de columnas y la API no ha cambiado.
- **Paso 12**: revisado con capturas de la tabla «Todas las salidas» en claro, oscuro, contraste alto, colores forzados,
  1024 px al 200 % y 375 px. La columna fija ocupa el 45 % del marco como mucho. Con colores forzados la fila activa se
  marca con un contorno (T025).
- **Pantalla táctil** (T027): nombre entero y botones comprobados con un dispositivo táctil simulado a 768 px, no con una
  tableta real.
- **Paso 13, pendiente**: no se ha escuchado con VoiceOver ni NVDA. Las pruebas solo comprueban nombres, funciones y
  regiones de estado.
- **SC-007, pendiente**: la prueba con el personal la hace la farmacia.
