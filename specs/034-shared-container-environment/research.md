# Research: Mover la aplicación al entorno de contenedores compartido

Comprobado en Azure en modo lectura el 2026-12-26, salvo donde se indica otra fuente.

## R1. Entorno existente como parámetro

- **Decision**: `entornoId` obligatorio y sin valor por defecto. Se quitan el recurso `cae`, el módulo `subred` y los parámetros `rgRed`, `vnetNombre`, `subredNombre` y `subredPrefijo`.
- **Rationale**: es el cambio más pequeño. El despliegue es incremental: lo que sale de la plantilla no se borra en Azure.
- **Alternatives considered**: hacer opcional la creación del entorno. Descartado: conserva justo lo que se quiere eliminar.

## R2. Nombres nuevos

- **Decision**: parámetros `appNombre` y `jobSufijo` (3 caracteres como máximo). Los nombres de las tareas siguen siendo `azu-caj-<job>-<jobSufijo>`.
- **Rationale**: el nombre de tarea más largo deja 3 caracteres para el sufijo dentro del límite de 32. La CI ya compone los nombres con `ACA_JOB_SUFFIX`, así que no cambia su lógica.
- **Alternatives considered**: cambiar `sufijo`. Descartado: también da nombre a la monitorización y al presupuesto, y los duplicaría.

## R3. Acceso al almacén

- **Decision**: habilitar el punto de servicio `Microsoft.Storage` en la subred compartida y añadir la subred a las reglas del almacén. Son dos órdenes documentadas, no Bicep.
- **Rationale**: decisión de la persona responsable. Las reglas de red del almacén ya se gestionan fuera de la plantilla, y declarar la subred compartida desde aquí permitiría que este proyecto la sobrescribiera.
- **Comprobado**: la subred no tiene puntos de servicio, en el entorno compartido no hay aplicaciones todavía y ningún otro almacén restringido depende de una IP.
- **Pendiente**: volver a comprobarlo justo antes, por si se ha desplegado otra aplicación. La documentación consultada no dice si el cambio corta conexiones abiertas.
- **Alternatives considered**: punto de conexión privado, descartado por la persona responsable.

## R4. Configuración activa frente a la plantilla

- **Decision**: desplegar con los valores activos y comparar todo antes y después. Solo se aceptan estas diferencias:

| Diferencia                                        | Efecto                                                           |
| ------------------------------------------------- | ---------------------------------------------------------------- |
| `SIWEB_CONTACTS_WRITE=false` se añade donde falta | Ninguno: es el valor por defecto                                 |
| `ANALYTICS_DASHBOARD=enabled` en todas las tareas | Ninguno esperado: el panel es de la aplicación, no de las tareas |
| Nombre, entorno, dirección y dominios             | Los previstos                                                    |

- **Rationale**: el fichero local está atrasado. Sin `ESCRITURA_STOCK` y `FECHA_CORTE_ENTRADAS`, la escritura de entradas se apagaría.

## R5. Inicio de sesión

- **Decision**: añadir `https://<dirección-nueva>/.auth/login/aad/callback` al registro de Entra, conservando las dos direcciones actuales.
- **Rationale**: Entra rechaza las direcciones no registradas. La del dominio propio ya está y sirve tras el cambio.
- **Precaución**: la orden de actualización sustituye la lista completa. Hay que pasar las tres.

## R6. Dominio y certificado

- **Decision**: certificado gestionado con validación `CNAME`, el método documentado para subdominios.
- **Fuente**: [Microsoft Learn, certificados gestionados](https://learn.microsoft.com/azure/container-apps/custom-domains-managed-certificates). El CNAME debe apuntar directamente a la aplicación, la emisión tarda varios minutos (la CLI avisa de hasta 20) y, si hay registros CAA, deben admitir a DigiCert.
- **Comprobado**: no hay registros CAA. El TXT `asuid` ya vale, porque los dos entornos comparten el identificador de verificación. El TTL del CNAME ronda las 4 horas.
- **Consecuencia**: hay una interrupción desde que cambia el CNAME hasta que se emite el certificado. Se reduce bajando antes el TTL y eligiendo una hora sin actividad.
- **No confirmado**: si el dominio se puede añadir a la aplicación nueva mientras sigue en la antigua. El procedimiento lo intenta antes de la ventana y, si se rechaza, lo repite dentro.
- **Alternatives considered**: validación `TXT`, que la CLI admite y quizá permita emitir el certificado antes. La página consultada no la documenta, así que no se toma como base. Un certificado propio evitaría la interrupción, pero obliga a renovarlo a mano.

## R7. Versión durante la convivencia

- **Decision**: fusionar primero el PR, esperar a que la CI publique en lo antiguo y desplegar lo nuevo con esa imagen. Repetir la comparación antes de la ventana.
- **Rationale**: `main` contiene una migración (`0033`) aún sin publicar. La última ejecución de CI falló en una prueba de rendimiento (3,6 s frente a un límite de 3 s) y se saltó el despliegue.
- **Riesgo**: si la prueba vuelve a fallar, no hay publicación. Se relanza la CI; el límite no se toca en este trabajo.

## R8. Detener los horarios antiguos

- **Decision**: en la ventana, cambiar su programación a `0 0 29 2 *` (29 de febrero; el próximo es en 2028) y guardar antes la original.
- **Rationale**: la documentación consultada no describe cómo suspender una tarea. La CLI sí permite cambiar la programación, y es reversible sin borrar nada.
- **Alternatives considered**: borrar las tareas (prohibido) o pasarlas a manuales (la orden no permite cambiar el tipo).

## R9. Registros técnicos

- **Decision**: aceptar el destino del entorno compartido. Application Insights no cambia.
- **Consecuencia**: el área de trabajo propia sigue siendo necesaria para Application Insights y no se puede borrar con el entorno. La compartida no tiene límite diario de volumen.
