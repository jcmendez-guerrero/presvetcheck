# Despliegue sobre recursos existentes (np)

Entorno actual (también producción hasta que haga falta escalar). Reutiliza recursos compartidos ya existentes
(entorno de Container Apps, PostgreSQL Flexible con endpoint privado y autenticación Entra, Key Vault, ACR, identidad
gestionada, Document Intelligence y storage) y crea lo nuevo en el grupo del proyecto, en la región del entorno.

**Los nombres reales de recursos, rangos de red, el appId de Entra y los correos no se versionan** (repositorio
público). Están en Confluence ([PreVetCheck › Infraestructura np](https://mundomascotix.atlassian.net/wiki/spaces/CDE/pages/753665)) y en el fichero local `infra/np/main.bicepparam`, ignorado por git:

```bash
cp infra/np/main.bicepparam.example infra/np/main.bicepparam   # y rellenar con los valores de Confluence
```

| Rol | Parámetro | Uso |
| --- | --- | --- |
| Entorno de Container Apps compartido | `entornoId` | App y jobs. La plantilla no lo crea ni lo modifica, y tampoco su red ([ADR-25](../../docs/adr/0025-entorno-de-contenedores-compartido.md)) |
| PostgreSQL Flexible (privado, Entra) | `postgresFqdn`, `baseDatos` | Base `mmx` |
| Key Vault compartido | `rgCompartido`, `keyVaultNombre`, `nombreSecreto*` | Token de Siweb360, clave de cifrado de columnas, secreto de Entra, clave del asistente |
| ACR compartido | `acrNombre`, `acrServidor` | Imagen `mmx-recetas:<sha>` |
| Identidad de la app | `identidadAppNombre` | App y jobs (rol `mmx_app` en PostgreSQL) |
| Document Intelligence + storage | `docIntelNombre`, `storageNombre` | Recetas y albaranes; contenedores `recetas` (inmutable 5 años), `reportes`, `albaranes` |

Nuevo: identidad de migraciones (`identidadMigrNombre`, dueña de las tablas), Log Analytics, Application
Insights, grupo de alertas y presupuesto (`azu-<tipo>-<sufijo>-01`), app (`appNombre`) y jobs
`azu-caj-<job>-<jobSufijo>` (sufijo de 3 caracteres como máximo). Registro de Entra ID con los roles empleado,
veterinaria_responsable y admin.

## Fases

```bash
# 1. Base (identidad de migraciones, monitorización, storage, permisos)
az deployment group create -g <grupo> -n presvetcheck-base -f infra/np/main.bicep -p infra/np/main.bicepparam
# 2. Container Apps (con la imagen ya en el ACR)
CREAR_APPS=true IMAGEN=<servidor-acr>/mmx-recetas:<sha> ENTRA_CLIENT_ID=<appId> \
  az deployment group create -g <grupo> -n presvetcheck-apps -f infra/np/main.bicep -p infra/np/main.bicepparam
```

Al repetir la fase 2 (por ejemplo, para crear un job nuevo), la plantilla sustituye la configuración de la app: pasa los
valores que ya están activos (`ESCRITURA_STOCK`, `FECHA_CORTE_ENTRADAS`, `ESCRITURA_CONTACTOS`, `dominios`…), porque los
que falten vuelven a su valor por defecto. Revisa antes el resultado de `az deployment group what-if` con los mismos argumentos.

### Cambiar de entorno o mover el dominio

Una app o un job no pueden cambiar de entorno: se despliegan otros con `appNombre` y `jobSufijo` nuevos y `dominios = []`,
se comprueban y después se mueve el dominio. Órdenes, registros DNS y marcha atrás:
[specs/034, quickstart](../../specs/034-shared-container-environment/quickstart.md). Al ser incremental, el despliegue no borra los antiguos.

## Despliegue continuo (CI, job `dev`)

Cada push a `main` importa la imagen de GHCR al ACR como `mmx-recetas:<sha>`, lanza `azu-caj-db-migrate-<sufijo>`,
espera a que termine y actualiza la app y el resto de jobs. Los nombres reales se configuran como **variables** del entorno
`dev` de GitHub (Settings › Environments › dev), con los valores de Confluence:

| Variable | Valor |
| --- | --- |
| `AZURE_RESOURCE_GROUP` | Grupo del proyecto (app y jobs) |
| `ACA_APP` | App que recibe las publicaciones: el `appNombre` desplegado |
| `ACR_NAME` / `ACR_SERVER` | Mismos valores que `acrNombre` / `acrServidor` |
| `ACA_JOB_SUFFIX` | El `jobSufijo` desplegado; si no se define, `np` |

Al cambiar de app, las dos variables `ACA_` se cambian juntas y sin ninguna ejecución de CI en curso.

La identidad federada de GitHub (`AZURE_CLIENT_ID`, sujeto `environment:dev`) necesita permiso para importar en el
ACR (p. ej. `Container Registry Data Importer and Data Reader`) y `Contributor` sobre el grupo del proyecto.

## Preparación de PostgreSQL (una vez, como administrador de Entra)

En `postgres`: `pgaadauth_create_principal` para las dos identidades. En `mmx`: `CREATE EXTENSION pg_trgm`,
rol `mmx_app` (NOLOGIN), `CREATE` en la base y en `public` para la identidad de migraciones, `GRANT mmx_app` a la
identidad de la app (y a la de migraciones con ADMIN OPTION, para que conceda permisos sobre sus tablas). La
extensión `PG_TRGM` debe estar permitida en `azure.extensions`.

## Primera puesta en marcha

1. Antes de la fase 2, permitir que la subred del entorno llegue al storage, que solo admite redes concretas (punto de
    servicio `Microsoft.Storage` y regla de red: [specs/034, quickstart](../../specs/034-shared-container-environment/quickstart.md), apartado 3). Sin esto la app
    arranca, pero no puede abrir ni guardar imágenes.
2. Tras la fase 2, añadir `https://<fqdn>/.auth/login/aad/callback` a las direcciones de redirección del registro de
    Entra, sin quitar las que haya. `<fqdn>` sale en `url`, la salida del despliegue.
3. Job `db-migrate` (migraciones).
4. Job `procedimiento-cargar` con `--version`, `--aprobado-por` y `--texto-b64` (directrices de sustitución):
    en modo POST la app no arranca sin procedimiento vigente.
5. Job `nomenclator-import` (Nomenclátor de CIMAVet).
6. Asignar a cada usuario su rol en la aplicación empresarial de Entra.

## Corregir importaciones con CIMAVet (`azu-caj-import-fix-<jobSufijo>`)

Pone las entradas y salidas importadas con el nombre, el principio activo y la forma de CIMAVet (ADR-14): crea una
importación corregida y anula la original. Las importaciones sin diferencias no se tocan, así que repetirlo no cambia
nada. Por defecto solo informa: se lanza, se revisa el informe en los logs y, si es correcto, se vuelve a desplegar con
`IMPORT_FIX_APPLY=true`, se lanza otra vez y se vuelve a desplegar sin la variable. No uses
`az containerapp job start --args`: sustituye el contenedor y se pierden las variables de entorno.

```bash
az containerapp job start -g <grupo> -n azu-caj-import-fix-<jobSufijo>
```

Correo: `MAILER=console` (los reportes se descargan desde la app); SMTP en una segunda fase.

## Asistente de consultas

`asistente` = `gemini` (la app lee la clave de un secreto del Key Vault que la identidad de la app ya puede leer),
`azure` (`ASISTENTE_ENDPOINT=https://<recurso>.openai.azure.com ASISTENTE_DESPLIEGUE=<despliegue>`) u `off`. El
límite mensual de tokens es `asistenteLimiteTokens` (3.000.000 por defecto). Con un modelo externo, usar solo datos de
prueba hasta que el RAT recoja ese encargado (estado en Confluence; DUDA-29). El aviso del 80 % usa `REPORT_RECIPIENTS`.

## Escritura de entradas de stock en Siweb360 (specs/011)

Por defecto `escrituraStock = off`: la app no escribe nada en Siweb360. Para encenderla:

1. Administración › Prueba de escritura con una variante `TEST-…` creada a mano en Siweb360. Debe salir `ok`, `coherente` e `historialOk`; sin una prueba superada en los últimos 30 días el outbox no envía nada.
2. Desplegar la fase 2 con `ESCRITURA_STOCK=entries_only FECHA_CORTE_ENTRADAS=AAAA-MM-DD`. Si falta la fecha de corte o no tiene ese formato, el despliegue falla.
3. Avisar al personal: desde la fecha de corte no se dan entradas de medicamentos a mano en Siweb360.

Para que la app dé también la salida de las retiradas (specs/018), usar `ESCRITURA_STOCK=entries_and_withdrawals`. La prueba de
escritura debe salir además con `salidaOk`; sin ella las salidas no se envían.

Marcha atrás: desplegar con `ESCRITURA_STOCK=off`; los envíos pendientes se conservan.

## Alta de veterinarios y clínicas en Siweb360 (specs/027)

Apagada por defecto. Con la escritura de stock ya encendida: superar la prueba de contactos de Administración y desplegar
con `ESCRITURA_CONTACTOS=true`. Pasos previos en `specs/027-siweb-vet-providers/quickstart.md` («Activación en el entorno
real»). Marcha atrás: `ESCRITURA_CONTACTOS=false`; lo pendiente se conserva.
