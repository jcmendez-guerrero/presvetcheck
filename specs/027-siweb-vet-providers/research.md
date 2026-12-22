# Research: Veterinarios y clínicas como proveedores en Siweb360

**Feature**: `027-siweb-vet-providers` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

Fuentes: código en `c6066c6`, `docs/ref/siweb360-openapi.json` (1.3.0) y specs/016, 018 y 019. No se ha llamado a
Siweb360: lo que solo puede confirmarse allí está en R4 y R5.

## R1. Historial: leer de la receta, no de la ficha

- **Decision**: el registro de salidas toma nombre, clínica y dirección de `receta.confirmacion.veterinario`. La ficha
  solo se usa si la receta no tiene confirmación guardada. `guardarVeterinario` deja de sobrescribir.
- **Rationale**: `confirmacion` ya guarda lo confirmado en cada receta, en claro salvo el titular. Corrige también las
  salidas antiguas, sin migración ni tocar tablas de solo inserción. Hoy `RegistrosService.salidas`
  (`packages/reports/src/datos.ts`) une con `veterinario`, cuya fila cambia con cada receta.
- **Consecuencia visible**: una salida cuya receta no traía dirección, y que hoy muestra la de una receta posterior,
  pasará a mostrarla vacía. Es lo que constaba.
- **Alternatives considered**: copiar los datos a columnas de `dispensacion` (duplica y obliga a rellenar una tabla de
  solo inserción); versionar la ficha (más complejo para el mismo resultado).

## R2. Cuándo se tratan los datos

- **Decision**: al confirmar con `comprobadoConOriginal` y en `completarRegistro`, dentro de la misma transacción y sin
  red. No se actúa con el borrador ni con `modo = retrospectivo`, que tampoco crea ficha.
- **Rationale**: la dispensación ágil transcribe después nombre, colegio y clínica, así que engancharse solo a la
  confirmación los perdería. `confirmar` también guarda recetas aún no comprobadas.

## R3. Interruptor y envío

- **Decision**: `SIWEB_CONTACTS_WRITE` (por defecto `false`). Además exige `SIWEB_STOCK_WRITE_MODE` distinto de `off`,
  como ya hace `SIWEB_PRODUCT_DATA_WRITE`, y una prueba de contactos superada (R5). Los envíos usan la tabla `outbox`
  con la operación `siweb_sincronizar_contacto` y un despachador propio, `ContactosService`.
- **Rationale**: la constitución exige outbox y respeto de `SIWEB_STOCK_WRITE_MODE` en **toda** escritura; exigir ambos
  evita una enmienda. El despachador de stock no sirve tal cual: depende de la prueba de stock de 30 días.
- **Cambio obligado en `OutboxService`**: su `despachar` toma cualquier fila pendiente y marca como fallidas las
  operaciones que no conoce; también cierra las cortadas. Ambas consultas deben **excluir** la operación nueva. Lo mismo
  las demás lecturas que cuentan o listan por estado: `listar`, `cerrar` y `resolver` (`outbox.ts`), `enviosPorRevisar`
  (`packages/db/src/retiradas.ts`), el reporte semanal (`semanal.ts`) y las rutas de `admin.ts` y `operativa.ts`. Se
  comparte una sola condición. El job `outbox-dispatcher` termina hoy antes de tiempo si falta la prueba de stock o el
  modo está apagado: el envío de contactos va aparte.
- **Alternatives considered**: tabla de cola propia (duplica bloqueo, estados y retención); escribir al confirmar
  (haría esperar a la receta e incumple la constitución).

## R4. Lo que Siweb360 no documenta: detectarlo en cada lectura

- **Decision**: al leer un contacto se distingue entre campo **ausente** (no legible: «no comparable») y **vacío**
  (`null` o `""`). Vale para `notas`, `direccion`, `codigo_postal`, `activo` y cualquier otro.
- **Rationale**: el esquema del detalle no incluye notas ni dirección, pero puede ser una omisión de la documentación.
  Así el mismo código es correcto en ambos casos y no hace falta decidirlo hoy.
