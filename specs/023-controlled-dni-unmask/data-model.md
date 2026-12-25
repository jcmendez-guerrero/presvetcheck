# Data Model: Consulta justificada del DNI completo

Sin tablas, columnas ni migraciones nuevas.

## Apunte en `audit_event` (existente, solo inserción)

| Columna | `dni_consulta` | `dni_exportacion` | `dni_denegado` |
| --- | --- | --- | --- |
| `actor` | id de la persona | id de la persona | id de la persona |
| `entidad` | `salida` | `registro_salidas` | `salida` o `registro_salidas` |
| `entidad_id` | id de la salida | nulo | id de la salida o nulo |
| `despues` | justificación, `numDni` | justificación, filtros, `formato`, `numSalidas`, `numDni` | `causa`: `rol` o `mfa` |

`at`, `ip`, `user_agent` y los hashes los pone `appendAudit` como siempre. **Nunca** se guarda un DNI, ni enmascarado:
los formularios lo rechazan y `appendAudit` tapa con `****` el que aparezca en un texto libre.

### Nombre de la persona

El apunte solo guarda el id. El nombre va en la tabla existente `usuario` (`entra_oid`, `nombre`), que se crea o
actualiza en la misma transacción que el apunte. Si la sesión no trae nombre, no se guarda y la lista enseña el id.

### Justificación

| Campo | Regla |
| --- | --- |
| `motivo` | Código de la lista vigente |
| `motivoVersion` | La pone el servidor: `motivos-dni.v1@hash8` |
| `referencia` | Obligatoria, 3–100 caracteres, sin DNI |
| `destinatario` | Obligatorio, 3–150 caracteres, sin DNI. Organismo; si es la propia persona titular, «Titular del dato» |
| `explicacion` | Hasta 500 caracteres, sin DNI. Obligatoria (mínimo 10) si el motivo lo exige |

### Filtros de la exportación

| Campo | Regla |
| --- | --- |
| `desde`, `hasta` | Obligatorios; `desde` ≤ `hasta` |
| `cn` | Opcional, 6 o 7 cifras. Se comparan las 6 primeras: el mismo medicamento puede constar con 6 o con 7 |
| `lote` | Opcional, coincidencia exacta sin espacios en los extremos ni distinguir mayúsculas |

## Motivos (`config/rules/motivos-dni.v1.yaml`)

| `codigo` | `texto` | `exigeExplicacion` |
| --- | --- | --- |
| `INSPECCION_SANITARIA` | Requerimiento de la inspección o autoridad sanitaria | no |
| `JUDICIAL_POLICIAL` | Requerimiento judicial o policial | no |
| `ACCESO_TITULAR` | Solicitud de acceso o rectificación de la propia persona titular del dato | no |
| `ALERTA_SANITARIA` | Alerta sanitaria o retirada urgente de un lote | no |
| `OTRA_OBLIGACION` | Otra obligación legal | sí |

Propuesta pendiente de validar por quien lleva la protección de datos. Cambiarla es una versión nueva del fichero.

## `Salida` (tipo de `packages/reports`, existente)

| Campo nuevo | Regla |
| --- | --- |
| `dniRetira` | DNI de quien retiró el psicótropo; enmascarado salvo con `dniCompleto`. Nulo en las importadas |
| `tieneDni` | Verdadero si hay DNI del propietario o de quien retira, aunque no se hayan pedido los datos del propietario |

De dónde sale cada DNI:

| Origen de la salida | Propietario | Quien retira |
| --- | --- | --- |
| Venta con o sin receta, online | `propietario.dni_enc` | `dispensacion.dni_retira_enc` |
| Receta, incluida el alta manual | Titular cifrado en `receta.confirmacion` | `dispensacion.dni_retira_enc` |
| Importada | `salida_importada.propietario_dni_enc` | — |

## Ficha de la receta (respuesta, no cambia lo guardado)

| `primeraDispensacionAt` | DNI en la ficha | Al guardar |
| --- | --- | --- |
| nulo | Completo, editable | Se guarda lo recibido |
| con fecha (también parcial o anulada) | Enmascarado | Máscara sin tocar → se conserva; valor nuevo → se guarda; vacío → se borra; otra cosa con `*` → `DNI_INVALIDO` |
