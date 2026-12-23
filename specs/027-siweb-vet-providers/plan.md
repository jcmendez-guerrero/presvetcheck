# Implementation Plan: Veterinarios y clínicas como proveedores en Siweb360

**Branch**: `027-siweb-vet-providers` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/027-siweb-vet-providers/spec.md`

## Summary

Al confirmar una receta, la app actualiza su ficha del veterinario y de la clínica sin borrar ni sobrescribir nada, abre
una diferencia si algo se contradice y encola el alta o la actualización de ambos como proveedores en Siweb360. Un
despachador propio los busca, los relaciona o los crea en dos pasos, y anota la relación en las notas solo si no puede
perderse texto ajeno. Un job semanal compara la copia con Siweb360.

Antes de todo eso se corrige el registro de salidas, que hoy lee la clínica de la ficha actual: pasa a leerla de la
confirmación guardada en cada receta. No necesita migración y se entrega por separado.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22, pnpm 9

**Primary Dependencies**: Fastify, zod, Drizzle, React y TanStack. Ninguna nueva.

**Storage**: PostgreSQL 16. Una migración: 4 tablas nuevas y columnas en `veterinario`. `outbox` sin cambios.

**Testing**: Vitest con MSW y fixtures; tablas de casos en `packages/domain`; Testcontainers para migración y retención;
Playwright para el flujo principal.

**Target Platform**: Azure Container Apps (API y jobs) y web de escritorio.

**Project Type**: aplicación web en monorepo.

**Performance Goals**: confirmar una receta no añade ninguna llamada de red. Conciliar 300 contactos, unos 60 segundos.

**Constraints**: máximo 5 lecturas por segundo a Siweb360; escrituras sin reintento automático; sin datos personales en
trazas; apagado por defecto.

**Scale/Scope**: una farmacia, cientos de veterinarios. 1 operación de outbox, 1 job, 11 rutas, 1 pantalla nueva.

**Comprobado**: Siweb360 devuelve `notas` y dirección (R4). Las notas escritas se leen idénticas. Un contacto pasado a proveedor sale en la lista de
proveedores, pero también en la de clientes, porque el `PUT` no cambia `tipos_relacion`. **Por comprobar** en la prueba de
R5: qué tipos deja un alta hecha por la API.

## Constitution Check

_Revisado antes de la investigación y después del diseño: sin incumplimientos._

| Principio                        | Cumple | Cómo                                                                                                            |
| -------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| I. Dominio puro y tipos          | ✅     | Comparación, claves y notas son funciones puras. zod en `packages/shared`. Errores `DomainError`                |
| II. Pruebas                      | ✅     | Sin llamadas reales. Casos 4xx, 5xx, tiempo agotado, campos ausentes, en otra capitalización y nuevos           |
| III. Datos personales            | ✅     | Outbox, auditoría y errores sin valores; búsquedas por `POST`; esquemas de envío cerrados                       |
| III. Reglas fuera de la interfaz | ✅     | `deFicha` se valora en `packages/domain`, con su tabla de casos                                                 |
| III. Solo inserción              | ✅     | No se modifica `dispensacion` ni `audit_event`; el historial se lee de la receta                                |
| IV. Mantenibilidad               | ✅     | `SIWEB_CONTACTS_WRITE` en `.env.example` y `AGENTS.md`; ADR; glosario                                           |
| V. Idioma                        | ✅     | Interfaz y documentos en español                                                                                |
| Escrituras en Siweb360           | ✅     | Por outbox y solo con `SIWEB_STOCK_WRITE_MODE` distinto de `off`, además del interruptor propio. No mueve stock |

## Project Structure

### Documentation (this feature)

```text
specs/027-siweb-vet-providers/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── checklists/requirements.md
├── contracts/
│   ├── api.md
│   └── siweb360-contactos.md
└── tasks.md              # lo crea /speckit-tasks
```

### Source Code (repository root)

```text
packages/domain/src/
├── contactos.ts              # nuevo: claves, comparación por campo, decisión de clínica
└── validacion-receta.ts      # deFicha cuenta como ausente
packages/shared/src/
├── config.ts                 # SIWEB_CONTACTS_WRITE
├── errors.ts, i18n/          # códigos nuevos
├── notas-siweb.ts            # nuevo: leer y escribir el bloque
└── schemas/{receta,contactos}.ts
packages/db/
├── migrations/00NN_contactos_veterinarios.sql
└── src/schema/recetas.ts     # veterinario ampliado, clinica, veterinario_clinica, diferencia, conciliación
packages/siweb/src/
├── client.ts, schemas.ts     # buscar, crear, actualizar
├── contactos.ts              # nuevo: ContactosService (encolar, despachar, conciliar)
├── prueba-contactos.ts       # nuevo
└── outbox.ts                 # excluir la operación nueva
packages/reports/src/
├── datos.ts                  # historial desde la receta
└── semanal.ts                # excluir la operación nueva
apps/api/src/
├── servicios/{recetas,contactos,recepciones}.ts
├── rutas/{contactos,admin,operativa}.ts
└── crear-deps.ts
apps/worker/src/jobs/{contactos,outbox,retencion}.ts
apps/web/src/paginas/{revision,contactos,admin}.tsx
infra/np/main.bicep, infra/modules/containerapps.bicep, infra/README.md, .github/workflows/ci.yml
docs/adr/0021-contactos-proveedor-en-siweb.md, docs/glosario.md, SPEC.md, AGENTS.md, .env.example
fixtures/siweb/doc-contact-*.json
```

**Structure Decision**: se mantiene el monorepo. La lógica de envío vive en `packages/siweb` porque la usan la API y el
worker, como `OutboxService`.

## Entregas

Cada una se puede fusionar y usar por separado.

| PR  | Contenido                                                                                    | Historias           |
| --- | -------------------------------------------------------------------------------------------- | ------------------- |
| 1   | Historial desde la receta y ficha que no se borra. **Sin migración ni Siweb360**             | US1                 |
| 2   | Migración, clínicas y relaciones, diferencias entre recetas, retención                       | US4, sin envío      |
| 3   | Cliente, prueba de contactos, alta y completado, notas, exclusión de distribuidores. Apagado | US2, US3 (Siweb360) |
| 4   | Rellenar el formulario y `deFicha`                                                           | US3 (formulario)    |
| 5   | Conciliación semanal, job e infraestructura                                                  | US5                 |

La US4 va antes que la US2, aunque su prioridad es menor: el alta automática necesita las relaciones y sabe así qué
clínica no debe enviar (R9). La pantalla de revisión empieza en el PR 2 y crece en el 3 y el 5.

## Riesgos

| Riesgo                                                            | Respuesta                                                                                                                                                             |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sin colegio no hay alta, y la revisión no avisa si falta**      | Resaltarlo en la revisión y proponerlo si el número es de un único veterinario conocido. Medir cuántas veces se lee. Si aun así faltan muchos, no se alcanzará SC-003 |
| Siweb360 deja de devolver notas o dirección (no está documentado) | Se detecta en cada lectura y no se toca texto ajeno (R4)                                                                                                              |
| Las altas pueden verse también como clientes en Siweb360          | Comprobarlo en la prueba de R5; si ocurre, avisar en ella y corregir el tipo a mano en Siweb360 (R4)                                                                  |
| Contacto existente escrito de otra forma                          | Puede duplicarse; se fusiona a mano en Siweb360                                                                                                                       |
| Otra rama usa el mismo número de migración                        | Renumerar al fusionar                                                                                                                                                 |
| La 026 cuenta clínicas a partir de texto libre                    | Coordinar: podrá usar `clinica` tras el PR 2                                                                                                                          |

## Complexity Tracking

Sin incumplimientos que justificar.
