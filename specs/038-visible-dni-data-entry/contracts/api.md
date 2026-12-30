# Contrato: cambios en la API

No hay rutas, campos, permisos ni códigos de error nuevos.

## `GET /api/recetas/:id`

- **Antes**: DNI enmascarado desde la primera dispensación.
- **Ahora**: con el registro pendiente ([data-model.md](../data-model.md)), la ficha sale sin tapar: `confirmacion`,
  `extraido`, `extraccion` y `correcciones`. Con el registro completado o sin datos pendientes, igual que antes.

## `PUT /api/recetas/:id/confirmacion`

- Desde la primera dispensación, aunque se haya anulado, un borrador conserva el registro pendiente y
  `registroDiferido: true` se guarda como `false` si el registro no estaba pendiente. La
  respuesta no cambia.

## `PUT /api/recetas/:id/registro`

- Sin cambios. Al guardar, el registro queda completado y la siguiente lectura de la ficha sale enmascarada.

## Sin cambios

`/api/registros/*`, sus exportaciones, los reportes, `POST /api/recetas/:id/evaluar`, el asistente y
`/api/registros/dni/*`.
