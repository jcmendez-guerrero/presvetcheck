# Contrato: presentaciones que se pueden entregar

## `POST /api/recetas/:id/evaluar`

Petición sin cambios. En las líneas con decisión `DISPENSAR` o `DISPENSAR_CON_AVISO`, la respuesta añade
`resultado.evidencias.presentaciones` ([PresentacionElegible](../data-model.md#presentacionelegible-salida-en-evidenciaspresentaciones)).
Ejemplo en modo formación, con 1 envase de 140 recetado y códigos nacionales ficticios:

```json
[
  {
    "cn": "999140",
    "nombre": "MEDICAMENTO DE PRUEBA, 140 comprimidos",
    "contenido": "140 Comprimido",
    "tipo": "MISMA_PRESENTACION",
    "restantes": 1,
    "disponible": null,
    "motivos": [],
    "avisos": [],
    "nota": null,
    "lotes": null,
    "admiteFraccion": false,
    "porDefecto": true
  },
  {
    "cn": "999014",
    "nombre": "MEDICAMENTO DE PRUEBA, 14 comprimidos",
    "contenido": "14 Comprimido",
    "tipo": "CAMBIO_FORMATO",
    "restantes": 10,
    "disponible": null,
    "motivos": [],
    "avisos": ["CAMBIO_FORMATO"],
    "nota": null,
    "lotes": null,
    "admiteFraccion": false,
    "porDefecto": false
  }
]
```

`alternativaFormato` se mantiene, con `envases` limitado también por los `restantes`.

## `POST /api/dispensaciones` (con receta)

`cn` puede ser el de cualquier presentación que se pueda elegir. La petición añade un campo opcional:

- `cerrarResto` (booleano, por defecto `false`): el cliente no quiere el resto. La línea queda `DISPENSADA`. Si la entrega ya cubre
  todo, no tiene efecto. Con `fraccion`, se rechaza con `VALIDACION`.

| Caso                                                             | Respuesta                                                                                      |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `cn` fuera de la lista                                           | `VALIDACION`, con `detalles.cnPermitidos`                                                      |
| `cn` que incumple la regla, en vivo o en formación               | `VALIDACION`, con `detalles.cnPermitidos` y `detalles.motivos`                                 |
| `cn` del mismo medicamento que incumple la regla, en alta manual | Se registra con aviso ([research R8](../research.md#r8-confirmaciones-y-avisos))               |
| En vivo, otra presentación con más envases que `disponible`      | `VALIDACION`, con `detalles.disponible`                                                        |
| Más envases que `restantes`, en vivo o en formación              | `DISPENSACION_BLOQUEADA`, con `detalles.codigos: ["UNIDADES_SUPERAN_PRESCRITAS"]`, no forzable |
| Más envases que `restantes`, en alta manual                      | Se registra con el aviso `UNIDADES_SUPERAN_PRESCRITAS`                                         |
| Cambio de formato sin `confirmaCambioFormato`                    | `VALIDACION`, con `detalles.requiere: "confirmaCambioFormato"`; no en alta manual              |
| Cambio de concentración sin `notaEntregadaTutor`                 | `VALIDACION`, con `detalles.requiere: "notaEntregadaTutor"`; no en alta manual                 |
| Dosis no ajustable sin `confirmaDosisNoAjustable`                | `VALIDACION`, con `detalles.requiere: "confirmaDosisNoAjustable"`; no en alta manual           |
| Entrega en una línea cerrada con `cerrarResto`                   | `CONFLICTO`: antes hay que anular la última entrega                                            |
| `fraccion` con una presentación distinta de la prescrita         | `FRACCION_NO_VALIDA`, `SOLO_PRESCRITA` (como hoy)                                              |

Con `sustitucionId`, el máximo es lo que falta de lo recetado, sumando laboratorios y tamaños (R9). `GET /api/sustituciones/:id`
lo devuelve en `restantes`. En vivo, más envases que existencias → `VALIDACION` con `disponible`.
