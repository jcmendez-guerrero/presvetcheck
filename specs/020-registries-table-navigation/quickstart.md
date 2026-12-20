# Quickstart: validar la tabla de registros navegable

## Requisitos

```bash
pnpm i && pnpm dev
pnpm db:migrate && pnpm db:seed
```

Hace falta un medicamento de prueba con dos lotes, entradas, salidas (una anulada) y una baja en el periodo. Usa solo
datos inventados.

## Pruebas automáticas

```bash
pnpm --filter @mmx/reports test -- ficha
pnpm --filter @mmx/api test -- registros-ficha
pnpm --filter @mmx/web test -- registros-tabla
pnpm --filter @mmx/web test:e2e -- registros-tabla
pnpm --filter @mmx/api openapi   # el diff solo añade la ruta de la ficha
pnpm lint && pnpm typecheck && pnpm test
```

## Recorrido en `/registros`

| # | Acción | Resultado esperado | Spec |
|---|---|---|---|
| 1 | Abrir cada uno de los seis registros | Todos con filtros, orden y copia | FR-001/002/004 |
| 2 | Buscar parte de un lote; repetir con mayúsculas y tildes en un nombre | Solo sus filas y «N de M filas» | US1-1/2 |
| 3 | Combinar dos filtros de columna | Solo las filas que cumplen los dos | US1-3 |
| 4 | Ordenar por caducidad dos veces | Por fecha, en ambos sentidos; vacías al final | US1-4 |
| 5 | Filtro sin resultados → «Quitar filtros» | Mensaje claro; vuelven todas | US1-5/6 |
| 6 | Filtrar y abrir otro registro | Se abre sin filtros | US1-7 |
| 7 | Filtrar y descargar el XLSX | Fichero completo | FR-008 |
| 8 | Copiar para hoja de cálculo, con y sin cabecera, y pegar en Excel y en Google Sheets | Un valor por celda, también con saltos de línea y tabuladores | US2-1/5/6 |
| 9 | Copiar como texto una fila con celdas vacías | «Columna: valor» y «—» | US2-2 |
| 10 | Bloquear el permiso del portapapeles y copiar | Se copia, o se ve el texto seleccionado con instrucciones | US2-4 |
| 11 | Copiar una celda que empieza por `=` | La hoja no la ejecuta | research R5 |
| 12 | Abrir «Ver medicamento» | Datos, lotes y totales; la salida anulada no suma | US3-1/2/3 |
| 13 | Comparar los totales con los registros de entradas, salidas y bajas | Coinciden | SC-005 |
| 14 | Cambiar las fechas del formulario sin recargar y abrir la ficha | Usa el periodo de la tabla | research R10 |
| 15 | Cerrar la ficha; abrirla y pulsar «Filtrar la tabla…» | Todo como estaba; después, solo ese medicamento | US3-4/5 |
| 16 | Marcar «Incluir datos del propietario» y abrir la ficha | La ficha no los enseña | FR-020 |
| 17 | Repetir 2, 8 y 12 solo con teclado y con lector de pantalla | Todo se puede usar y se anuncia | FR-023 |
| 18 | Tableta (768 px) y 375 px | Acciones de fila siempre visibles | Edge case |

## Rendimiento (SC-002)

Con 5.000 filas simuladas en Playwright, mide desde que se escribe o se pulsa la cabecera hasta que cambia la tabla:
menos de 1 s. Hazlo sin otras tareas en marcha y anota el tiempo.

## Con el personal (SC-001, SC-006)

Cinco personas buscan un lote y responden «¿cuántas unidades del lote X se han dispensado este mes?». Anota tiempo y
aciertos. No se puede automatizar.

## Resultados del 19/12/2026

- **SC-002**: con 5.000 filas y 36 columnas, tres mediciones en Chromium: ordenar 44, 48 y 45 ms; filtrar 21, 21 y
  16 ms. Sin otras pruebas en marcha, aunque el equipo tenía carga de otros programas.
- **Recorrido**: cubierto con pruebas automáticas (Playwright, API y funciones puras), salvo lo pendiente. La ficha se ha
  abierto además con la API real tras una dispensación de prueba (`apps/web/e2e/humo.spec.ts`).
- **Pendiente, necesita a una persona**: pegar en Excel y en Google Sheets (pasos 8 y 11; solo se ha comprobado el texto
  copiado), lector de pantalla (paso 17) y la prueba con el personal (SC-001 y SC-006).
