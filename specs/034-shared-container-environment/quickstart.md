# Quickstart: comprobar el cambio de entorno y mover el dominio

Los valores entre `<>` están en Confluence y en el fichero local de parámetros. Todas las órdenes de Azure llevan `--subscription <suscripcion>`: la cuenta activa puede ser otra. Las de `gh` usan la cuenta propietaria del repositorio.

## Requisitos

- PR fusionado y publicado por la CI en la aplicación antigua.
- `infra/np/main.bicepparam` con los parámetros de [despliegue.md](./contracts/despliegue.md).
- Opciones activas a mano: escritura de stock, fecha de corte y asistente.

## 1. Plantilla

```bash
az bicep build -f infra/np/main.bicep --stdout > /dev/null
```

Esperado: sin errores ni avisos nuevos.

## 2. Simulación

```bash
CREAR_APPS=true IMAGEN=<imagen-activa> ESCRITURA_STOCK=<activo> FECHA_CORTE_ENTRADAS=<activa> \
  az deployment group what-if --subscription <suscripcion> -g <grupo> -f infra/np/main.bicep -p infra/np/main.bicepparam
```

Esperado: 1 aplicación, su autenticación y 11 tareas por crear; 0 entornos, 0 subredes y 0 borrados. Además, el `what-if` enumera 11 modificaciones de recursos existentes (comprobado el 2026-12-26):

| Recurso                   | Qué muestra                                                     | Motivo                                                       |
| ------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------ |
| 6 asignaciones de permiso | `principalId` cambia a una expresión `reference(…)`             | El `what-if` no resuelve la identidad; el nombre es el mismo |
| Presupuesto               | Formato de la fecha de inicio y falta la de fin                 | La plantilla no fija la fecha de fin, que calcula Azure      |
| 3 contenedores            | Faltan `defaultEncryptionScope` y `denyEncryptionScopeOverride` | Valores por defecto que la plantilla no declara              |
| Application Insights      | Aparecen `Flow_Type` y `Request_Source`                         | Valores por defecto de Azure                                 |

Ninguna viene de este cambio: esa parte de la plantilla no se ha tocado. Cualquier otra modificación se explica antes de seguir. **No se cambia nada en Azure hasta que se apruebe.**

## 3. Acceso al almacén y despliegue

Antes, comprobar que la subred compartida sigue sin puntos de servicio. Si tiene alguno, incluirlo en la orden: la lista se sustituye entera.

```bash
az network vnet subnet update --subscription <suscripcion> -g <grupo-red> --vnet-name <vnet> -n <subred-compartida> --service-endpoints Microsoft.Storage
az storage account network-rule add --subscription <suscripcion> -g <grupo> --account-name <storage> --subnet <id-subred-compartida>
```

Esperado: el almacén admite las dos subredes y sigue denegando el resto.

Después, desplegar con los mismos valores del apartado 2 y `az deployment group create -n presvetcheck-apps`.

## 4. Comprobaciones en la dirección nueva

| Comprobación                                               | Esperado                                                                  | Criterio       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------- | -------------- |
| `/api/health` y `/api/ready`                               | 200                                                                       | SC-001         |
| Abrir la dirección en una ventana privada                  | Pide iniciar sesión y entra con el rol                                    | SC-001         |
| Consultar un registro existente                            | Mismos datos que en la antigua                                            | SC-001         |
| Abrir la imagen de una receta guardada                     | Se ve                                                                     | SC-001, FR-007 |
| Lanzar `cimavet-delta` nueva                               | Termina en `Succeeded` y hay registros                                    | SC-003         |
| Lanzar `weekly-reports` nueva                              | Termina en `Succeeded` y el reporte se descarga desde la aplicación nueva | FR-007         |
| Comparar variables, identidad, escalado, sondas y horarios | Solo las diferencias de [R4](./research.md)                               | SC-002         |
| Abrir el dominio de siempre                                | Sigue en la aplicación antigua                                            | SC-004         |

`weekly-reports` guarda ficheros en el mismo almacén, así que comprueba la escritura. Repite la semana anterior: sustituye esos ficheros por otros recién generados y añade una fila al historial. No se sube una imagen de prueba porque crearía una receta real en un contenedor inmutable durante 5 años.

## 5. Ventana del dominio

La ejecuta la persona responsable, sin actividad ni ejecuciones de CI. Conviene desplegar después de las 19:00 UTC y hacer la ventana antes de las 19:00 UTC del día siguiente, evitando la madrugada del lunes.

**Registros DNS**

| Tipo  | Nombre               | Ahora                              | Después                 |
| ----- | -------------------- | ---------------------------------- | ----------------------- |
| CNAME | `<subdominio>`       | Dirección de la aplicación antigua | `<direccion-app-nueva>` |
| TXT   | `asuid.<subdominio>` | `<verificacion>`                   | Igual: no se toca       |

**Preparación (al menos 4 horas antes)**

1. Bajar el TTL del CNAME a 300 segundos.
2. Comprobar que la imagen es la misma en lo antiguo y lo nuevo. Si no, repetir los apartados 2 y 3 con la imagen activa, sin volver a tocar la red.
3. Añadir el dominio a la aplicación nueva. Si Azure lo rechaza porque sigue en la antigua, repetirlo después del paso 5.

```bash
az containerapp hostname add --subscription <suscripcion> -g <grupo> -n <app-nueva> --hostname <dominio>
```

**Ventana**

4. Guardar la programación de cada tarea antigua y detenerla. Repetir para las 7 programadas y esperar a que no quede ninguna en ejecución.

```bash
az containerapp job update --subscription <suscripcion> -g <grupo> -n azu-caj-<job>-np --cron-expression "0 0 29 2 *"
```

5. Cambiar el CNAME en el proveedor de DNS y esperar a que responda el valor nuevo.

```bash
dig +short CNAME <dominio>
```

6. Emitir y enlazar el certificado. Puede tardar hasta 20 minutos, según avisa la propia orden. Mientras tanto, el dominio muestra un aviso de seguridad a quien ya reciba la dirección nueva. El entorno va con su ID completo porque está en otro grupo de recursos.

```bash
az containerapp hostname bind --subscription <suscripcion> -g <grupo> -n <app-nueva> --hostname <dominio> --environment <id-entorno-compartido> --validation-method CNAME
```

7. Abrir el dominio en una ventana privada: certificado válido, inicio de sesión y una imagen.
8. Cambiar las variables de publicación.

```bash
gh variable set ACA_APP --env dev --body <app-nueva>
```

```bash
gh variable set ACA_JOB_SUFFIX --env dev --body <sufijo-nuevo>
```

9. Anotar en `dominios` del fichero local el dominio y el nombre del certificado nuevo. Si se omite, el siguiente despliegue quita el dominio.
10. Volver a subir el TTL.
11. Avisar al personal: si un móvil emparejado deja de responder, generar otro código QR desde el PC.

**Marcha atrás**: si el certificado no está listo en 30 minutos o falla el paso 7, devolver el CNAME a la dirección antigua, restaurar las programaciones guardadas y las dos variables. La aplicación antigua conserva su dominio y su certificado.

## 6. Antes de borrar lo antiguo

- No borrar el grupo de recursos: contiene la base de datos, el almacén y los registros que usa el entorno compartido.
- No borrar el área de trabajo propia: la usa Application Insights.
- Orden: tareas, aplicación, entorno, regla de red del almacén y subred.
- Quitar del registro de Entra la dirección de la aplicación antigua.
