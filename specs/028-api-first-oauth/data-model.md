# Data model: API como puerta principal, con contrato OpenAPI y acceso OAuth

Migración `0031_api_clientes.sql`: la 0029 y la 0030 ya están usadas en otras ramas. Al fusionar, su `when` debe ser mayor
que el de todas las de `main`: Drizzle se salta sin avisar una migración más antigua que la última aplicada.

## `cliente_api` (nueva)

| Campo                      | Tipo                   | Reglas                                                                      |
| -------------------------- | ---------------------- | --------------------------------------------------------------------------- |
| `app_id`                   | uuid, PK               | `azp` del acceso; nunca se versiona ni aparece en registros técnicos        |
| `clave`                    | text, único            | `[a-z0-9-]{3,40}`; no cambia tras el alta; es lo que consta en la auditoría |
| `nombre`                   | text                   | para la app: «Preparado por {nombre}»                                       |
| `tipo`                     | `agente` \| `servicio` | debe coincidir con la identidad clasificada; si no, se deniega              |
| `responsable`              | text                   | puesto o equipo, no el nombre de una persona                                |
| `finalidad`                | text                   | 10 caracteres como mínimo                                                   |
| `permisos`                 | text[]                 | `{área}:{leer\|escribir}`; vacío por defecto; `escribir` no incluye `leer`  |
| `limite_minuto`            | integer                | 1 a 1000; por defecto 120                                                   |
| `activo`                   | boolean                | la baja es `false`; las filas no se borran                                  |
| `created_at`, `updated_at` | timestamptz            |                                                                             |

Áreas: `medicamentos`, `existencias`, `recetas`, `recepciones`, `pedidos`, `retiradas`, `registros`, `psicotropos`,
`trazabilidad`, `pendientes`, `conciliacion`. Solo admiten `escribir`: `recetas` (proponer sustituto), `recepciones`,
`pedidos` y `conciliacion`.

El último uso no se guarda aquí: es el `max(at)` de `acceso_api`.

## `acceso_api` (nueva, solo inserción)

| Campo           | Tipo                                | Notas                                                                |
| --------------- | ----------------------------------- | -------------------------------------------------------------------- |
| `id`            | uuid v7, PK                         |                                                                      |
| `at`            | timestamptz                         |                                                                      |
| `origen`        | `persona` \| `agente` \| `servicio` |                                                                      |
| `cliente`       | text, nulo                          | `clave`, o `desconocido` si no está de alta; nulo en personas        |
| `persona`       | text, nulo                          | `oid`; nulo en servicios                                             |
| `operacion`     | text                                | `operationId`                                                        |
| `entidad_id`    | text, nulo                          | registro leído o cambiado; nunca el filtro buscado                   |
| `estado`        | integer                             | código HTTP                                                          |
| `datos_titular` | boolean                             | la respuesta llevaba datos del titular (siempre `false` en clientes) |

- Índices: `(cliente, at)` para el límite y el último uso; `(entidad_id)`.
- Guarda de solo inserción con borrado permitido a partir de 1 año, como la del asistente (migración 0016). Sin
  `UPDATE` ni `DELETE` para `mmx_app` fuera de la purga.
- Las peticiones de un programa sin alta se anotan como `desconocido`, una fila por minuto y persona como máximo.
- Un acceso no válido (401) no deja apunte aquí: no tiene identidad fiable y solo consta en el
  registro técnico.

## `idempotencia_api` (nueva)

| Campo                         | Tipo          | Notas                                        |
| ----------------------------- | ------------- | -------------------------------------------- |
| `cliente`, `persona`, `clave` | text          | PK compuesta; `persona` vacía en servicios   |
| `huella`                      | text          | SHA-256 de operación, ruta y cuerpo          |
| `estado`                      | integer, nulo | nulo = en curso                              |
| `respuesta`                   | jsonb, nulo   | ya sin datos personales                      |
| `created_at`                  | timestamptz   | se borra a los 30 días con `retention-sweep` |

```text
(sin fila) ──petición──▶ en curso ──2xx──▶ terminada ──repetición──▶ misma respuesta
                            ├──4xx──▶ (sin fila)
                            └──5xx o caída──▶ en curso: 409, la revisa quien llama
```

## Cambios en tablas existentes

- `recepcion.version` y `pedido_pendiente.version`: integer, por defecto 0. Las incrementa **todo** cambio, también los de
  personas y los de las líneas de la recepción.
- `recepcion.empleado` y `recepcion_linea.empleado`: al finalizar, si son de un cliente automático, pasan a la persona que
  finaliza. Solo ocurre con la recepción aún abierta.

## Identidad de la petición (en memoria)

`Usuario` gana `tipo: 'persona' | 'agente' | 'servicio'` y `cliente: { clave, nombre, permisos } | null`. `roles` está vacío
en servicios. `id` sigue el formato de [R10](research.md#r10-quién-consta-como-autor).

## Clasificación de campos

| Marca                     | Qué es                                               | A personas            | A clientes | Desde clientes           |
| ------------------------- | ---------------------------------------------------- | --------------------- | ---------- | ------------------------ |
| `false`                   | no personal                                          | sí                    | sí         | sí                       |
| `titular`                 | propietario, quien retira, identificación del animal | según rol, con apunte | no         | se rechaza               |
| `profesional`             | veterinario prescriptor y personal                   | según rol             | no         | se rechaza               |
| `libre`                   | texto libre                                          | según rol             | no         | se admite sin DNI ni NIE |
| sin marcar (texto o uuid) | olvido                                               | sí                    | no         | se rechaza               |
