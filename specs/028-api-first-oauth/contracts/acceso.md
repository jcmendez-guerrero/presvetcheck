# Contrato: qué se abre a agentes y servicios

Clasificación de las 145 operaciones de `apps/api/openapi.json` a 2026-12-23, comprobada contra ese fichero: cada una está
en un grupo y solo en uno. Es la fuente de `apps/api/src/acceso.ts`; una operación nueva queda cerrada hasta que se añada.

| Grupo                                            | Operaciones                          |
| ------------------------------------------------ | ------------------------------------ |
| Abiertas para leer                               | 22 (más 2 nuevas)                    |
| Abiertas para escribir                           | 11                                   |
| Reservadas a personas                            | 104 (más 2 nuevas de administración) |
| Solo identidad, cualquier perfil (`GET /api/me`) | 1                                    |
| Públicas                                         | 3                                    |
| Con el código del QR del móvil                   | 4                                    |

## Abiertas para leer: `{área}:leer`

Los `POST` de esta tabla solo calculan o buscan: no guardan nada.

| Área                       | Operaciones                                                                                                                                                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `medicamentos`             | `GET /api/medicamentos/buscar`<br>`GET /api/medicamentos/presentaciones/{cn}/resumen`<br>`GET /api/medicamentos/{nregistro}`<br>`GET /api/medicamentos/{nregistro}/equivalentes`<br>`POST /api/medicamentos/comparar`<br>`POST /api/scan/parse` |
| `existencias`              | `GET /api/stock/{cn}/fefo`                                                                                                                                                                                                                      |
| `recetas`                  | `GET /api/recetas (nueva)`<br>`GET /api/recetas/{id}`<br>`POST /api/recetas/{id}/comprobar`<br>`POST /api/recetas/{id}/evaluar`<br>`GET /api/sustituciones/{id}`                                                                                |
| `recepciones`              | `GET /api/recepciones`<br>`GET /api/recepciones/{id}`                                                                                                                                                                                           |
| `pedidos`                  | `GET /api/pedidos`                                                                                                                                                                                                                              |
| `retiradas`                | `GET /api/retiradas`<br>`GET /api/retiradas/{id}`                                                                                                                                                                                               |
| `trazabilidad`             | `POST /api/trazabilidad/buscar`<br>`GET /api/trazabilidad/recorrido`                                                                                                                                                                            |
| `pendientes`               | `GET /api/pendientes`                                                                                                                                                                                                                           |
| `conciliacion`             | `GET /api/recetas/{id}/conciliacion`<br>`GET /api/conciliacion/tickets`<br>`GET /api/conciliacion/tickets/{ticketId}`                                                                                                                           |
| `registros`, `psicotropos` | `GET /api/movimientos (nueva)`                                                                                                                                                                                                                  |

## Abiertas para escribir: `{área}:escribir`

| Área           | Operaciones                                                                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `recetas`      | `POST /api/sustituciones`                                                                                                                                                                                                                  |
| `recepciones`  | `POST /api/recepciones`<br>`PUT /api/recepciones/{id}`<br>`POST /api/recepciones/{id}/descartar`<br>`POST /api/recepciones/{id}/lineas`<br>`PUT /api/recepciones/{id}/lineas/{lineaId}`<br>`DELETE /api/recepciones/{id}/lineas/{lineaId}` |
| `pedidos`      | `POST /api/pedidos`<br>`POST /api/pedidos/{id}/{estado}`                                                                                                                                                                                   |
| `conciliacion` | `POST /api/conciliacion/tickets/vincular`<br>`POST /api/conciliacion/tickets/desvincular`                                                                                                                                                  |

Todas exigen `Idempotency-Key` si son `POST`, y las que cambian una recepción o un pedido existente, `If-Match`. Un
agente necesita además el rol que ya exige la ruta a su persona.

## Reservadas a personas

### Actos con efecto legal o sin vuelta atrás (`ACTO_RESERVADO`)

- `PUT /api/recetas/{id}/confirmacion`
- `PUT /api/recetas/{id}/registro`
- `POST /api/recetas/{id}/lineas/{orden}/sustituir-manual`
- `POST /api/recetas/{id}/lineas/{orden}/dejar-de-esperar`
- `POST /api/dispensaciones`
- `POST /api/dispensaciones/{id}/anular`
- `POST /api/sustituciones/{id}/{accion}`
- `POST /api/recepciones/{id}/finalizar`
- `POST /api/recepciones/{id}/correccion`
- `PUT /api/recepciones/{id}/lineas/{lineaId}/sku`
- `POST /api/retiradas`
- `POST /api/retiradas/{id}/anular`
- `POST /api/movimientos-siweb/{id}/justificar`
- `POST /api/discrepancias/{id}/resolver`
- `POST /api/conciliacion`
- `POST /api/conciliacion/asociar`
- `POST /api/conciliacion/tickets/{ticketId}/confirmar`
- `POST /api/outbox/{id}/cerrar`

### Alta de recetas, imágenes y documentos escaneados

