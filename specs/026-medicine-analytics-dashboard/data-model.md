# Data Model: Panel de análisis

Las cifras se calculan al consultar y no se guardan. Las únicas tablas nuevas son las de oposición (migración 0031, al final).

## Filas de origen (internas, nunca salen de la API)

### SalidaAnalisis

Una por salida vigente o importada vigente. **Sin datos del titular ni del profesional.**

| Campo         | Origen                                                                     | Regla                                                                             |
| ------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `id`          | fila de origen                                                             | Une con `EntregaTitular`                                                          |
| `fecha`       | `fechaRegistro` / `salida_importada.fecha`                                 | Día en Madrid                                                                     |
| `recetaId`    | `receta_id`; importada: número + profesional, o la fila si falta el número | `null` si no hay receta                                                           |
| `tipo`        | `con_receta`, `canal` / `plantilla`                                        | `receta`, `presencial`, `online`                                                  |
| `dispensado`  | `cn`, nombre                                                               | Seis primeras cifras (`cn6`, como en los registros); sin código: clave por nombre |
| `prescrito`   | `cn_prescrito`, `nombre_prescrito`                                         | Si falta, el dispensado                                                           |
| `antibiotico` | catálogo, por el prescrito                                                 | `true`, `false` o `null`                                                          |
| `envases`     | `unidades`                                                                 | `0` si es fracción; `null` si es importada y su cantidad no es un número sin más  |
| `fraccion`    | `unidades_forma` no vacío                                                  |                                                                                   |
| `sustitucion` | `es_sustitucion`                                                           | `null` en importadas                                                              |
| `especie`     | `especie_txt`                                                              | Solo se usa con receta                                                            |

### EntregaTitular (solo localidades y su filtro)

`id`, `fecha`, `recetaId`, `dni`, `nombre`, `telefono`, `direccion` y `prescriptor` (número de colegiado, centro y su
dirección, solo para contar distintos y deducir la localidad): descifrados en memoria, usados por `localidades.ts` y descartados.
Nunca se registran, se guardan en caché ni forman parte de un error.

## Respuestas (`packages/shared/src/schemas/analisis.ts`)

### Fila de clasificación

| Campo        | Regla                                                                  |
| ------------ | ---------------------------------------------------------------------- |
| `clave`      | Código nacional o huella de 16 caracteres; `null` en «Sin identificar» |
| `nombre`     | Texto visible                                                          |
| `valor`      | Entero ≥ 0                                                             |
| `porcentaje` | 0–100 con un decimal, sobre el total del bloque                        |

Orden: valor descendente y nombre. «Sin identificar» va aparte. Los medicamentos añaden `cn` y `acumulado`.
«Agrupados por privacidad» (`agrupadas`) también va aparte y solo existe con filtro de localidad.

### Actividad

- `meses`: los usados con filtro de localidad; si no, `null`.
- `cifras`: `recetas` y `envasesDispensados`, cada una con `actual` y `anterior`; `fracciones`; `sinEnvases`, con
  `actual` y `anterior` (salidas con `envases` `null`).
- `evolucion`: `{ tramo, recetas, envases }[]` y `granularidad`.
- `masRecetados`, `masDispensados`, `especies`: `{ filas, sinIdentificar, agrupadas, cobertura }`. `cobertura`:
  recetas distintas con ese dato sobre el total de recetas, tras los filtros; `null` en medicamentos o si no hay recetas.
- `sustituciones` y `antibioticos`: `{ si, total, sinClasificar }`.
- `opciones`: valores para los filtros, calculados con el periodo pero **sin** filtros. Si la clave de un filtro activo no está, la
  pantalla muestra «Filtro sin datos en este periodo».

`anterior` es `null` si no hay ninguna salida en el periodo anterior (sin filtros): se muestra «Sin datos anteriores». Si las
hay pero el filtro no deja ninguna, es `0`; con `0` no se muestra porcentaje de variación.

#### Con filtro de localidad

Parte de las recetas de esa localidad en meses completos. «Mínimo» es 5 titulares, 5 veterinarios y 5 centros distintos en cada mes con datos.
El centro y su dirección son los de la receta, como en el registro de salidas; la ficha del veterinario solo se usa si la receta no guarda su confirmación (specs/027). Para el mínimo, cada veterinario cuenta un centro al mes.