- **Regla de las notas**:

  | Notas legibles | Contacto                               | Qué se hace                                                      |
  | -------------- | -------------------------------------- | ---------------------------------------------------------------- |
  | Sí             | Cualquiera                             | Se sustituye solo el bloque propio y se conserva el resto        |
  | No             | Creado por la app, aún sin notas suyas | Se escriben una vez, al completar el alta                        |
  | No             | Creado por la app, notas ya escritas   | No se tocan: queda «Notas por actualizar» y una persona confirma |
  | No             | Preexistente                           | No se escriben nunca                                             |

- **Alternatives considered**: escribir siempre (puede borrar notas ajenas); no usar notas (incumple la petición).

## R5. Prueba de contactos

- **Decision**: acción de administración que busca o crea **un** contacto `TEST-PRESVETCHECK`, lo pasa a proveedor con
  notas, lo vuelve a leer y guarda en auditoría el resultado y qué campos son legibles. Se reutiliza el mismo contacto en
  cada prueba. Sin una prueba superada no se envía nada. No caduca.
- **Rationale**: resuelve R4 con un solo paso y comprueba el alta en dos tiempos. La API no permite borrar contactos: de
  ahí que se cree uno solo. La prueba de stock caduca porque un error mueve existencias; aquí las respuestas se validan
  en cada envío.

## R6. Alta en dos pasos y respuestas dudosas

- **Decision**: `POST contacts` → se guarda el identificador **antes** de seguir → `PUT contacts/{id}` con
  `tipo: Proveedor`, provincia y notas. Al retomar, si ya hay identificador, se salta el `POST`.
- **Rationale**: el `POST` solo admite `cliente` o `lead` y no acepta notas ni provincia.
- **Errores**: 4xx → `failed`; tiempo agotado, red, 5xx o respuesta ilegible en una **escritura** →
  `needs_reconciliation`, sin reintento (FR-010); un fallo en las **lecturas previas** deja la fila en `pending` con
  `next_attempt_at` a 30 minutos, porque no se ha escrito nada. El despachador de contactos respeta esa fecha.
- **Al revisar un alta dudosa**, la pantalla busca de nuevo y muestra los candidatos: relacionar uno o repetir el alta.

## R7. Identificación

- **Decision (en la app)**: el veterinario se identifica por una clave normalizada de número y colegio, única. La clínica
  por CIF o por nombre junto con dirección o teléfono.
- **Decision (en Siweb360)**: se busca por nombre, nombre sin tildes y correo real, y se lee el detalle de un máximo de
  10 candidatos. Se relaciona solo con **nombre igual más otra prueba**: CIF, teléfono, correo real, dirección o número
  de colegiado y colegio en las notas. Un único candidato con prueba se relaciona. Si solo coincide el nombre, si hay
  varios o si la búsqueda llega a su límite, queda **dudoso**. Sin candidatos, se crea.
- **Rationale**: Siweb360 no busca por colegiado ni devuelve el CIF en la lista (igual que en specs/016).
- **Límite aceptado**: un contacto escrito de otra forma («Dr. J. Pérez») no aparece en la búsqueda y puede duplicarse.
  Antes de comparar se quitan tratamientos («Dr.», «Dra.», «D.», «Dña.») y se acepta otro orden de palabras.
- **Clave perezosa**: las fichas antiguas reciben su clave cuando llega una receta suya. Evita que duplicados antiguos
  hagan fallar la migración. La inserción usa `ON CONFLICT`, así dos recetas simultáneas no chocan.
- **El colegio puede faltar sin que nadie lo note**: el modelo de lectura tiene el campo `veterinarioColegio`, pero la
  revisión no lo resalta si falta o es dudoso, y sin él no hay alta. No hay datos de con qué frecuencia se lee bien:
  medirlo con `pnpm eval:extraction` en el PR 3. Se resalta como los demás campos y, si el
  número corresponde a **un solo** veterinario conocido, se propone su colegio; si no, se avisa en la revisión de que
  hace falta para registrarlo. No se deduce del prefijo del número: no hay fuente que lo respalde.

