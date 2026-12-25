# Implementation Plan: Informe anual de existencias de medicamentos veterinarios

**Branch**: `030-annual-stock-report` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/030-annual-stock-report/spec.md`

## Summary

Una página «Informe anual» prepara el documento del garante: calcula el balance del año con los registros de la app, guía
la confirmación de existencias por lote y guarda versiones definitivas que no cambian.

Enfoque ([research.md](research.md)):

1. **Cálculo puro en `packages/domain`** sobre los movimientos que ya leen los registros. El balance, el saldo de cada lote
   y el ajuste al 31 de diciembre usan la misma función (R1, R2, R8).
2. **Preparación editable** (una por año, con sus líneas) y **versiones definitivas de solo inserción** con una copia de
   todos sus datos (R9, R10).
3. **Lista de Siweb360 en segundo plano**, solo lectura, que se guarda completa o no se guarda (R6, R7).
4. **Documento en HTML** que se imprime o se guarda en PDF desde el navegador, como el albarán de retirada (R11).
5. **Dos cambios en pantallas actuales**: la devolución de cliente indica la dispensación, y la retirada puede marcarse como
   «devuelto por un cliente» para no contar dos veces (R5).

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22, pnpm 9

**Primary Dependencies**: Fastify + zod, Drizzle ORM, React + TanStack Router/Query; todas ya en el repo, ninguna nueva

**Storage**: PostgreSQL 16. Una migración: 4 tablas nuevas y 2 columnas en tablas actuales

**Testing**: Vitest (`it.each` para el cálculo; API con PGlite; Siweb360 con MSW y fixtures), Testcontainers para permisos,
triggers y consultas, Playwright para el recorrido principal

**Target Platform**: Azure Container Apps (API) y navegador de escritorio y tableta

**Project Type**: monorepo web (`apps/api`, `apps/web`, `packages/*`)

**Performance Goals**: abrir el informe de un año en menos de 3 s con 50.000 movimientos. Traer la lista de Siweb360 no
bloquea la pantalla: a 5 peticiones por segundo, 500 productos con stock son unos 2 minutos

**Constraints**: ninguna escritura en Siweb360 ni en los registros; sin datos de propietarios, veterinarios ni recetas; los
datos reales del establecimiento nunca en el repositorio

**Scale/Scope**: una tienda, un informe al año, cientos de lotes; 1 página con 3 pasos y su vista de impresión

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principio                              | Cómo se cumple                                                                                                                                                          | Estado |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| I. Code quality                        | Cálculo puro y sin reloj en `packages/domain`; esquemas zod en `packages/shared`; errores `DomainError`; años en `Europe/Madrid`; sin dependencias                      | ✅     |
| II. Testing discipline                 | Tablas de casos con todos los escenarios de la spec; errores de Siweb360 (5xx, tiempo agotado, respuesta ilegible); ningún servicio real                                | ✅     |
| III. Security and data protection      | Rol comprobado en la API; consultas sin columnas del titular; definitivos de solo inserción con trigger y permisos; borrado a los 5 años; NIF fuera de logs y auditoría | ✅     |
| IV. Maintainability                    | Reutiliza registros, movimientos y lectura de stock; sin variables nuevas; ADR para las versiones definitivas; dos PR                                                   | ✅     |
| V. Spanish product                     | Textos en español claro; términos nuevos en el glosario                                                                                                                 | ✅     |
| Regulatory compliance and traceability | Sin escrituras en Siweb360; correcciones como versión nueva con motivo; cada versión guarda la versión de los criterios con que se calculó                              | ✅     |
| Workflow and quality gates             | `pnpm lint && pnpm typecheck && pnpm test` y `pnpm test:int`                                                                                                            | ✅     |

Sin violaciones: no hace falta _Complexity Tracking_.

**Re-check tras el diseño (Phase 1)**: ✅. La preparación admite cambios porque es un borrador; lo definitivo es una copia
aparte que no se puede cambiar, y que solo borra la purga de 5 años. Las dos columnas nuevas se rellenan al insertar: no se modifica ninguna fila
existente.

## Project Structure

### Documentation (this feature)

```text
specs/030-annual-stock-report/
├── plan.md              # Este fichero
├── research.md          # Fase 0
├── data-model.md        # Fase 1
├── quickstart.md        # Fase 1
├── contracts/
│   ├── api.md           # Endpoints y errores
│   └── ui.md            # Pantalla, documento y textos
└── tasks.md             # Fase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/
├── shared/src/
│   ├── schemas/informe-anual.ts            # NUEVO
│   ├── schemas/stock-siweb.ts              # datos de la devolución de cliente
│   ├── schemas/retirada.ts                 # + devueltoPorCliente
│   ├── errors.ts, i18n/errores.es.json     # códigos nuevos
│   ├── ayuda/secciones.ts                  # + «Informe anual»
│   └── index.ts
├── domain/
│   ├── src/informe-anual.ts                # NUEVO: criterios y cálculo
│   ├── src/index.ts
│   └── test/informe-anual.test.ts          # NUEVO
├── db/
│   ├── migrations/00NN_informe_anual.sql   # NUEVO (siguiente número libre)
│   ├── src/schema/informe-anual.ts         # NUEVO
│   ├── src/schema/infra.ts, retiradas.ts   # una columna cada uno
│   └── test/postgres.int.test.ts           # + permisos y triggers
├── reports/
│   ├── src/analisis.ts, entradas.ts        # campos nuevos en SalidaAnalisis y Baja
│   ├── src/datos.ts                        # movimientosInformeAnual() y esos campos
│   ├── src/importar.ts                     # columna opcional de retiradas
│   └── test/registros.int.test.ts          # + coincidencia con los registros
└── siweb/
    ├── src/inventario.ts                   # NUEVO: leerInventario()
    ├── src/conciliacion-movimientos.ts     # datos de la devolución de cliente
    └── test/inventario.test.ts             # NUEVO
apps/api/
├── openapi.json                            # regenerado
├── src/app.ts, deps.ts, crear-deps.ts      # rutas y lectura del inventario (real y demo)
├── src/plugins/auth.ts, errores.ts         # ROLES.informeAnual y códigos HTTP
├── src/rutas/operativa.ts                  # dispensaciones para una devolución
├── src/servicios/importaciones.ts          # devueltoPorCliente
├── src/rutas/informe-anual.ts              # NUEVO
├── src/servicios/informe-anual.ts          # NUEVO
├── src/servicios/retiradas.ts              # devueltoPorCliente
└── test/informe-anual.test.ts              # NUEVO
apps/worker/src/jobs/retencion.ts           # borrado a los 5 años
apps/web/
├── src/main.tsx, componentes/sidebar.tsx, componentes/comando-buscar.tsx
├── src/paginas/informe-anual.tsx           # NUEVO: pasos
├── src/componentes/confirmar-existencias.tsx    # NUEVO: paso 2
├── src/componentes/documento-informe-anual.tsx  # NUEVO: documento imprimible
├── src/componentes/movimientos-siweb.tsx       # NUEVO: sale de pendientes.tsx, con la devolución de cliente
├── src/paginas/pendientes.tsx              # usa ese componente
├── src/paginas/retiradas.tsx               # casilla «Lo devolvió un cliente»
└── e2e/informe-anual.spec.ts               # NUEVO
docs/adr/00NN-informe-anual-versiones-definitivas.md  # NUEVO (siguiente número libre)
docs/glosario.md, docs/adr/README.md, SPEC.md (§6 a §9)
```

**Structure Decision**: se sigue la división actual: criterios en `packages/domain`, consultas en `packages/reports`, lectura
de Siweb360 en `packages/siweb`, y permisos, auditoría y transacciones en `apps/api`. No se crea ningún paquete.

## Orden y dependencias

1. **Antes de empezar**: llevar la rama a `origin/main`. El plan usa piezas de `specs/023` y `specs/026` que ya están allí y
   no en esta rama: menú lateral, `salidasAnalisis()`, `dispensacionVigente` y `ROLES.analisis`.
2. ADR, migración, esquemas y cálculo puro con sus tablas de casos.
3. **Primer PR**: US1 y US2 (P1). Incluye devolución de cliente, retirada devuelta, lista de Siweb360, confirmación y documento
   en borrador.
4. **Segundo PR**: US3 (P2). Versiones definitivas y su borrado a los 5 años, existencias iniciales del año siguiente, correcciones y aviso de cambios.

El primer informe firmado necesita los dos PR: hasta el segundo, el documento lleva la marca «Borrador» (FR-026).

**Antes de la primera firma**: enseñar al garante un borrador, porque tiene dos líneas y un apartado que no estaban en su
modelo.

## Riesgos

| Riesgo                                                                     | Respuesta                                                                                                  |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| El informe no coincide con los registros                                   | Mismas consultas y un test de integración que compara las sumas                                            |
| El primer informe parte de 0 y muestra como diferencia lo que ya había     | Es la decisión tomada; la pantalla lo explica y la persona escribe la explicación                          |
| La lista de Siweb360 tarda o se corta                                      | Segundo plano; solo sustituye a la anterior si termina; una ejecución abandonada caduca a los 15 minutos   |
| El stock cambia mientras se confirma                                       | Se compara a 31 de diciembre (R8): una venta normal no obliga a repetir y un cambio sin explicar sí        |
| Devoluciones de cliente confirmadas antes de este cambio, sin dispensación | Cuentan como error de dispensación del mismo año y se avisa de cuántas hay                                 |
| Resto de una caja fraccionada retirado después                             | La retirada no dice de qué caja sale: se avisa si un lote tiene fracciones y retiradas en el mismo informe |
| Otra rama usa el mismo número de migración o de ADR                        | Se asigna al preparar el PR                                                                                |