| Dato                            | Regla                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| Todo                            | Si el conjunto no llega al mínimo, 400 sin cifras                                          |
| `anterior`                      | `null`: no se compara                                                                      |
| `fracciones`, `sinEnvases`      | `null`                                                                                     |
| `cobertura`                     | `null`                                                                                     |
| `evolucion`                     | Por meses; vacía si algún mes con datos no llega al mínimo                                 |
| Filas                           | Solo las que llegan; el resto en `agrupadas`, con las visibles más pequeñas si hacen falta |
| `acumulado`                     | Solo suma filas visibles                                                                   |
| `sustituciones`, `antibioticos` | `null` si alguna de sus partes con recetas no llega al mínimo                              |
| `opciones`                      | Las de todas las salidas de esos meses, no las de la localidad                             |

### Movimientos

- `cifras`: `envasesRecibidos` y `envasesRetirados`, con `actual` y `anterior`.
- `evolucion`: `{ tramo, recibidos, retirados }[]`.
- `porMedicamento`: `{ clave, cn, nombre, recibidos, dispensados, retirados }[]`; `cn` `null` se muestra «Sin código nacional».
- `sinEnvases`: salidas del periodo que no suman en `dispensados` por no tener cantidad numérica.
- `proveedores`, `motivos`: clasificaciones por envases.

Solo admite el filtro de medicamento, que afecta también a `dispensados`.

### Localidades

- `meses`: `{ desde, hasta }` usados, o `null` si no hay ningún mes completo.
- `clientes` (entregas) y `centros` (recetas), con el mismo mínimo:

| Campo       | Regla                                                          |
| ----------- | -------------------------------------------------------------- |
| `filas`     | `{ nombre, valor, porcentaje }`; solo municipios con el mínimo |
| `otras`     | `{ valor, porcentaje }`; `null` si no hay o si están ocultas   |
| `ocultas`   | `true` si hay localidades y no llegan juntas al mínimo         |
| `cobertura` | Porcentaje con localidad reconocida; `null` si `ocultas`       |

- En `clientes`, `centros` y `opciones` se decide mes a mes: lo oculto en un mes lo está en todo el periodo. Si las localidades sin el mínimo tampoco lo reúnen juntas, se agrupan con ellas las visibles más
  pequeñas. Una localidad agrupada así tampoco sirve como filtro, aunque se escriba su clave.
- `opciones`: `clientes` y `centros`, `{ clave, nombre }[]` de las localidades que se pueden usar como filtro.

## Reglas de recuento

**Entrega** (localidades): una `SalidaAnalisis`, es decir, una línea del registro. Una visita con tres medicamentos son tres.

| Cifra                                                  | Regla                                                                                                |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Recetas                                                | `recetaId` distintos, tras aplicar los filtros                                                       |
| Recetas en la evolución                                | En el tramo de su primera entrega dentro del periodo                                                 |
| Recetas por medicamento, especie, localidad del centro | Distintas en cada grupo                                                                              |
| Porcentaje de medicamentos recetados                   | Sobre la suma de recetas de la lista (una receta con dos medicamentos suma dos)                      |
| Envases                                                | Suma de `envases`; las fracciones y las salidas con `null` se cuentan aparte, cada una con su número |
| Filtro de medicamento                                  | Coincide con el prescrito o el dispensado                                                            |

## Validación

`desde ≤ hasta`; como máximo 2 años; `hasta` no posterior a hoy; claves de filtro de 6–7 cifras (medicamento) o 16
hexadecimales. Una clave válida sin datos devuelve cifras a cero, no un
error, salvo la de localidad, que da el mismo 400 que una por debajo del mínimo. El filtro de localidad no admite otro filtro.

## Tablas nuevas (FR-033)

| Tabla                    | Campos                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `oposicion_estadisticas` | `huella` (clave; HMAC del DNI o de nombre y teléfono), `persona_id`, `created_at`                       |
| `oposicion_dato`         | `dato_id` (clave; id de `propietario`, `receta` o `salida_importada`), `persona_id`. Lo filtra el panel |
