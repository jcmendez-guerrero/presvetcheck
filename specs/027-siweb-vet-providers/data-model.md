# Data Model: Veterinarios y clínicas como proveedores en Siweb360

**Migración**: siguiente número libre (`0028` en `c6066c6`; comprobar al fusionar, hay otras ramas abiertas). Solo añade
tablas y columnas. Decisiones en [research.md](./research.md).

## `veterinario` (ampliada)

| Columna                | Tipo      | Uso                                                                                      |
| ---------------------- | --------- | ---------------------------------------------------------------------------------------- |
| `clave`                | text null | Número y colegio normalizados. Única si no es nula. Se rellena al llegar una receta (R7) |
| `ultima_receta`        | date null | Fecha de la receta más reciente tratada (FR-015)                                         |
| _columnas de contacto_ |           | Ver abajo                                                                                |

`clinica` y `direccion` dejan de escribirse: solo sirven como dato inicial de fichas anteriores (R9). `nombre`,
`telefono` y `email` solo cambian al rellenar un hueco o resolver una diferencia.

## `clinica` (nueva)

`id`, `nombre` (obligatorio), `nombre_clave` (normalizado, índice no único; ver el bloqueo de R7), `cif`, `direccion`, `ciudad`, `provincia`,
`codigo_postal`, `telefono`, `email`, columnas de contacto y fechas. Único `cif` si no es nulo.

El teléfono de la receta es del veterinario: sirve como prueba al buscar la clínica, pero no se guarda como suyo.

## Columnas de contacto (en `veterinario` y `clinica`)

| Columna                  | Tipo                  | Uso                                                                                                                                                                         |
| ------------------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `siweb_contact_id`       | integer null          | Contacto relacionado. Único en cada tabla; una clínica y un veterinario pueden compartirlo                                                                                  |
| `siweb_creado_por_app`   | boolean, `false`      | Creado por la app (R4, R12)                                                                                                                                                 |
| `siweb_estado`           | text, `sin_registrar` | Ver transiciones                                                                                                                                                            |
| `siweb_motivo`           | text null             | Código: `FALTA_COLEGIADO`, `FALTA_COLEGIO`, `CLINICA_SIN_DATOS`, `SOLO_NOMBRE`, `VARIAS_COINCIDENCIAS`, `CLINICA_POR_CONFIRMAR`, `YA_ES_CLIENTE` (con estado `registrado`)… |
| `siweb_copia`            | jsonb null            | Última lectura de los campos comparables, sin facturación. Campo ausente = no legible                                                                                       |
| `siweb_leido_at`         | timestamptz null      | Fecha de esa lectura                                                                                                                                                        |
| `siweb_notas_at`         | timestamptz null      | Última escritura de notas                                                                                                                                                   |
| `siweb_notas_pendientes` | boolean, `false`      | Hay que actualizar las notas y no se pueden leer (R4)                                                                                                                       |
| `siweb_revision`         | integer, `0`          | Sube con cada cambio por enviar; forma parte de la clave de idempotencia                                                                                                    |

### Transiciones de `siweb_estado`

```text
sin_registrar ──datos mínimos──▶ pendiente ──relacionado o creado y completado──▶ registrado
      │                             │  └─solo nombre o varias─▶ dudoso ──persona──▶ pendiente
      └──faltan datos──▶ incompleto │
             └──llega el dato──▶ pendiente
                                    └─respuesta dudosa─▶ por_comprobar ──persona──▶ pendiente | registrado
                                    └─4xx─▶ fallido ──persona──▶ pendiente
registrado ──404 o inactivo en la conciliación──▶ no_disponible ──persona──▶ pendiente (otro contacto) | registrado
```

`registrado` admite nuevos envíos sin cambiar de estado. Al relacionar por primera vez un contacto preexistente de tipo
cliente se anota `YA_ES_CLIENTE`; se borra cuando administración lo da por visto y no se vuelve a anotar. Con el interruptor apagado todo queda en `sin_registrar` o
`incompleto` y se retoma con la siguiente receta.

## `veterinario_clinica` (nueva)

