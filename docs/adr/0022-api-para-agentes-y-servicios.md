# ADR-22 · La API de la app, abierta con permiso a agentes de IA y servicios

- **Estado:** propuesta (pendiente de aprobación de JC)
- **Especificación:** `specs/028-api-first-oauth/`
- **Amplía:** [ADR-06](./0006-microsoft-entra-id-con-app-roles.md)

## Contexto

La app tiene una API que solo usa su pantalla. Se quiere que también puedan usarla agentes de IA, en nombre de una
persona, y otros servicios de la empresa en Azure. Hoy la API mira los roles del acceso, pero no **quién** llama: un
servicio con el rol `empleado` pasaría por una persona. Además, el contrato OpenAPI no describe las respuestas y se puede
consultar sin identificarse.

## Decisión

- **Una sola API y un solo emisor.** No se crea una API aparte. Microsoft Entra ID emite todos los accesos; la app solo los
  comprueba.
- **Tres identidades.** Cada petición es de una persona, de un agente en nombre de una persona o de un servicio. Lo que no
  se reconoce se deniega. Un rol de persona asignado a un servicio no le da nada.
- **Cerrado por defecto.** Una ruta que no declara quién puede usarla impide arrancar la app. Los agentes y servicios solo
  llegan a las operaciones de un mapa revisado; el resto, y siempre los actos con efecto legal (dispensar, forzar,
  autorizar, finalizar), son de personas.
- **Sin datos personales para agentes y servicios.** Cada texto del contrato se marca como personal o no, y lo que no esté
  marcado se omite.
- **Alta y baja en la app.** Los permisos de una identidad gestionada pueden tardar unas 24 horas en cambiar en Entra. Por
  eso el alta se guarda en la base de datos y se mira en cada petición. Los identificadores no se versionan: el
  repositorio es público.
- **El contrato manda.** `apps/api/openapi.json` se genera desde las rutas, y las pruebas fallan si no está al día. Un
  cambio incompatible se detecta en CI.

### Cómo se declara un cambio incompatible

1. Si la operación está abierta a agentes o servicios, se mantiene la forma anterior al menos 90 días, con
   `deprecated: true` y la fecha de retirada en `x-sunset`. Solo se salta por seguridad o por obligación legal, y se
   explica en el PR.
2. Se añade el cambio a `apps/api/oasdiff-ignore.txt`, tal como lo escribe la comprobación, y se justifica en el PR.

## Consecuencias

- `/api/docs` y `/api/openapi.json` piden identificarse, también en local.
- Un _id token_ enviado como `Bearer` deja de valer. La app web no lo usa: entra con la sesión de Container Apps.
- **Antes de publicar** la distinción de identidades hay que comprobar en el entorno de pruebas qué datos trae la sesión de
  un navegador. Si trajera algo no previsto, nadie podría entrar.
- El acceso de agentes y servicios sigue cerrado hasta completar la especificación. Activarlo exige revisar antes el
  Registro de Actividades de Tratamiento.

## Alternativas descartadas

- **Servidor OAuth propio:** ya descartado en ADR-06.
- **Alta automática de clientes:** Entra no admite el registro dinámico, y su alternativa está en vista previa.
- **Una API aparte para agentes:** dos contratos que mantener y que acabarían divergiendo.
