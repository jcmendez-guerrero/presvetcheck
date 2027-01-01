# Data Model: DNI visible al introducir los datos y enmascarado después

Sin tablas, columnas ni migraciones. Se usan tres datos que `receta` ya tiene:

| Dato                            | Significado                                    |
| ------------------------------- | ---------------------------------------------- |
| `primeraDispensacionAt`         | Primera entrega; no se borra al anular         |
| `confirmacion.registroDiferido` | Los datos del registro se dejaron para después |
| `registroCompletadoAt`          | Cuándo se completaron                          |

## Qué enseña la ficha

| Dispensada | `registroDiferido` | `registroCompletadoAt` | DNI en la ficha       |
| ---------- | ------------------ | ---------------------- | --------------------- |
| No         | cualquiera         | —                      | Completo              |
| Sí         | sí                 | nulo                   | **Completo (cambia)** |
| Sí         | sí                 | con fecha              | Enmascarado           |
| Sí         | no                 | cualquiera             | Enmascarado           |

## Transiciones de `registroDiferido` desde la primera dispensación

Valen con cualquier estado de la receta, también si se ha anulado toda la entrega (`primeraDispensacionAt` no es nulo).

| Antes | Petición                 | Después                                 |
| ----- | ------------------------ | --------------------------------------- |
| sí    | borrador (sin comprobar) | sí                                      |
| sí    | confirmada, sí           | sí                                      |
| sí    | confirmada, no           | no: queda cerrado                       |
| no    | cualquiera               | **no (cambia: antes se aceptaba «sí»)** |

El DNI recibido se resuelve como hasta ahora (`resolverDni`): la máscara sin tocar conserva el original, un documento
entero lo sustituye y cualquier otro valor con `*` se rechaza con `DNI_INVALIDO`.