`id`, `veterinario_id` (FK, borrado en cascada), `clinica_id` (FK), `desde` (date), `hasta` (date null = vigente),
`origen` (`receta` \| `manual` \| `ficha_anterior` \| `siweb`), `receta_id` (FK null, `on delete set null`), `creada_por`
y fechas. Única por veterinario y clínica mientras `hasta` sea nula. Volver a una clínica anterior crea una fila nueva.

## `contacto_diferencia` (nueva)

| Columna                         | Uso                                                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `entidad`, `entidad_id`         | `veterinario` \| `clinica` y su identificador                                                        |
| `campo`                         | `nombre`, `telefono`, `email`, `cif`, `direccion`, `ciudad`, `provincia`, `codigo_postal`, `clinica` |
| `valor_conocido`, `valor_nuevo` | Texto mostrado                                                                                       |
| `valor_clave`                   | Valor nuevo normalizado, para no repetir                                                             |
| `clinica_id`                    | Clínica propuesta, si `campo = clinica`                                                              |
| `origen`                        | `receta` \| `siweb`                                                                                  |
| `receta_id`                     | FK null, `on delete set null`                                                                        |
| `estado`                        | `abierta` → `resuelta` \| `descartada`                                                               |
| `decision`                      | `usar_nuevo`, `mantener`, `ha_cambiado`, `trabaja_en_las_dos`, `es_un_error`                         |
| `resuelta_por`, `resuelta_at`   | Autor y fecha                                                                                        |

- Única por entidad, campo y `valor_clave` mientras esté `abierta`.
- No se abre si existe una `descartada` con la misma clave. `mantener` y `es_un_error` descartan.
- `mantener` ante un valor de Siweb360 además envía el valor de la app (escribe solo ese campo).

## `contacto_conciliacion` (nueva)

`id`, `origen` (`semanal` \| `manual`), `iniciada_por`, `inicio`, `fin`, `estado` (`en_curso` \| `completa` \|
`incompleta`), `resumen` jsonb (revisados, completados, diferencias, no disponibles, no comparados). Una sola `en_curso`.

## `outbox` (sin cambio de esquema)

- `operation`: `siweb_sincronizar_contacto`. `entidad`: `veterinario` \| `clinica`.
- `idempotency_key`: `MMX-CTO-{VET|CLI}-{id}-{siweb_revision}`.
- `payload`: `{ entidad, id, sobrescribir: campo[], escribir_notas: boolean, crear: boolean }`. **Sin valores** (R13). `crear`
  es la decisión de una persona de dar de alta un contacto nuevo aunque haya parecidos.
- `response`: `{ contact_id, creado, campos: campo[] }`.

## `receta.confirmacion.veterinario` (JSON existente)

Se añade `deFicha: ('colegio'|'telefono'|'email'|'clinica'|'direccion')[]`, por defecto `[]`. Las recetas anteriores son
válidas sin él. El registro de salidas deja vacíos esos campos.

## Comparación (funciones puras, `packages/domain/src/contactos.ts`)

| Campo                                         | Se considera igual si                                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Nombre, clínica, dirección, ciudad, provincia | Coincide sin tildes, mayúsculas, puntuación ni espacios repetidos; en personas, además sin tratamiento ni orden |
| Colegio                                       | Igual tras quitar «(Ilustre) Colegio (Oficial) de Veterinarios de»                                              |
| Número de colegiado                           | Igual sin espacios                                                                                              |
| Teléfono                                      | Mismas cifras sin prefijo `+34` o `0034`                                                                        |
| Correo                                        | Igual en minúsculas; la dirección técnica cuenta como vacía                                                     |
| CIF                                           | `normalizarCif` (existente)                                                                                     |

La misma fecha que `ultima_receta` cuenta como reciente. Mismo nombre de clínica y otra dirección: ver R7.

Resultado por campo: `igual`, `completar_app`, `completar_siweb`, `distinto` o `no_comparable`.

## Retención

En `retention-sweep`, después de borrar las recetas y con más de 5 años: relaciones cerradas; veterinarios sin recetas, con
sus relaciones, diferencias y filas del outbox; clínicas sin relaciones, igual. Diferencias resueltas y conciliaciones.
