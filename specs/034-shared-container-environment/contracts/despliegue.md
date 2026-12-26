# Contract: parámetros y variables del despliegue

## Plantilla `infra/np/main.bicep`

| Parámetro                                              | Cambio     | Regla                                                                 |
| ------------------------------------------------------ | ---------- | --------------------------------------------------------------------- |
| `entornoId`                                            | Nuevo      | ID completo del entorno existente. Obligatorio, sin valor por defecto |
| `appNombre`                                            | Nuevo      | Nombre de la aplicación. Obligatorio                                  |
| `jobSufijo`                                            | Nuevo      | De 1 a 3 caracteres. Obligatorio                                      |
| `dominios`                                             | Se aclara  | El certificado es del entorno indicado. `[]` hasta mover el dominio   |
| `rgRed`, `vnetNombre`, `subredNombre`, `subredPrefijo` | Eliminados | La plantilla ya no gestiona la red                                    |

Garantías:

- No crea ni modifica entornos ni subredes.
- Con `crearApps=false` no crea la aplicación ni las tareas.
- La salida `url` devuelve la dirección propia de la aplicación.

## Variables del entorno `dev` de GitHub

| Variable         | Hasta la ventana   | Desde la ventana |
| ---------------- | ------------------ | ---------------- |
| `ACA_APP`        | Aplicación antigua | `appNombre`      |
| `ACA_JOB_SUFFIX` | Sin definir (`np`) | `jobSufijo`      |
| Las demás        | Sin cambios        | Sin cambios      |

Las dos se cambian juntas y sin ninguna ejecución de CI en curso.
