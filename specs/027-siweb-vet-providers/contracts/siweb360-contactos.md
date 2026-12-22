# Contract: contactos de Siweb360

Fuente: `docs/ref/siweb360-openapi.json` 1.3.0. Las lecturas se reintentan; las escrituras, nunca.

| Método del cliente               | Llamada                       | Notas                                                                    |
| -------------------------------- | ----------------------------- | ------------------------------------------------------------------------ |
| `buscarContactos(texto, limite)` | `GET contacts?search=&limit=` | Nombre o correo. No busca por CIF ni colegiado. Devuelve también `total` |
| `contacto(id)` (existente)       | `GET contacts/{id}`           | Se amplía con campos **opcionales** (ausente ≠ vacío)                    |
| `crearContacto(body)`            | `POST contacts`               | Obligatorios `nombre` y `email`; `tipo: cliente`                         |
| `actualizarContacto(id, body)`   | `PUT contacts/{id}`           | Solo modifica lo enviado                                                 |

## Diferencias de nombres entre llamadas

| Dato          | `POST`              | `PUT`                              | `GET` detalle                               |
| ------------- | ------------------- | ---------------------------------- | ------------------------------------------- |
| Nombre        | `nombre`            | `nombre`                           | `nombre_empresa`                            |
| Correo        | `email`             | `email`                            | `email_general`                             |
| Teléfono      | `telefono`          | `telefono`                         | `telefono_principal`                        |
| Código postal | `cp`                | `codigo_postal`                    | `codigo_postal` ¹                           |
| Dirección     | `direccion`         | `direccion`                        | `direccion` ¹                               |
| Provincia     | no admite           | `provincia`                        | `provincia`                                 |
| Tipo          | `cliente` \| `lead` | `Cliente` \| `Proveedor` \| `Lead` | `tipo_relacion`; `tipos_relacion` (lista) ¹ |
| Notas         | no admite           | `notas`                            | `notas` ¹                                   |

¹ No documentado; comprobado el 2026-12-22. La lista devuelve también `cif`, dirección y notas. El detalle trae además
`archived_at`. Un campo ausente se trata como «no legible». El `PUT` de `tipo` cambia `tipo_relacion`, no `tipos_relacion`:
se lee siempre `tipo_relacion`.

## Reglas de escritura

- Alta: `POST` → guardar identificador → `PUT` con `tipo: Proveedor`, `provincia` y `notas`.
- Existente: `GET` justo antes; `PUT` solo con los huecos y los campos de `sobrescribir`. Sin cambios, no se llama.
- Nunca se envía `tipo` a un contacto preexistente, ni cadenas vacías, ni `null`.
- Sin correo real: `col.<número>@sin-mail.mundo-mascotix.es` o `clinica.<id>@sin-mail.mundo-mascotix.es` (caracteres no
  válidos sustituidos por `-`).
- Los esquemas de envío son cerrados: un campo no previsto (titular, animal, receta) es un error antes de salir.

## Bloque en las notas

```text
Texto escrito por otras personas (se conserva tal cual)

---PRESVET---
{"version":1,"tipo":"veterinario","numColegiado":"28/0001","colegio":"Madrid","clinicas":[{"id":1201,"nombre":"Clínica de Prueba"}]}
---FIN PRESVET---
```

En una clínica: `{"version":1,"tipo":"clinica","veterinarios":[{"id":1200,"nombre":"…","numColegiado":"…"}]}`. `id` es el
del contacto de Siweb360, o `null` si aún no lo tiene. Solo incluye relaciones vigentes.

- `leerNotas(texto)` → `{ ajeno, bloque | null, motivo? }`. Nunca lanza un error.
- `escribirNotas(texto, bloque)` conserva `ajeno` carácter a carácter, antes y después del bloque.
- Con JSON dañado, versión desconocida, más de un bloque o sin cierre no se escribe y se avisa.
- **Contacto compartido** por un veterinario y su clínica: un único bloque con `"tipo":"veterinario_y_clinica"` y los
  campos de ambos (`numColegiado`, `colegio`, `clinicas`, `veterinarios`). Se genera igual desde cualquiera de las dos
  fichas, así una no borra lo de la otra.