- `POST /api/recetas`
- `POST /api/recetas/manual`
- `POST /api/recetas/{id}/imagenes`
- `GET /api/recetas/{id}/imagenes/{pagina}`
- `POST /api/recetas/{id}/validez`
- `POST /api/recepciones/albaranes`
- `GET /api/recepciones/albaranes/{documentoId}`
- `GET /api/recepciones/{id}/documento`
- `POST /api/recepciones/{id}/documento`

### Administración

- `GET /api/admin/asistente/consumo`
- `PUT /api/admin/asistente/consumo/limite`
- `GET /api/admin/distribuidores`
- `POST /api/admin/distribuidores`
- `PUT /api/admin/distribuidores/{id}`
- `GET /api/admin/reglas`
- `POST /api/admin/reglas/{id}/aprobar`
- `GET /api/admin/exclusiones`
- `POST /api/admin/exclusiones`
- `GET /api/admin/plataformas`
- `PUT /api/admin/plataformas/{id}`
- `GET /api/admin/mapeo-siweb`
- `PUT /api/admin/mapeo-siweb`
- `POST /api/admin/mapeo-siweb/resolver`
- `POST /api/admin/mapeo-siweb/tareas`
- `POST /api/admin/mapeo-siweb/tareas/{id}/hecha`
- `POST /api/admin/mapeo-siweb/tareas/{id}/descartar`
- `GET /api/admin/outbox`
- `POST /api/admin/outbox/{id}/resolver`
- `GET /api/admin/siweb/proveedores`
- `POST /api/admin/distribuidores/{id}/proveedor-siweb`
- `POST /api/admin/recepciones/{id}/enviar-siweb`
- `GET /api/admin/estado-stock`
- `POST /api/admin/siweb/prueba-escritura`
- `GET /api/admin/cimavet`
- `GET /api/admin/tareas-siweb`
- `GET /api/admin/productos-sin-sku`
- `POST /api/admin/siweb/prueba-contactos`

### Importaciones, registros en tabla e informes (la lectura va por `GET /api/movimientos`)

- `GET /api/registros/salidas`
- `GET /api/registros/entradas`
- `GET /api/registros/todas-salidas`
- `GET /api/registros/movimientos`
- `GET /api/registros/psicotropos`
- `GET /api/registros/bajas`
- `GET /api/registros/medicamento/{cn}`
- `POST /api/importaciones/vista-previa`
- `POST /api/importaciones`
- `GET /api/importaciones`
- `POST /api/importaciones/{id}/anular`
- `GET /api/reportes`
- `GET /api/reportes/{id}/descargar`
- `POST /api/reportes/{tipo}/generar`

### Veterinarios, clínicas y análisis (datos del veterinario prescriptor, y cifras pensadas para la responsable)

- `POST /api/veterinarios/conocido`
- `POST /api/contactos/buscar`
- `GET /api/contactos/{id}/datos`
- `GET /api/contactos/pendientes`
- `GET /api/contactos/{entidad}/{id}/candidatos`
- `POST /api/contactos/{entidad}/{id}/resolver`
- `PUT /api/contactos/{entidad}/{id}`
- `POST /api/contactos/diferencias/{id}/resolver`
- `POST /api/contactos/conciliar`
- `GET /api/contactos/conciliaciones`
- `GET /api/analisis/actividad`
- `GET /api/analisis/movimientos`
- `GET /api/analisis/localidades`
- `GET /api/analisis/descarga`

### Asistente y emparejamiento del móvil

- `POST /api/movil/sesiones`
- `GET /api/movil/sesiones/{id}/eventos`
- `POST /api/movil/sesiones/{id}/cerrar`
- `GET /api/asistente/estado`
- `POST /api/asistente/conversaciones`
- `GET /api/asistente/conversaciones`
- `POST /api/asistente/conversaciones/{id}/mensajes`
- `GET /api/asistente/fuentes/{fuenteId}`
- `PUT /api/asistente/intercambios/{id}/valoracion`
- `GET /api/asistente/conversaciones/{id}`
- `POST /api/asistente/conversaciones/{id}/cerrar`

### Ayudas de la pantalla: sin necesidad conocida para clientes

- `GET /api/inicio`
- `GET /api/venta/comprobar`
- `POST /api/inventario/movimientos/retrospectivo`
- `GET /api/recepciones/proveedores`
- `GET /api/outbox/revision`
- `GET /api/movimientos-siweb`
- `GET /api/movimientos-siweb/{id}/candidatos`
- `POST /api/demo/tpv`
- `GET /api/retiradas/lotes`
- `GET /api/retiradas/proveedores`

`GET` y `PUT /api/admin/clientes` (nuevas) entran en Administración.

## Notas

- `POST /api/conciliacion/asociar` se reserva porque no hay operación que lo deshaga. `vincular` se deshace con
  `desvincular` mientras el ticket no esté confirmado.
- `POST /api/conciliacion` empareja salidas y puede abrir discrepancias en bloque: la lanza una persona o el trabajo diario.
- Cambiar el estado de un pedido se puede corregir entre recibido, entregado y cancelado, pero hoy no se puede devolver a
  pendiente.
