# Contract: API de consulta del DNI

Errores con el formato de siempre: `{ error: { code, mensaje, detalles } }`. Todas las respuestas con DNI llevan
`Cache-Control: no-store`. Campos y reglas en [data-model.md](../data-model.md).

| Ruta | Quién |
| --- | --- |
| `GET /api/registros/dni/motivos` | administración |
| `POST /api/registros/dni/consulta` | administración + doble factor |
| `POST /api/registros/dni/exportacion/vista-previa` | administración + doble factor |
| `POST /api/registros/dni/exportacion` | administración + doble factor |
| `GET /api/registros/dni/consultas` | administración y veterinaria responsable |

En las tres rutas `POST`, la falta de rol o de doble factor responde 403 `PROHIBIDO` y deja un apunte `dni_denegado`. El
mensaje distingue los dos casos. Se comprueba antes que el cuerpo: un cuerpo mal formado sin permiso también es 403.

## `GET /api/registros/dni/motivos`

`{ version, motivos: [{ codigo, texto, exigeExplicacion }] }`

## `POST /api/registros/dni/consulta`

Cuerpo: `{ salidaId, motivo, referencia, destinatario, explicacion? }`. `salidaId` es el id de una dispensación o de una
salida importada.

200: `{ propietario: string | null, retira: string | null }`, con el DNI completo.

| Caso | Respuesta |
| --- | --- |
| Falta o sobra longitud en un campo, motivo desconocido, explicación que falta | 400 `VALIDACION` con el campo |
| Un texto contiene un DNI o NIE | 400 `VALIDACION` con el campo; el mensaje no repite el texto |
| La salida no existe o se eliminó por el plazo de 5 años | 404 `NO_ENCONTRADO`, con un mensaje que explica el plazo |
| La salida no tiene DNI | 422 `DNI_NO_CONSTA` |
| El dato guardado no se puede descifrar | 422 `DNI_ILEGIBLE` |

Solo el 200 deja apunte `dni_consulta`.

## `POST /api/registros/dni/exportacion/vista-previa`

Cuerpo: `{ desde, hasta, cn?, lote? }`. 200: `{ salidas, dnis }`. No entrega ningún dato personal ni deja apunte.

## `POST /api/registros/dni/exportacion`

Cuerpo: filtros + justificación + `formato` (`xlsx` o `csv`).

200: fichero con las columnas de «Todas las salidas» con datos del propietario y, al final, `DNI DE QUIEN RETIRA`. El DNI
va completo. Las salidas sin DNI llevan la celda vacía. La app no guarda copia.

Sin ningún DNI que exportar: 422 `DNI_NO_CONSTA`, sin fichero ni apunte. Si el DNI de una salida que cumple los filtros no se
puede leer, 422 `DNI_ILEGIBLE` en la exportación y en la vista previa, también sin fichero ni apunte.

## `GET /api/registros/dni/consultas?desde&hasta`

`{ consultas: [{ at, actor, nombre, resultado, tipo, motivo, motivoTexto, motivoVersion, referencia, destinatario, explicacion,
alcance, numDni }] }`, de la más reciente a la más antigua.

- `actor`: id de la persona. `nombre`: su nombre actual o, si no consta, el id.
- `resultado`: `concedida` o `denegada`. `tipo`: `consulta` o `exportacion`.
- `alcance`: `{ salidaId }` o `{ desde, hasta, cn, lote, numSalidas }`.
- Los apuntes antiguos `exportar_dni_completo` salen como exportación concedida, con motivo y referencia nulos.

## Cambios en rutas existentes

- Registros de salidas: un dato del propietario que no se puede leer sale como «no se puede leer»; el resto carga igual.
- Registros de salidas: un DNI escrito en el nombre, el móvil o la dirección del propietario sale como `****`. Solo la
  exportación controlada lo da completo.
- Registros de salidas y bajas, y reporte semanal: un DNI o NIE escrito en un motivo, una nota o el lugar del papel sale
  como `****`. El texto guardado no cambia.
- Lo mismo en el albarán de retirada (`GET /api/retiradas/:id`), importaciones, exclusiones de sustitución, pedidos,
  recepciones descartadas, detalle de una sustitución, movimientos de Siweb360 justificados y envíos cerrados a mano.
- `GET /api/registros/salidas`: desaparece `dniCompleto`. El DNI sale siempre enmascarado.
- `GET /api/registros/salidas` y `/todas-salidas` en JSON, para administración: cada tabla lleva
  `salidasConDni: (string | null)[]`, paralelo a `filas`. CSV y XLSX no cambian.
- `GET /api/recetas/:id`: DNI enmascarado desde la primera dispensación en toda la ficha, también si quedó escrito en otro
  campo (`****`). Al guardar, un texto que vuelve tapado y sin tocar conserva el guardado.
- `PUT /api/recetas/:id/confirmacion` y `/registro`: aceptan la máscara sin tocar y conservan el DNI guardado; otra cosa
  con `*` es 422 `DNI_INVALIDO`.
- `POST /api/dispensaciones`: `propietario.tipoDocumento` y `tipoDocumentoRetira` opcionales (`DNI`, `NIE`, `OTRO`). Sin
  indicar, se exige un DNI o NIE válido.
