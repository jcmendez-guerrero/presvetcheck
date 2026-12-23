# Contrato: identidad, errores y operaciones nuevas

El contrato de cada operación es `apps/api/openapi.json`, generado. Aquí está lo común y lo nuevo. Qué se abre a clientes
automáticos está en [acceso.md](acceso.md).

## Cómo se entra

| Quién    | Cómo                                                                                                 |
| -------- | ---------------------------------------------------------------------------------------------------- |
| Persona  | Sesión de la app, como hoy                                                                           |
| Agente   | OAuth 2.0, código de autorización con PKCE. Permisos `datos.leer` y, para escribir, `datos.escribir` |
| Servicio | Identidad gestionada con el rol de aplicación `servicio`                                             |

`Authorization: Bearer …` con un acceso de Entra v2 para esta API. En el fichero versionado, la dirección de Entra lleva
`{tenant}`; el valor real solo aparece en el contrato que sirve la app a quien se ha identificado.

Públicas: `/api/health`, `/api/ready`, `/api/config/publica`. Con el código del QR: `/api/movil/m/*`.

## Cabeceras

| Cabecera                       | Sentido   | Cuándo                                                                                                                  |
| ------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------------- |
| `Idempotency-Key`              | petición  | clientes, obligatoria en `POST` que escribe; 16 a 100 caracteres                                                        |
| `ETag` / `If-Match`            | ambas     | recepciones y pedidos; clientes, obligatoria al cambiar o descartar. En las listas, la versión va en el campo `version` |
| `X-Datos-Omitidos: personales` | respuesta | a clientes, cuando se ha omitido algún campo                                                                            |
| `Retry-After`                  | respuesta | con `429`                                                                                                               |
| `Cache-Control: no-store`      | respuesta | toda la API                                                                                                             |

## Errores

Formato actual: `{ "error": { "code", "mensaje", "detalles" } }`. Códigos nuevos:

| HTTP | `code`                      | Cuándo                                                                                           |
| ---- | --------------------------- | ------------------------------------------------------------------------------------------------ |
| 400  | `IDEMPOTENCIA_OBLIGATORIA`  | falta la clave                                                                                   |
| 403  | `CLIENTE_NO_AUTORIZADO`     | sin alta, de baja, tipo distinto o acceso de clientes apagado                                    |
| 403  | `PERMISO_INSUFICIENTE`      | `detalles.permiso` dice cuál falta; también al escribir con `API_CLIENTES=lectura`               |
| 403  | `ACTO_RESERVADO`            | lo tiene que hacer una persona en la app                                                         |
| 409  | `IDEMPOTENCIA_EN_CURSO`     | la primera no consta terminada: leer el registro y, si el cambio no está, repetir con otra clave |
| 412  | `VERSION_OBSOLETA`          | hay que volver a leer                                                                            |
| 422  | `IDEMPOTENCIA_DISTINTA`     | misma clave con otro contenido                                                                   |
| 422  | `DATO_PERSONAL_NO_ADMITIDO` | `detalles.campo`, nunca el valor                                                                 |
| 428  | `VERSION_OBLIGATORIA`       | falta `If-Match`                                                                                 |
| 429  | `LIMITE_PETICIONES`         | con `Retry-After`                                                                                |

Orden: identidad → alta y límite → operación abierta → permiso → rol de la persona → contenido. Cada código nuevo lleva
su texto en `errores.es.json`.

## Operaciones nuevas

### `GET /api/recetas`

Área `recetas`; personas: operativa. Filtros `desde`, `hasta` (emisión), `estado`, `pagina`, `porPagina` (máximo 100).
Filas: `id`, `numero`, `estado`, `fechaEmision`, `validezEfectiva`, `especieId` y líneas con código nacional, unidades y
decisión con motivos y `reglaVersion`. Sin datos del titular ni del veterinario para nadie. Las recetas de alta manual
solo aparecen para quien ya puede abrirlas.

### `GET /api/movimientos`

Área `registros`; personas: lectura de registros. `desde` y `hasta` obligatorios (máximo 366 días), `tipo` (`entrada`,
`salida`, `baja`, `alta`), `cn`, `soloPsicotropos` (clientes: exige además `psicotropos:leer`), `pagina`, `porPagina`.

Sin `psicotropos:leer` se omiten los de psicótropos, como en las demás áreas (ver más abajo). Los totales coinciden con los registros actuales del mismo periodo.

### `GET /api/admin/clientes` y `PUT /api/admin/clientes/{appId}`

Solo administración; el `PUT`, con doble factor. Cuerpo: los campos editables de
[`cliente_api`](../data-model.md#cliente_api-nueva). Crea o reemplaza; la baja es `activo: false`. Rechaza permisos de
escritura en áreas que no la admiten. Apuntes `cliente_api_alta`, `cliente_api_cambio` y `cliente_api_baja`. La lista
incluye el último uso.

## Diferencias para clientes en operaciones existentes

| Operación                                               | Diferencia                                                                                                                                                      |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/recetas/{id}/evaluar`                        | nunca se guarda; `forzados`, `fechaReferencia` o `retrospectivo` → `ACTO_RESERVADO`                                                                             |
| `POST /api/recepciones`, `PUT /api/recepciones/{id}`    | `distribuidorId`, no el nombre: un nombre nuevo daría de alta un proveedor. `documentoId` y `confirmarDuplicado` → `ACTO_RESERVADO`                             |
| `POST /api/pedidos`                                     | `contactoTutor` → `DATO_PERSONAL_NO_ADMITIDO`                                                                                                                   |
| `GET /api/trazabilidad/recorrido`                       | solo `formato=json`                                                                                                                                             |
| Recetas de alta manual                                  | solo si la persona representada puede abrirlas; nunca a servicios                                                                                               |
| `GET /api/conciliacion/tickets`                         | solo tickets cuyo número contiene lo buscado; no busca en las observaciones                                                                                     |
| Búsquedas con texto                                     | un DNI o NIE → `DATO_PERSONAL_NO_ADMITIDO`                                                                                                                      |
| Cualquiera menos `medicamentos`, sin `psicotropos:leer` | se omiten las líneas de psicótropos, con `psicotroposOmitidos: true`; si se pide un único medicamento psicótropo o se escribe sobre él → `PERMISO_INSUFICIENTE` |

`EditarRecepcionDto` gana `distribuidorId` opcional.

## Pantalla

La ficha de recepción, la de sustitución, los pedidos y las recetas vinculadas a un ticket muestran «Preparado por {nombre del cliente}» cuando lo creó o
cambió un cliente automático, con texto y no solo color, antes del botón de finalizar o confirmar.
