# Contracts: Especies de destino según el estándar de CIMAVet

Errores con el formato habitual (`code` y mensaje en español).

## `GET /api/especies`

Roles: empleado, veterinaria responsable, administración.

```json
[{ "id": 14, "nombre": "Perros", "habitual": true, "produccion": false }]
```

Habituales primero, en el orden de las reglas; después, por nombre. `produccion: null` = hay que preguntarlo. Devuelve `[]`
si el diccionario no se ha importado nunca; la pantalla avisa y no muestra otra lista.

## `GET /api/especies/conciliacion`

Rol: veterinaria responsable.

```json
{
  "pendientes": [{ "texto": "conejillo", "salidas": 3 }],
  "asignadas": [
    {
      "texto": "minino",
      "especie": { "id": 15, "nombre": "Gatos" },
      "salidas": 2,
      "historial": [{ "especie": { "id": 15, "nombre": "Gatos" }, "por": "…", "fecha": "2026-12-29T10:00:00Z" }]
    }
  ]
}
```

Los textos van normalizados (sin tildes ni mayúsculas). Solo textos y recuentos, sin datos de la salida ni del propietario. Excluye salidas anuladas e importaciones anuladas.

## `POST /api/especies/conciliacion`

Rol: veterinaria responsable. Cuerpo: `{ "texto": "conejillo", "especieId": 116 }`. `especieId: null` retira la asignación.

| Respuesta | Cuándo |
| --- | --- |
| 201 | `{ "ok": true }`. Guardada, con `audit_event` `especie_conciliar` (código de especie e id de la asignación, sin el texto) |
| 400 `VALIDACION` | Texto vacío, largo o con comas, especie no ofrecida, o texto que CIMAVet o los sinónimos ya identifican |
| 403 | Otro rol |

## Cambios en contratos existentes

| Endpoint | Cambio |
| --- | --- |
| `POST /api/medicamentos/comparar` | `especie: string` pasa a `especieId: number`; 400 si no es una especie ofrecida |
| `POST /api/dispensaciones` sin receta | `especie: string \| null` pasa a `especieId: number \| null`; nulo = las autorizadas del medicamento |
| `PUT /api/recetas/:id/confirmacion` | `especieProduccionRespondida`; 422 `ESPECIE_PRODUCCION_SIN_RESPONDER`, y 422 `ESPECIE_NO_SELECCIONADA` si el código no se ofrece |
| `GET /api/recetas/:id` | Un borrador sin código de especie lleva la propuesta, si la hay; misma forma, sin guardar nada |
| `GET /api/medicamentos/buscar` y `…/resumen` | `autorizadoEspecie` cuenta la especie base; misma forma |

La API y la web se publican juntas, así que no se mantienen los campos antiguos.

## Exportaciones

`ESPECIE`: nombre oficial. Columna nueva `ESPECIE (TEXTO ORIGINAL)`: última de las internas (plantillas A, B y C, u hoja
`trazabilidad`) y última de «Todas las salidas», antes de las opcionales del propietario. Con `internas = ninguna` no sale.
