# Contract: API interna

Errores con `DomainError`. Entrada y salida en zod (`packages/shared/src/schemas/contactos.ts`).
**Operativa**: empleado o veterinaria responsable. **Gestión**: veterinaria responsable o administración.

| Ruta                                                           | Rol                        | Qué hace                                                                                                                                                   |
| -------------------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/veterinarios/conocido` (`numColegiado`, `colegio?`) | Operativa                  | Ficha y clínicas vigentes. Sin colegio, solo si el número es de un único veterinario                                                                       |
| `POST /api/contactos/buscar` (`texto`, `tipo`)                 | Operativa                  | Busca en la app y en Siweb360 (mínimo 3 letras, 10 resultados)                                                                                             |
| `GET /api/contactos/:id/datos`                                 | Operativa                  | Datos de un contacto de Siweb360 para rellenar el formulario                                                                                               |
| `GET /api/contactos/pendientes`                                | Operativa y administración | Pendientes de enviar, incompletos, dudosos, por comprobar, fallidos, no disponibles, ya clientes, notas por actualizar y diferencias abiertas              |
| `GET /api/contactos/:entidad/:id/candidatos`                   | Gestión                    | Vuelve a buscar en Siweb360                                                                                                                                |
| `POST /api/contactos/:entidad/:id/resolver`                    | Gestión                    | `relacionar` (`contactId`), `crear_nuevo`, `reintentar`, `escribir_notas`, `visto` (quita «Ya es cliente»; solo administración), `es_la_misma` (`fichaId`) |
| `PUT /api/contactos/:entidad/:id`                              | Gestión                    | Completa los datos que faltan (colegio, CIF, dirección…)                                                                                                   |
| `POST /api/contactos/diferencias/:id/resolver`                 | Gestión                    | `usar_nuevo` \| `mantener`; en clínica, `ha_cambiado` \| `trabaja_en_las_dos` \| `es_un_error`                                                             |
| `POST /api/contactos/conciliar`                                | Administración             | `202` con el identificador. `409` si hay una en curso                                                                                                      |
| `GET /api/contactos/conciliaciones`                            | Gestión                    | Últimas ejecuciones y resumen                                                                                                                              |
| `POST /api/admin/siweb/prueba-contactos`                       | Administración             | Prueba de escritura (research R5)                                                                                                                          |

## Reglas

- Las dos búsquedas son `POST` aunque solo lean: el registro de peticiones de Fastify guarda la URL completa, y en ella
  quedarían el nombre y el número de colegiado (FR-020).
- Si Siweb360 no responde, `buscar` devuelve los resultados de la app con `siwebDisponible: false`.
- `relacionar` devuelve `409 CONTACTO_YA_RELACIONADO` si el contacto es de otro veterinario u otra clínica.
- Resolver algo ya resuelto devuelve `409 CONFLICTO`.
- `crear_nuevo` sin los datos mínimos devuelve `409 CONTACTO_INCOMPLETO` con los campos que faltan.
- `pendientes` indica en `falta` el dato sin el que no se puede registrar y, en una clínica dudosa, en `mismas` las
  clínicas de la app con el mismo nombre.
- `es_la_misma` une una clínica dudosa con `fichaId`, otra de la app con el mismo nombre: pasa a ella sus relaciones,
  diferencias y datos, borra la dudosa y actualiza las notas. No necesita Siweb360. `409 CONFLICTO` si no es dudosa o si
  el nombre o el CIF son distintos. Un dato que no coincida abre una diferencia.
- `escribir_notas` exige `confirmar: true`: la persona declara haber revisado las notas en Siweb360.

## Cambios en lo existente

- `POST` de confirmación de receta: admite `veterinario.deFicha`. No espera a Siweb360 ni devuelve sus errores. Su
  respuesta y la de completar el registro añaden `avisos: ('CLINICA_DISTINTA' | 'DATO_DISTINTO')[]`, sin valores.
- Registro de salidas y exportaciones: los campos de `deFicha` salen vacíos.
- `GET /api/admin/outbox` y sus acciones: excluyen `siweb_sincronizar_contacto`, que se gestiona aquí.
- Lista de proveedores para recepciones: excluye lo creado por la app (research R12).

## Pantallas

- **Revisión de la receta**: colegio y clínica conocidos como propuesta con «Rellenar desde la ficha»; cada campo
  rellenado muestra «No consta en la receta» y la casilla «Consta en la receta». Aviso si falta el colegio. Aviso de
  clínica distinta, que no bloquea.
- **Veterinarios y clínicas** (nueva, bajo Pendientes): pestañas «Por revisar», «Diferencias» y «Conciliaciones».
- **Administración**: prueba de contactos y estado del interruptor.
