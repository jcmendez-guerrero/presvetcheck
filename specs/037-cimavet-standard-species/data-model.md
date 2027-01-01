# Data Model: Especies de destino según el estándar de CIMAVet

## Migración 0035 (solo añade)

| Tabla | Cambio |
| --- | --- |
| `cimavet_maestra` | `vigente boolean not null default true` ([R5](./research.md#r5-especies-retiradas-por-cimavet)) |
| `dispensacion` | `especie_ids integer[]`, nula ([R6](./research.md#r6-salidas-nuevas)) |
| `especie_conciliacion` | Nueva, de solo inserción |

### `especie_conciliacion`

| Columna | Tipo | Regla |
| --- | --- | --- |
| `id` | uuid | Clave |
| `seq` | bigint, identidad | Orden; vale la de mayor `seq` de cada texto |
| `texto_norm` | text | Texto normalizado (`normalizeText`), no vacío, máximo 200 caracteres |
| `especie_id` | integer nulo | Especie que se ofrece; nulo = se retira la asignación |
| `creado_por` | text | Usuario |
| `created_at` | timestamptz | Fecha |

Índice por (`texto_norm`, `seq`). Trigger `mmx_append_only`, también para `TRUNCATE`, y `REVOKE UPDATE, DELETE, TRUNCATE`
a `mmx_app`. No contiene datos de propietarios y no entra en la purga de 5 años.

## Reglas: `config/rules/especies.v1.yaml`

| Campo | Contenido |
| --- | --- |
| `version` | `especies.v1` |
| `sinonimos` | texto normalizado → código |
| `excluidas` | códigos que no se ofrecen ni se reconocen |
| `genericas` | códigos que se ofrecen, pero no se asignan solos |
| `produccion` | código → `true` o `false` |
| `habituales` | códigos, en orden |

Validación: un código excluido no puede estar en otra lista. Entra en `RulesBundle`, así que su versión queda en cada
decisión.

## Catálogo (dominio, en memoria)

`crearCatalogoEspecies({ filas, reglas, especiePadre, conciliaciones })`, con `filas` = `{ id, nombre, vigente, usos }`.

| Operación | Resultado |
| --- | --- |
| `ofrecidas` | Vigentes, canónicas y no excluidas: `{ id, nombre, habitual, produccion }`; `produccion` nulo = sin clasificar |
| `resolver(texto)` | Código o nulo, según [R2](./research.md#r2-orden-de-la-correspondencia) |
| `resolverVarias(texto)` | `{ ids, sinResolver }`, según [R8](./research.md#r8-textos-con-varias-especies) |
| `canonica(id)`, `nombre(id)` | Código canónico y nombre, también de especies retiradas |
| `equivalentes(id)` | Los códigos con ese mismo nombre y los de su especie base, para filtrar en la base de datos |
| `seOfrece(id)`, `produccion(id)` | Si se ofrece y si es productora de alimentos; `produccion` nulo = sin clasificar |
| `esOficial(texto)` | Si CIMAVet o un sinónimo ya lo identifican, sin contar asignaciones |
| `deSalida(codigos, texto)` | `{ nombre, unica }` para los registros; `unica` es nulo si no hay exactamente una especie |

## Especie de una salida al leerla

| `especie_ids` | Texto | ESPECIE | Texto original |
| --- | --- | --- | --- |
| Con códigos | Cualquiera | Nombres oficiales, separados por comas | Texto guardado |
| Nulo | Todo identificado | Nombres oficiales | Texto guardado |
| Nulo | Algo sin identificar | Texto guardado | Texto guardado |
| Nulo | Vacío | Vacío | Vacío |

## Confirmación de la receta

- Borrador con texto y sin código: al abrirlo, la API devuelve la propuesta de `resolver(texto)` sin guardarla. Si es nula,
  la pantalla pide elegir.
- `especie.especieId`: al guardar, si es nulo se rellena con `resolver(texto)`; si viene, debe ser una especie ofrecida.
  Una receta ya confirmada conserva la suya aunque CIMAVet la retire.
- `especieProduccionRespondida` (booleano, por defecto `false`): obligatorio al confirmar si `produccion` es nulo.
- Alta manual: la especie se elige siempre; sin código, 422 `ESPECIE_NO_SELECCIONADA`.
- El texto leído se conserva en la extracción, que no se modifica.