## R8. Rellenar el formulario sin ocultar un defecto

- **Decision**: la receta confirmada guarda `veterinario.deFicha`, la lista de campos rellenados desde la ficha que **no
  constan en el documento**. `validarReceta` los trata como ausentes. Editar el campo o marcar «Consta en la receta» lo
  saca de la lista.
- **Rationale**: hoy la regla `veterinario_telefono` solo mira si hay valor. Rellenarlo desde la ficha haría desaparecer
  el aviso «falta el teléfono», contra FR-008. Es un cambio en `packages/domain` y necesita su tabla de casos.
- `nombre` y `numColegiado` nunca se rellenan sin elección expresa de la persona.

## R9. Clínica nueva de un veterinario conocido

- **Decision**: se abre la diferencia y esa clínica **no se envía a Siweb360 hasta resolverla**. Con «Ha cambiado» o
  «Trabaja en las dos» se registra; con «Es un error», no.
- **Rationale**: concilia el alta automática con que una lectura errónea no se propague. Si el veterinario es nuevo, o no
  tenía clínica, se registra directamente.
- **Fichas anteriores**: la primera vez que llega una receta de un veterinario ya guardado, su texto `clinica` se
  convierte en su clínica conocida. Así también se detecta el primer cambio.
- **Recetas antiguas** (fecha anterior a la última conocida, o sin fecha): solo rellenan huecos.

## R10. Diferencias en tabla propia

- **Decision**: tabla `contacto_diferencia`.
- **Rationale**: `discrepancia` alimenta la conciliación de ventas (`conDiscrepancia` lee todas las abiertas), la cierra
  cualquier empleado y no evita repetidas. Aquí hacen falta otros permisos y no repetir un valor descartado.

## R11. Conciliación semanal

- **Decision**: job `siweb-contacts-reconciliation`, lunes 05:30 UTC, y botón «Conciliar ahora» que ejecuta lo mismo en
  segundo plano. Lee uno a uno los contactos relacionados y, en una llamada, la lista de inactivos.
- **Rationale**: la lista no trae CIF, ciudad ni notas y no documenta paginación. A 5 lecturas por segundo, 300 contactos
  son un minuto. Si `total` supera lo devuelto, la comprobación de inactivos consta como incompleta.
- 404 → «ya no existe», sin volver a crearlo. Error de red → «no comparado» y ejecución incompleta.
- Una sola ejecución a la vez (índice único parcial sobre `en_curso`; pasada una hora se da por cortada).

## R12. Distribuidores

- **Decision**: la lista de recepciones excluye los contactos con `siweb_creado_por_app` que no estén vinculados a un
  distribuidor, y pide `200 + nº de excluidos`. Los preexistentes se mantienen. La pantalla de vincular distribuidor
  sigue mostrando todos.
- **Rationale**: solo lo creado por la app es seguro que no era distribuidor. El puerto `siweb.proveedores()` devuelve
  hoy solo nombres: pasa a devolver también el identificador. Si Siweb360 recorta por debajo de `total`, se registra un
  aviso (sin nombres); los distribuidores ya usados salen siempre, porque son locales.

## R13. Datos personales

- **Decision**: el `payload` y la `response` del outbox guardan solo identificadores y nombres de campo; los valores se
  leen de la ficha al enviar. `last_error` guarda el código HTTP, nunca el cuerpo. La auditoría registra identificadores
  y campos.
- **Rationale**: hoy un 4xx guarda 500 caracteres del cuerpo, que podría repetir el correo o el teléfono enviados.
- **Retención**: `retention-sweep` no borra hoy la tabla `veterinario`. Se añade tras borrar las recetas.
- **RAT**: actualizarlo en Confluence antes de activar en producción (tarea de administración).

## Aclaraciones pendientes

Ninguna bloquea el diseño. R5 confirma en el entorno real qué campos se pueden leer.
