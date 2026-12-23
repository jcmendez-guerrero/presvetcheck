# Documentación de referencia

| Fichero | Origen |
| --- | --- |
| `CIMAVet_REST_API.md` / `.pdf` | Especificación v1.4 de la API REST de CIMAVet |
| `cimavet-respuestas.md` | Forma observada de las respuestas reales de CIMAVet |
| `cimavet-openapi.yaml` | OpenAPI 3.1 (no oficial) de la API REST de CIMAVet: v1.4 corregida con las respuestas reales (25/10/2026), para usarla desde otros sistemas |
| `siweb360-openapi.json` | OpenAPI de la API pública de Siweb360 (aportada por JC, 1.3.0). Las rutas `inventory/variants/{id}/barcodes` (GET y POST) se transcribieron el 19/12/2026 de <https://sygna.es/developers> (Inventario) |
| `guia-receta-veterinaria.md` | Guía práctica de medicamentos veterinarios en la oficina de farmacia (Anexo A) |

### Contactos de Siweb360: campos observados y no documentados
Vistos el 22/12/2026 en un contacto de prueba. Pueden cambiar sin aviso, así que la app distingue un campo ausente (no se
puede comparar) de uno vacío (specs/027, R4).

| Campo | Dónde aparece | Observación |
| --- | --- | --- |
| `notas`, `direccion`, `codigo_postal` | `GET contacts` y `GET contacts/{id}` | Las notas se leen idénticas a como se escriben y se vacían con `""` |
| `cif`, `ciudad`, `provincia` | También en la lista | La documentación solo los recoge en el detalle |
| `tipos_relacion` | Solo detalle | Lista. `PUT` con `tipo` cambia `tipo_relacion`, pero no este campo |
| `archived_at` | Solo detalle | — |

## Datos de la AEMPS que no se versionan
Igual que los XML del Nomenclátor (`pnpm nomenclator:fetch`), estos ficheros se descargan cuando hacen falta:

- **Árbol de medicamentos veterinarios** (`*_Arbol_Medicamentos_VET.xlsx`, ~40 MB): enlazado desde
  <https://cimavet.aemps.es/cimavet/publico/nomenclator.html>. La app no lo usa.
  ```bash
  curl -A "Mozilla/5.0" -o /tmp/arbol.zip https://listadomedicamentos.aemps.gob.es/Arbol_Medicamentos_VET.zip
  ```
