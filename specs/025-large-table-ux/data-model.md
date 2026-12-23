# Data Model: Tablas grandes más fáciles de leer

Sin cambios en la base de datos ni en la API. Todo es estado de pantalla.

## Existente, sin cambios

`Tabla { nombre, columnas, filas }`, `Filtros { general, porColumna }` y `Orden { columna, sentido }`. Los índices de
columna son siempre los oficiales.

## Nuevo

| Dato | Forma | Dónde vive | Regla |
|---|---|---|---|
| Columnas ocultas | `Record<string, string[]>`: nombre del registro → nombres de columna | `Registros` | Vacío al entrar; se pierde al salir. Sobrevive a otra carga del mismo registro (FR-012) |
| Columnas en pantalla | `number[]` | calculado | Medicamento primero; el resto en orden oficial y sin las ocultas |
| Filtro activo | `{ columna: number \| null, nombre, texto }` | calculado | `null` es la búsqueda general, con nombre «Búsqueda». Solo si queda texto al normalizar |
| Página escrita | `string` | `TablaRegistro` | Entero entre 1 y el número de páginas |
| Orden de Retiradas | `Orden \| null` | `Retiradas` | `null`: el de la API, de más reciente a más antigua |

## Funciones puras

| Función | Fichero | Devuelve |
|---|---|---|
| `columnaMedicamento(columnas)` | `packages/shared/src/columnas-registro.ts` | Índice de NOMBRE DEL FÁRMACO o MEDICAMENTO |
| `enPantalla(columnas, ocultas)` | `apps/web/src/lib/registros-tabla.ts` | Índices que se pintan, en orden de pantalla |
| `noEsenciales(columnas)` | `packages/shared/src/columnas-registro.ts` | Nombres que oculta «Solo lo esencial» |
| `esNumerica(columna)` | `packages/shared/src/columnas-registro.ts` | Si se alinea a la derecha |
| `filtrosActivos(columnas, filtros)` | `apps/web/src/lib/registros-tabla.ts` | Lista de filtros activos, la búsqueda primero |

## Reglas

- La columna del medicamento nunca queda oculta, aunque su nombre esté en la lista.
- El número de columnas ocultas cuenta solo las que tiene el registro que se ve.
- Ocultar no toca `Filtros` ni `Orden`: mismas filas, mismo orden (FR-011).
- La copia recibe siempre `tabla.columnas` y la fila completa (FR-013).
