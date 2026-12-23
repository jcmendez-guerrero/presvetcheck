# Implementation Plan: API como puerta principal, con contrato OpenAPI y acceso OAuth

**Branch**: `claude/quizzical-cannon-08e1a4` | **Date**: 2026-12-22 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/028-api-first-oauth/spec.md`

## Summary

La API que ya usa la pantalla pasa a ser la puerta para agentes de IA y servicios, sin crear otra en paralelo. Entra ID
sigue emitiendo los accesos; la API distingue quién llama, limita qué puede hacer y omite los datos personales.

Enfoque ([research.md](research.md)):

1. **Una función pura** clasifica la identidad en persona, agente o servicio, y deniega lo que no reconoce (R2).
2. **Un mapa** de operaciones abiertas; lo que no está, es de personas (R4). De las 129 actuales se abren 22 para leer y 11
   para escribir ([contracts/acceso.md](contracts/acceso.md)).
3. **Respuestas descritas con zod**, con cada texto marcado como personal o no. El mismo recorrido omite, rechaza y anota
   (R7–R9).
4. **Escritura segura**: clave contra repeticiones y versión contra cambios cruzados (R11).
5. **Baja inmediata** de clientes, porque el alta vive en la app (R3).

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22, pnpm 9

**Primary Dependencies**: Fastify 5, `@fastify/swagger`, `fastify-type-provider-zod` 5.1, zod 4, `jose`, Drizzle; todas ya en
el repo, ninguna nueva. En CI, `oasdiff` como acción fijada por SHA

**Storage**: PostgreSQL 16; migración con 3 tablas y 2 columnas ([data-model.md](data-model.md))

**Testing**: Vitest con PGlite y verificador de accesos inyectado; Testcontainers para guardas y concurrencia; Playwright
para la marca «Preparado por»

**Target Platform**: Azure Container Apps con autenticación integrada, de 0 a 2 réplicas

**Project Type**: monorepo web (`apps/api`, `apps/web`, `apps/worker`, `packages/*`)

**Performance Goals**: menos del 10 % de efecto en el mostrador con un cliente al máximo de su límite (SC-008)

**Constraints**: ninguna persona cambia su forma de entrar; ningún dato personal a clientes; sin identificadores de Entra en
el repositorio; tests sin servicios reales

**Scale/Scope**: una tienda; pocos clientes; 129 operaciones por describir y 4 nuevas

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principio                              | Cómo se cumple                                                                                                                                                                                               | Estado |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| I. Code quality                        | Esquemas zod con tipos inferidos; `DomainError` con códigos nuevos; clasificación y recorrido puros; sin dependencias nuevas                                                                                 | ✅     |
| II. Testing discipline                 | Tabla de casos para la identidad; recorrido de todas las rutas; centinelas personales; Entra simulado                                                                                                        | ✅     |
| III. Security and data protection      | Dispensar, forzar, autorizar y finalizar siguen siendo de personas, comprobado en la API; datos personales omitidos por defecto; rastro de solo inserción; identidad gestionada; `AUTH_MODE=dev` sin cambios | ✅     |
| IV. Maintainability                    | Una variable, documentada en `.env.example`; ADR-22 escrita antes que el código del PR 1; glosario; un PR por bloque                                                                                         | ✅     |
| V. Spanish product                     | Contrato, errores y textos en español; «cliente automático» y «acto reservado» en el glosario                                                                                                                | ✅     |
| Regulatory compliance and traceability | Ninguna petición de cliente escribe stock en Siweb360; decisiones con motivos y `reglaVersion`; autor de cada cambio                                                                                         | ✅     |
| Workflow and quality gates             | `pnpm lint && pnpm typecheck && pnpm test`, `pnpm test:int` y contrato al día en CI                                                                                                                          | ✅     |

Sin violaciones: no hace falta _Complexity Tracking_.

**Re-check tras el diseño (Phase 1)**: ✅. Revisar el código movió dos operaciones: asociar una dispensación a un ticket se
reserva, porque no se puede deshacer, y evaluar una receta no guarda nada cuando la pide un cliente. El registro oficial
de entradas nombra siempre a la persona que finaliza, no al agente que preparó el borrador (R10).

## Project Structure

### Documentation (this feature)

```text
specs/028-api-first-oauth/
├── plan.md              # Este fichero
├── research.md          # Fase 0
├── data-model.md        # Fase 1
├── quickstart.md        # Fase 1
├── contracts/
│   ├── api.md           # Identidad, cabeceras, errores y operaciones nuevas
│   └── acceso.md        # Clasificación de las 129 operaciones
└── tasks.md             # Fase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/
├── shared/src/
│   ├── privacidad.ts                # NUEVO: marcas y recorrido de esquema y valor
│   ├── schemas/respuestas/*.ts      # NUEVO: respuestas por área
│   ├── config.ts                    # API_CLIENTES
│   ├── errors.ts, i18n/errores.es.json   # códigos de contracts/api.md
│   └── ayuda/secciones.ts           # qué significa «Preparado por»
├── db/
│   ├── migrations/0029_api_clientes.sql  # NUEVO (confirmar número)
│   └── src/schema/api.ts            # NUEVO; + version en entradas.ts y recetas.ts
└── reports/src/                     # movimientos con campos a partir de RegistrosService
apps/api/
├── openapi.json                     # regenerado
├── src/app.ts                       # autenticación antes de Swagger; transform del contrato
├── src/acceso.ts                    # NUEVO: mapa de operaciones abiertas
├── src/plugins/auth.ts              # clasificarIdentidad(); roles obligatorios por ruta
├── src/plugins/clientes.ts          # NUEVO: alta, límite, permiso, omisión, apunte, repeticiones
├── src/plugins/errores.ts           # códigos HTTP
├── src/rutas/clientes.ts            # NUEVO: alta y baja
├── src/rutas/{recetas,registros}.ts # GET /api/recetas y GET /api/movimientos
├── src/rutas/*.ts                   # respuestas descritas
├── src/rutas/comun.ts               # autor en ctx()
├── src/servicios/recepciones.ts     # versión, apuntes de líneas, empleado al finalizar
└── test/{contrato,acceso,privacidad,clientes}.test.ts   # NUEVOS
apps/web/src/                        # «Preparado por» en recepción, sustitución y pedidos
apps/worker/src/jobs/retencion.ts    # purga de acceso_api e idempotencia_api
infra/np/main.bicep                  # API_CLIENTES; allowedApplications solo si R12 lo exige
.github/workflows/ci.yml             # contrato al día y cambios incompatibles
docs/adr/0022-api-para-agentes-y-servicios.md            # NUEVO
SPEC.md §7 y §9 · docs/glosario.md · .env.example · AGENTS.md
```

**Structure Decision**: se amplía el monorepo actual. Los esquemas van en `packages/shared`, como pide la constitución, y el
control de acceso en _plugins_ de `apps/api`, junto al de hoy.

## Orden de entrega

Cada PR se puede publicar solo y deja la app funcionando. `API_CLIENTES` sigue en `off` hasta el final.

| PR  | Contenido                                                                                                                                                       | Historia | Depende de                                |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----------------------------------------- |
| 0   | Pruebas en `np` (R12), sin código: la sesión del navegador, antes de publicar el PR 1; otras aplicaciones, antes del PR 4                                       | —        | registro de prueba en Entra               |
| 1   | ADR-22; distinguir identidades, cerrar contrato y documentación, roles obligatorios por ruta, `operationId`, errores y roles en el contrato, comprobación en CI | US1      | 0 (sesión del navegador), para publicarlo |
| 2   | Respuestas y marcas de las operaciones que se abrirán; omisión; `acceso_api`; lecturas de personas anotadas; `no-store`                                         | US1, US2 | 1                                         |
| 3   | Respuestas del resto de operaciones, por áreas                                                                                                                  | US1      | 2                                         |
| 4   | Alta de clientes, límite, lectura, `GET /api/recetas` y `GET /api/movimientos`                                                                                  | US3, US4 | 0, 2                                      |
| 5   | Escritura: repeticiones, versiones, apuntes de líneas y «Preparado por»                                                                                         | US3, US4 | 4, specs/023                              |

El PR 1 conviene cuanto antes aunque no se abra nada: cierra el caso de un servicio con rol de persona. El PR 3 puede ir en
paralelo al 4 y al 5.

## Riesgos

| Riesgo                                                                                   | Qué se hace                                                          |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Describir una respuesta quita un campo que usa la pantalla                               | En test falla en vez de quitarlo (R7); PR 3 por áreas                |
| Container Apps no deja pasar accesos de otras aplicaciones o no los reenvía              | PR 0 antes de construir el PR 4                                      |
| Un texto con datos personales marcado como no personal                                   | Prueba con centinelas y revisión de cada marca `false` en el PR      |
| Un agente sigue instrucciones escondidas en un texto                                     | No recibe textos libres y solo toca borradores a su nombre           |
| specs/023 no se fusiona antes                                                            | El PR 5 espera: sin `contieneDni()` no se admiten textos de clientes |
| La sesión del navegador trae datos que la clasificación no reconoce y nadie puede entrar | Se comprueba en `np` antes de publicar el PR 1                       |

## Antes de activar en producción

Lo decide o lo hace una persona, no el código: revisar el Registro de Actividades de Tratamiento, confirmar 1 año de
conservación de `acceso_api`, registrar en Entra cada agente y servicio, y comprobar que la empresa no alarga la duración
de los accesos.
