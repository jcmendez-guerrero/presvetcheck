# Contract: `/api/analisis/*`

**Acceso**: `ROLES.analisis` (`veterinaria_responsable`, `admin`), comprobado en la API en todos los endpoints.
**Interruptor**: con `ANALYTICS_DASHBOARD=disabled`, 404 `NO_ENCONTRADO`.
Respuestas con `Cache-Control: no-store`. Campos y reglas en [data-model.md](../data-model.md).

## Endpoints

| Método y ruta                   | Consulta                             | Respuesta     |
| ------------------------------- | ------------------------------------ | ------------- |
| `GET /api/analisis/actividad`   | periodo + todos los filtros          | `Actividad`   |
| `GET /api/analisis/movimientos` | periodo + `medicamento`              | `Movimientos` |
| `GET /api/analisis/localidades` | solo periodo                         | `Localidades` |
| `GET /api/analisis/descarga`    | `bloque` + la consulta de ese bloque | XLSX          |

| Parámetro                             | Regla                                              |
| ------------------------------------- | -------------------------------------------------- |
| `desde`, `hasta`                      | `IsoDate`, obligatorios, incluidos                 |
| `medicamento`                         | código nacional o huella (sin código)              |
| `especie`                             | huella de 16 hexadecimales                         |
| `localidadCliente`, `localidadCentro` | huella de 16 hexadecimales; sin ningún otro filtro |
| `tipo`                                | `receta`, `presencial`, `online`                   |
| `bloque`                              | uno de la tabla de descargas                       |

Un parámetro no admitido por el endpoint se rechaza con 400: así no se ignora en silencio un filtro. La web no lo envía y
muestra que ese filtro no afecta al bloque.

Todas las respuestas incluyen `generadoAt`.

## Descargas

Cada `bloque` sale de una sola consulta y admite exactamente sus filtros.

| Consulta      | `bloque`                                                                                |
| ------------- | --------------------------------------------------------------------------------------- |
| `actividad`   | `resumen-actividad`, `evolucion-actividad`, `recetados`, `dispensados`, `especies`      |
| `movimientos` | `resumen-movimientos`, `evolucion-movimientos`, `movimientos`, `proveedores`, `motivos` |
| `localidades` | `localidades-clientes`, `localidades-centros`                                           |

- `resumen-actividad`: recetas y envases dispensados (actual y anterior), entregas fraccionadas, salidas sin envases
  contables, y porcentajes de sustitución y de antibióticos con las que faltan por clasificar.
- `resumen-movimientos`: envases recibidos y retirados (actual y anterior).

## Ejemplo: localidades

```json
{
  "generadoAt": "2026-12-22T09:00:00.000Z",
  "meses": { "desde": "2026-10-01", "hasta": "2026-11-30" },
  "clientes": {
    "filas": [{ "nombre": "Alcobendas", "valor": 40, "porcentaje": 100 }],
    "otras": null,
    "ocultas": true,
    "cobertura": null
  },
  "centros": {
    "filas": [{ "nombre": "Madrid", "valor": 35, "porcentaje": 100 }],
    "otras": null,
    "ocultas": false,
    "cobertura": 92.1
  },
  "opciones": {
    "clientes": [{ "clave": "a1b2c3d4e5f60718", "nombre": "Alcobendas" }],
    "centros": [{ "clave": "b1b2c3d4e5f60718", "nombre": "Madrid" }]
  }
}
```

## Oposición de un cliente (FR-033)

`POST /api/analisis/oposiciones` y `POST /api/analisis/oposiciones/retirar`, con los datos en el cuerpo, nunca en la dirección:
`{ "nombre": "…", "telefono": "…", "dni": "…" | null }`. La primera responde `{ "entregas": 3 }`, las que dejan de contar; la segunda, 204, o 404 si
no había oposición. Auditoría: `registrar_oposicion_estadisticas` y `retirar_oposicion_estadisticas`, sin datos de la persona.

## Errores

| Caso                                                 | Resultado                                         |
| ---------------------------------------------------- | ------------------------------------------------- |
| Fechas, filtros o bloque no válidos                  | 400 `VALIDACION`                                  |
| Filtro de localidad sin mes completo o sin el mínimo | 400 `VALIDACION`, con su explicación y sin cifras |
| Sin sesión / sin rol                                 | 401 `NO_AUTORIZADO` / 403 `PROHIBIDO`             |
| Interruptor apagado                                  | 404 `NO_ENCONTRADO`                               |

## Garantías

- Los esquemas de respuesta son cerrados: ningún campo del titular, animal, explotación, número de receta, empleado,
  teléfono, correo o dirección, ni nombre, número de colegiado o centro de quien receta.
- Ningún mensaje de error ni traza contiene la dirección analizada.
- La descarga usa la misma respuesta que la pantalla, con las mismas localidades ocultas, y registra `exportar_analisis`
  con actor, bloque, periodo y claves de filtro. Si la auditoría falla, no se descarga.
- No llama a CIMAVet ni a Siweb360.
- `GET /api/registros/*` no cambia.
