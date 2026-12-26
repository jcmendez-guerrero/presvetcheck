# Implementation Plan: Mover la aplicación al entorno de contenedores compartido

**Branch**: `034-shared-container-environment` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/034-shared-container-environment/spec.md`

## Summary

La plantilla de `infra/np` deja de crear el entorno y la subred, y recibe el ID de un entorno existente. Dos parámetros más dan nombre a la aplicación y a las tareas, para crear las nuevas junto a las antiguas. Antes de desplegar se abre el almacén a la subred compartida. Se comprueba todo en la dirección propia del entorno. El dominio, las publicaciones y los horarios cambian juntos en la ventana que elija la persona responsable.

No cambia el código de la aplicación.

## Technical Context

**Language/Version**: Bicep (CLI 0.48), YAML de GitHub Actions, Markdown

**Primary Dependencies**: Azure CLI con la extensión `containerapp`. Ninguna dependencia nueva en el proyecto

**Storage**: PostgreSQL y Blob existentes. Sin migraciones propias

**Testing**: compilar la plantilla, `what-if`, comparar la configuración activa y comprobar a mano (quickstart). `pnpm lint && pnpm typecheck && pnpm test`

**Target Platform**: Azure Container Apps (Consumo), entorno compartido en North Europe

**Project Type**: infraestructura de una aplicación web en monorepo

**Performance Goals**: los actuales; no cambian recursos ni escalado

**Constraints**: repositorio público sin nombres reales; nombres de tareas de 32 caracteres como máximo; nada antiguo se borra; `what-if` aprobado antes de desplegar

**Scale/Scope**: 1 aplicación, 11 tareas, 1 plantilla, 1 módulo eliminado, 1 regla de red

## Constitution Check

_Revisado antes de la investigación y después del diseño: sin incumplimientos._

| Principio              | Cumple | Cómo                                                                                                       |
| ---------------------- | ------ | ---------------------------------------------------------------------------------------------------------- |
| I. Calidad de código   | ✅     | No se toca `packages/domain` ni código TypeScript                                                          |
| II. Pruebas            | ✅     | Las tres órdenes de verificación en verde. Ninguna prueba automática llama a Azure                         |
| III. Seguridad y datos | ✅     | Identidad gestionada y secretos por referencia, como hoy. El almacén sigue cerrado salvo a redes concretas |
| III. Solo inserción    | ✅     | No se modifican registros                                                                                  |
| IV. Mantenibilidad     | ✅     | Parámetros documentados, ADR-25 y un solo PR                                                               |
| V. Idioma              | ✅     | Documentación y comentarios en español                                                                     |
| Escrituras en Siweb360 | ✅     | Se conserva el modo activo. Cada operación del outbox la toma una sola tarea                               |

## Project Structure

### Documentation (this feature)

```text
specs/034-shared-container-environment/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── checklists/requirements.md
├── contracts/despliegue.md
└── tasks.md              # lo crea /speckit-tasks
```

### Source Code (repository root)

```text
infra/np/
├── main.bicep                  # entornoId, appNombre, jobSufijo; sin entorno ni subred
├── main.bicepparam.example     # mismos parámetros, con marcadores
├── README.md                   # nombres, variables, fases y primera puesta en marcha
└── modules/subred.bicep        # se elimina
.github/workflows/ci.yml        # solo el comentario de las variables y el texto del aviso
docs/adr/0025-entorno-de-contenedores-compartido.md   # nuevo, y su línea en README.md
SPEC.md                         # §10.1: el entorno np es compartido
```

Fuera del repositorio: `infra/np/main.bicepparam` (local, ignorado), la red del almacén, el registro de Entra, las variables de GitHub, el DNS y Confluence.

**Structure Decision**: se modifica la plantilla existente. `infra/main.bicep` (dev/prod) no se toca.

## Orden de entrega

1. PR con la plantilla y la documentación. Al fusionarlo, la CI publica en la aplicación **antigua**.
2. Con esa publicación en verde, hacer el `what-if` y pedir aprobación.
3. Con la aprobación, abrir el almacén, desplegar lo nuevo con la **misma imagen** que tenga lo antiguo, y comprobar.
4. Ventana del dominio, a cargo de la persona responsable.
5. Borrado de lo antiguo, también a su cargo y fuera de este trabajo.

Fusionar primero evita que lo nuevo nazca con una versión anterior ([R7](./research.md)).

## Complexity Tracking

Sin incumplimientos que justificar.
