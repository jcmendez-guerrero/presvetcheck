# Implementation Plan: Tablas grandes más fáciles de leer

**Branch**: `025-large-table-ux` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/025-large-table-ux/spec.md`

## Summary

Mejora de lectura de las tablas de Registros, Recepciones y Retiradas. Todo ocurre en el navegador, sobre las filas que
la API ya devuelve:

- **Registros**: medicamento y acciones en una única celda fija a la izquierda, filas alternas y resaltadas, números a
  la derecha, lista de filtros activos, control «Columnas» e ir a una página.
- **Recepciones y Retiradas**: el mismo estilo de fila. Retiradas gana además orden, recuento y «Quitar filtros».

La tabla cargada no se modifica: ocultar o recolocar columnas solo cambia qué índices se pintan. Por eso la copia, los
filtros y el orden siguen usando las columnas oficiales. No cambian la API, la base de datos ni las exportaciones.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: React 19, Tailwind 4, lucide-react, TanStack Query. Nada nuevo.

**Storage**: N/A. La vista vive en memoria y se pierde al salir de la página (FR-012).

**Testing**: Vitest para las funciones puras; Playwright con `page.route` para la interacción (la web no tiene jsdom).

**Target Platform**: navegador de escritorio y tableta de la farmacia; usable a 375 px.

**Project Type**: aplicación web (monorepo `apps/*` + `packages/*`).

**Performance Goals**: con 5.000 filas y 36 columnas, filtrar, ordenar u ocultar en < 1 s (SC-006).

**Constraints**: parte fija ≤ 50 % del ancho visible (FR-005) y sin tapar el foco (FR-016); contraste AA en claro y oscuro; castellano claro.

**Scale/Scope**: 3 pantallas, 0 endpoints. Páginas de 100 filas; Retiradas recibe como mucho 500.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principio | Cumple | Cómo |
|---|---|---|
| I. Calidad | ✅ | Funciones puras en `packages/shared` y `apps/web/src/lib`. Sin cambios en `packages/domain` ni reglas en la interfaz. |
| II. Pruebas | ✅ | Tablas de casos para las funciones nuevas y Playwright con la API simulada. Sin servicios reales. |
| III. Datos personales | ✅ | No se piden ni se enseñan datos nuevos. La vista no se guarda en el navegador ni en la dirección, y los filtros no se escriben en trazas. |
| III. Solo inserción | ✅ | Solo lectura. |
| IV. Mantenibilidad | ✅ | Sin variables de entorno ni librerías nuevas. Ayuda actualizada. Un PR. |
| V. Idioma | ✅ | Textos en castellano claro. |
| Trazabilidad | ✅ | Todas las columnas por defecto, aviso permanente si hay ocultas, y copia y exportación completas en orden oficial. |

**Re-check tras el diseño (Phase 1)**: sin cambios, ninguna violación. No hace falta ADR.

## Project Structure

### Documentation (this feature)

```text
specs/025-large-table-ux/
├── spec.md
├── plan.md                    # Este fichero
├── research.md                # Phase 0
├── data-model.md              # Phase 1
├── quickstart.md              # Phase 1
├── contracts/ui-tablas.md     # Phase 1
├── checklists/requirements.md
└── tasks.md                   # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
apps/web/
├── src/lib/registros-tabla.ts            # + columnas en pantalla y filtros activos
├── src/lib/registros-tabla.test.ts       # + casos
├── src/componentes/ui.tsx                # + FILA_TABLA (clases) y CabeceraOrden
├── src/componentes/tabla-registro.tsx    # celda fija, filtros activos, «Columnas», páginas
├── src/componentes/dialogo-copia.tsx     # sin cambios: el aviso ya es una propiedad
├── src/paginas/registros.tsx             # guarda las columnas ocultas por tipo de registro
├── src/paginas/recepciones-tabla.tsx     # FILA_TABLA y CabeceraOrden
├── src/paginas/retiradas.tsx             # orden, recuento, «Quitar filtros», FILA_TABLA
├── e2e/registros-tabla.spec.ts           # adaptar `celda()` a la celda fija; casos nuevos
└── e2e/retiradas.spec.ts                 # + orden, recuento y quitar filtros

packages/shared/src/
├── columnas-registro.ts                  # nuevo, puro: medicamento, esenciales y numéricas
├── index.ts                              # + export
└── ayuda/secciones.ts                    # secciones «registros» y «retiradas»

packages/reports/test/columnas-registro.test.ts   # nuevo: contra las columnas reales de cada registro
```

**Structure Decision**: se amplían los ficheros de la spec 020. Solo se comparte lo que usan varias tablas: el estilo de
fila y la cabecera que ordena. No se crea un componente de tabla genérico: Recepciones pagina y ordena en el servidor.

## Entrega

1. **Historia 1** (celda fija y filas): base de las demás, porque cambia el marcado de la fila.
2. **Historia 2** (filtros activos) y **5** (páginas): independientes entre sí.
3. **Historia 3** (columnas).
4. **Historia 4** (Recepciones y Retiradas): puede ir en cualquier momento después de `FILA_TABLA`.

**Riesgo**: la rama de la spec 023 también cambia `tabla-registro.tsx` (tercera acción, «Ver DNI completo») y
`registros-tabla.ts`. La que se integre después resuelve el conflicto; la celda fija ya admite tres botones.

## Complexity Tracking

Sin violaciones que justificar.
