# Data Model: Mover la aplicación al entorno de contenedores compartido

No hay cambios en la base de datos. Esto describe los recursos que conviven y sus estados.

## Recursos

| Recurso               | Antiguo                     | Nuevo                       | Compartido por los dos |
| --------------------- | --------------------------- | --------------------------- | ---------------------- |
| Entorno               | Propio                      | `entornoId`                 | No                     |
| Aplicación            | `azu-ca-<sufijo>-01`        | `appNombre`                 | No                     |
| Tareas (11)           | `azu-caj-<job>-np`          | `azu-caj-<job>-<jobSufijo>` | No                     |
| Dominio y certificado | Enlazados hasta la ventana  | Desde la ventana            | No                     |
| Identidades           | Aplicación y migraciones    | Las mismas                  | Sí                     |
| Datos y secretos      | PostgreSQL, Blob, Key Vault | Los mismos                  | Sí                     |
| Telemetría            | Application Insights        | La misma                    | Sí                     |

## Validaciones

- `jobSufijo`: de 1 a 3 caracteres y distinto del activo.
- `appNombre`: distinto del activo.
- `dominios`: vacío hasta la ventana; después, con el certificado del entorno compartido.
- Imagen: la misma en lo antiguo y lo nuevo antes de la ventana.

## Estados

| Estado         | Dominio | Publicaciones | Horarios activos | Paso siguiente                         |
| -------------- | ------- | ------------- | ---------------- | -------------------------------------- |
| 1. Inicial     | Antigua | Antigua       | Antiguos         | Despliegue aprobado                    |
| 2. Convivencia | Antigua | Antigua       | Los dos          | Ventana, con las versiones igualadas   |
| 3. Cambiado    | Nueva   | Nueva         | Nuevos           | Confirmación de la persona responsable |
| 4. Retirado    | Nueva   | Nueva         | Nuevos           | Fuera de este trabajo                  |

Marcha atrás: de 3 a 2 y a 1, mientras no se haya borrado nada.
