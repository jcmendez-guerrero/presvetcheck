# Implementation Plan: Trazabilidad de medicamentos por lote

**Branch**: `022-medicine-lot-traceability` | **Date**: 2026-12-20 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/022-medicine-lot-traceability/spec.md`

## Summary

Una página «Trazabilidad» busca un lote por lo que se sepa de él y enseña su recorrido: de qué proveedor y albarán
entró, a dónde fue cada envase y cuánto queda según los registros. El recorrido se ve como mapa y como lista, se imprime
y se descarga en Excel. Aparte, con motivo y auditoría, da los contactos de las personas que recibieron el lote.

Enfoque ([research.md](research.md)):

1. **Las mismas consultas que los registros**, con un filtro por medicamento: los totales no pueden discrepar (R1, R2).
2. **Función pura `trazarRecorrido()`** que agrupa por lote y calcula saldo y avisos, sobre los tipos de specs/020 (R3–R5).
3. **Búsqueda** en las seis fuentes con una consulta, sin índices ni tablas nuevas (R7).
4. **Mapa en HTML y CSS**, sin librerías, accesible y que se imprime (R9, R10).
5. **Contactos** en un endpoint aparte, auditado antes de responder (R11).

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22, pnpm 9

**Primary Dependencies**: Fastify + zod, Drizzle ORM, ExcelJS, React + TanStack Router/Query; todas ya en el repo,
ninguna nueva

**Storage**: PostgreSQL 16, solo lectura salvo `audit_event`; sin migraciones

**Testing**: Vitest (`it.each` para el cálculo; API con PGlite), Testcontainers para las consultas y el rendimiento,
Playwright para el recorrido principal

**Target Platform**: Azure Container Apps (API) y navegador de escritorio, tableta y móvil

**Project Type**: monorepo web (`apps/api`, `apps/web`, `packages/*`)

**Performance Goals**: percentil 95 de búsquedas y recorridos < 3 s con 5 años de datos (SC-003)

**Constraints**: sin datos del propietario fuera del endpoint de contactos; sin texto buscado en direcciones ni logs; sin
copias guardadas; sin llamadas a Siweb360 ni CIMAVet

**Scale/Scope**: una tienda, unos 50.000 movimientos en 5 años (estimación por confirmar); 1 página, 3 endpoints

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principio                              | Cómo se cumple                                                                                                                                             | Estado |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| I. Code quality                        | Cálculo puro y sin reloj; esquemas zod en `packages/shared` con tipos inferidos; errores `DomainError`; fechas en `Europe/Madrid`; sin dependencias nuevas | ✅     |
| II. Testing discipline                 | Tablas de casos para el cálculo, incluido que los totales igualan a los registros; consultas en PostgreSQL 16 real; sin servicios externos                 | ✅     |
| III. Security and data protection      | Permisos y motivo comprobados en la API; auditoría antes de entregar contactos; DNI y dirección nunca salen; ningún `UPDATE` ni `DELETE`                   | ✅     |
| IV. Maintainability                    | Reutiliza registros, ficha de 020, escaneo, Excel e impresión; sin configuración nueva; dos PR, cada uno con historias completas                           | ✅     |
| V. Spanish product                     | Textos en español claro; «trazabilidad», «recorrido de un lote» y «saldo según los registros» en el glosario                                               | ✅     |
| Regulatory compliance and traceability | Solo consulta; mismos criterios que los registros; no alarga la conservación de 5 años                                                                     | ✅     |
| Workflow and quality gates             | `pnpm lint && pnpm typecheck && pnpm test` y `pnpm test:int`                                                                                               | ✅     |

Sin violaciones: no hace falta _Complexity Tracking_. No hace falta ADR: no hay decisiones de arquitectura nuevas.

**Re-check tras el diseño (Phase 1)**: ✅. No hay tablas nuevas, el motivo de los contactos es una lista cerrada (la
auditoría no puede contener datos personales) y la búsqueda va por POST.

## Project Structure

### Documentation (this feature)

```text
specs/022-medicine-lot-traceability/
├── plan.md              # Este fichero
├── research.md          # Fase 0
├── data-model.md        # Fase 1
├── quickstart.md        # Fase 1
├── contracts/
│   ├── api.md           # Endpoints
│   └── ui.md            # Pantalla, textos y accesibilidad
└── tasks.md             # Fase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/
├── shared/src/
│   ├── text.ts                         # + claveLote (hoy repetida en domain y api)
│   ├── index.ts                        # exporta los esquemas nuevos
│   ├── schemas/trazabilidad.ts         # NUEVO
│   └── ayuda/secciones.ts              # + sección «Trazabilidad»
├── domain/src/
│   └── conciliacion-movimientos.ts     # importa claveLote
└── reports/
    ├── src/datos.ts                    # filtro por medicamento; altas(); buscarLotes(); campos opcionales
    ├── src/salidas.ts, entradas.ts     # campos opcionales de Salida y Baja
    ├── src/ficha.ts                    # (020) exporta totalesDe
    ├── src/trazabilidad.ts             # NUEVO: trazarRecorrido() y tablas del Excel
    ├── src/index.ts                    # exporta trazabilidad
    ├── test/trazabilidad.test.ts       # NUEVO
    ├── test/registros.int.test.ts      # + filtro
    └── test/trazabilidad.int.test.ts   # NUEVO: búsqueda en PostgreSQL 16 y rendimiento
apps/api/
├── openapi.json                        # regenerado
├── src/app.ts                          # registra las rutas
├── src/rutas/trazabilidad.ts           # NUEVO
├── src/servicios/trazabilidad.ts       # NUEVO: resultados, recorrido y contactos
├── src/servicios/retiradas.ts          # importa claveLote
└── test/trazabilidad.test.ts           # NUEVO
apps/web/
├── src/main.tsx                        # ruta /trazabilidad
├── src/componentes/sidebar.tsx         # entrada de menú
├── src/componentes/comando-buscar.tsx  # entrada en el buscador de páginas
├── src/componentes/mapa-lote.tsx       # NUEVO
├── src/paginas/trazabilidad.tsx        # NUEVO
└── e2e/trazabilidad.spec.ts            # NUEVO
SPEC.md                                 # §7, §8 y §9.1: endpoints, pantalla y roles
docs/glosario.md                        # términos nuevos
```

**Structure Decision**: se sigue la división actual: consultas y cálculo de registros en `packages/reports`, permisos y
auditoría en `apps/api`, esquemas en `packages/shared`. No se crea ningún paquete.

## Orden y dependencias

Dos PR: el primero con las historias P1 (búsqueda e informe) y el segundo con las P2 (mapa y contactos).

1. **Antes de empezar**: specs/020 fusionada en `main` y en esta rama.
2. Filtro por medicamento y `trazarRecorrido()`, con sus tests.
3. US1 (búsqueda y recorrido en lista) y US2 (informe): las dos P1. **Primer PR.**
4. US3 (mapa).
5. US4 (contactos). **Segundo PR**, con US3.

**Antes de usar US4 con datos reales**: revisar que el Registro de Actividades de Tratamiento cubre esta consulta. Es
una tarea de la organización, fuera del código.

## Riesgos

| Riesgo                                                                | Respuesta                                                                       |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| El filtro altera los registros oficiales                              | Es opcional; los tests actuales de registros no se tocan y deben seguir pasando |
| `salidas()` lee todas las anulaciones y discrepancias en cada llamada | Se mide con 50.000 movimientos; si no llega a 3 s, se acota por medicamento     |
| La entrada se borró a los 5 años y la salida se conserva              | Aviso `SIN_ENTRADA`; nunca se supone un proveedor                               |
| Contactos impresos junto al informe por error                         | Fuera de la hoja de impresión, con test de extremo a extremo                    |
