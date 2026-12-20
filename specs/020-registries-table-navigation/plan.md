# Implementation Plan: Tabla de registros navegable

**Branch**: `020-registries-table-navigation` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/020-registries-table-navigation/spec.md`

## Summary

La tabla de **Registros y reportes** pasa a tener buscador general, filtro y orden por columna, «Copiar fila» y
«Ver medicamento».

- **Filtrar, ordenar y copiar** se hacen en el navegador sobre las filas que la API ya devuelve. Los seis
  `GET /api/registros/*` y las exportaciones no cambian.
- **La ficha del medicamento** necesita un endpoint nuevo de solo lectura,
  `GET /api/registros/medicamento/:cn`, que reutiliza las consultas de `RegistrosService` y la caché de CIMAVet.

No hay migraciones, dependencias, variables de entorno ni llamadas a servicios externos nuevas.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: Fastify + zod, Drizzle (API); React 19, TanStack Query, Tailwind, lucide-react (web). Nada nuevo.

**Storage**: PostgreSQL 16, solo lectura de tablas existentes. Sin migraciones.

**Testing**: Vitest (funciones puras, API con `apps/api/test/entorno`, render con `renderToString`) y Playwright con
`page.route` para la interacción (la web no tiene jsdom ni Testing Library).

**Target Platform**: navegador de escritorio y tableta de la farmacia; API en Azure Container Apps.

**Project Type**: aplicación web (monorepo `apps/*` + `packages/*`).

**Performance Goals**: filtrar u ordenar 5.000 filas en < 1 s (SC-002).

**Constraints**: la ficha no devuelve nunca datos del propietario; fechas de negocio en Europe/Madrid; castellano claro.

**Scale/Scope**: 1 pantalla, 1 endpoint. Hasta 36 columnas por tabla (plantilla A con propietario e internas).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principio | Cumple | Cómo |
|---|---|---|
| I. Calidad | ✅ | Respuesta de la ficha con esquema zod en `packages/shared` y tipos inferidos. Errores con `DomainError`. Ninguna regla legal nueva: la ficha suma movimientos, no decide nada. |
| II. Pruebas | ✅ | Tablas de casos para filtro, orden, copia y agrupación por lote; API con entorno de pruebas; Playwright para la interacción. Sin servicios reales. |
| III. Datos personales | ✅ | La ficha llama a `salidas` con `incluirPropietario: false` y su esquema no tiene campos del propietario ni notas libres. La copia usa las celdas ya visibles (DNI enmascarado). Nada se escribe en trazas. Mismo rol `lecturaRegistros`, comprobado en la API. |
| III. Solo inserción | ✅ | Solo lectura. |
| IV. Mantenibilidad | ✅ | Sin dependencias ni variables nuevas. `docs/glosario.md`, ayuda y `openapi.json` al día. Un PR. |
| V. Idioma | ✅ | Interfaz en castellano; términos del dominio en español en el código, como en el resto del repositorio. |
| Trazabilidad | ✅ | Las salidas anuladas y las bajas anuladas se ven en la ficha y se marcan; no se ocultan. |

**Re-check tras el diseño (Phase 1)**: sin cambios, ninguna violación. No hace falta ADR.

## Project Structure

### Documentation (this feature)

```text
specs/020-registries-table-navigation/
├── spec.md
├── plan.md                       # Este fichero
├── research.md                   # Phase 0
├── data-model.md                 # Phase 1
├── quickstart.md                 # Phase 1
├── contracts/
│   ├── api-ficha-medicamento.md
│   └── ui-tabla-registros.md
├── checklists/requirements.md
└── tasks.md                      # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── schemas/registros.ts          # nuevo: FichaMedicamento (zod), exportado desde index.ts
└── ayuda/secciones.ts            # sección «registros»: filtrar, copiar y ver medicamento

packages/reports/
├── src/ficha.ts                  # nuevo, puro: agrupa entradas, salidas y bajas por lote
├── src/index.ts                  # + export
└── test/ficha.test.ts            # nuevo

apps/api/
├── src/rutas/registros.ts        # + GET /api/registros/medicamento/:cn
├── openapi.json                  # regenerado
└── test/registros-ficha.test.ts  # nuevo

apps/web/
├── src/lib/registros-tabla.ts            # nuevo, puro: filtrar, ordenar, formatos de copia
├── src/lib/registros-tabla.test.ts
├── src/componentes/tabla-registro.tsx    # nuevo: tabla, filtros, páginas, diálogo de copia
├── src/componentes/ficha-medicamento.tsx # nuevo: panel lateral
├── src/paginas/registros.tsx             # usa <TablaRegistro/> en lugar de la tabla actual
└── e2e/registros-tabla.spec.ts           # nuevo

docs/glosario.md                  # + «Ficha del medicamento»
```

**Structure Decision**: monorepo existente. La tabla y la ficha van en ficheros propios porque `registros.tsx` ya tiene
478 líneas. La agrupación va en `packages/reports`, junto a los tipos `Entrada`, `Salida` y `Baja` que usa.

## Entrega

Las historias 1 y 2 solo tocan la web y se pueden terminar y probar antes que la 3, que añade la API.

La rama se crea desde `main`: la actual, `chore/np-alta-manual-recetas`, es de otro trabajo.

## Complexity Tracking

Sin violaciones que justificar.
