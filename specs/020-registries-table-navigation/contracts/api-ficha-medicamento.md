# Contract: `GET /api/registros/medicamento/:cn`

Datos de catálogo y movimientos del periodo de un medicamento. Solo lectura.

**Acceso**: `ROLES.lecturaRegistros`, igual que el resto de registros.

## Petición

| Parámetro | Dónde | Regla |
|---|---|---|
| `cn` | ruta | 6 o 7 cifras; se compara por las 6 primeras |
| `desde`, `hasta` | consulta | `IsoDate`, obligatorios, ambos incluidos |

## Respuesta 200

```json
{
  "cn": "570016",
  "desde": "2026-12-01",
  "hasta": "2026-12-18",
  "nombre": "Medicamento de ejemplo 50 mg",
  "catalogo": {
    "nregistro": "1234 ESP",
    "principiosActivos": "amoxicilina",
    "forma": "Comprimido",
    "labtitular": "Laboratorio de ejemplo",
    "receta": true,
    "psicotropo": false,
    "estupefaciente": false,
    "actualizadoAt": "2026-12-17T03:00:00.000Z"
  },
  "lotes": [
    {
      "lote": "L2345",
      "caducidades": ["2027-06-30"],
      "totales": { "entradas": 10, "salidas": 3, "bajas": 1, "altas": 0, "conFracciones": false },
      "movimientos": [
        {
          "fecha": "2026-12-02",
          "tipo": "entrada",
          "unidades": 10,
          "unidadesTexto": null,
          "referencia": "A-1234",
          "importado": false,
          "anulado": false
        }
      ]
    }
  ],
  "totales": { "entradas": 10, "salidas": 3, "bajas": 1, "altas": 0, "conFracciones": false }
}
```

- `catalogo: null` si la presentación no está en la caché (FR-019).
- `lotes: []` si está en el catálogo pero no tiene movimientos en el periodo.

## Errores

| Caso | Resultado |
|---|---|
| `cn` o fechas no válidos | 400 `VALIDACION` |
| Sin sesión o sin rol | 401 / 403, como los demás registros |
| Ni en el catálogo ni con movimientos en el periodo | 404 `NO_ENCONTRADO` |

## Garantías

- Nunca incluye datos del propietario, notas libres ni el empleado. No acepta `incluirPropietario` ni `dniCompleto`.
- No llama a CIMAVet ni a Siweb360.
- Los demás `GET /api/registros/*` no cambian; el diff de `openapi.json` solo añade esta ruta.
