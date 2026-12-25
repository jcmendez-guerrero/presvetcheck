# Implementation Plan: Panel de análisis de entradas y salidas de medicamentos

**Branch**: `026-medicine-analytics-dashboard` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/026-medicine-analytics-dashboard/spec.md`

## Summary

Página nueva `/analisis`, de solo lectura salvo el registro de oposiciones (FR-033), para la veterinaria responsable y administración. La API lee las filas de los
registros con pocas columnas, las agrega con funciones puras y devuelve solo cifras. Hay tres consultas independientes:

- **actividad**: cifras principales, evolución, medicamentos y especies;
- **movimientos**: entradas y retiradas, proveedores y motivos;
- **localidades**: de clientes y de centros. Descifra datos del titular, siempre dentro del servidor; **actividad** también lo
  hace, solo con filtro de localidad.

No hay dependencias ni llamadas externas nuevas. La única migración es la 0031, para las oposiciones (FR-033). Hay una variable nueva, `ANALYTICS_DASHBOARD`, desactivada
por defecto, y un fichero de datos nuevo con los municipios del INE.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: Fastify + zod, Drizzle, ExcelJS (API); React 19, TanStack Query y Router, Tailwind, lucide-react
(web). Nada nuevo: los gráficos son barras en HTML y un SVG pequeño.

**Storage**: PostgreSQL 16, solo lectura de tablas existentes, más un `audit_event` por descarga. La migración 0031 añade
`oposicion_estadisticas` y `oposicion_dato`: son las únicas tablas en las que escribe el panel (FR-033).

**Testing**: Vitest (funciones puras y API con `apps/api/test/entorno`), Testcontainers (fechas y rendimiento) y Playwright.

**Target Platform**: navegador de escritorio y tableta; API en Azure Container Apps (una réplica).

**Project Type**: aplicación web (monorepo `apps/*` + `packages/*`).

**Performance Goals**: panel completo en < 3 s (p95) al ver el último año y compararlo con el anterior: dos años de datos, 50.000
movimientos al año (SC-005).

**Constraints**: ningún dato del titular ni del profesional sale del servidor; mínimo de 5 titulares, veterinarios y centros en cada mes con datos; Europe/Madrid; AA.

**Scale/Scope**: 1 pantalla, 6 endpoints (4 de lectura y 2 para registrar y retirar oposiciones), 4 cifras y 11 bloques, 2 roles.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principio             | Cumple | Cómo                                                                                                                                                                                                                                                                                                                   |
| --------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I. Calidad            | ✅     | Esquemas zod en `packages/shared` y tipos inferidos. Agregación pura, con la fecha de hoy inyectada. Sin importes ni decisiones de dispensación.                                                                                                                                                                       |
| II. Pruebas           | ✅     | Tablas de casos para recuentos, agrupación, periodos y localidad; API por rol y por ausencia de datos personales; integración con PostgreSQL real. Sin servicios reales.                                                                                                                                               |
| III. Datos personales | ✅     | Solo `localidades` y el filtro de localidad descifran, en memoria, y devuelven únicamente municipios oficiales y totales con un mínimo de personas detrás. Los esquemas de respuesta no tienen campos del titular ni del profesional. Rol e interruptor comprobados en la API. No se registra ningún valor descifrado. |
| III. Solo inserción   | ✅     | Los registros solo se leen; descargas y oposiciones añaden un `audit_event`. Las oposiciones se pueden retirar: no son registros.                                                                                                                                                                                      |
| IV. Mantenibilidad    | ✅     | Variable en `.env.example` y `AGENTS.md`; glosario, ayuda, SPEC y `openapi.json` al día. Decisión legal D-16, ya cerrada, como configuración.                                                                                                                                                                          |
| V. Idioma             | ✅     | Interfaz en castellano claro.                                                                                                                                                                                                                                                                                          |
| Trazabilidad          | ✅     | Mismas filas y fechas que el registro oficial, comprobado con una prueba de cuadre.                                                                                                                                                                                                                                    |

**Re-check tras el diseño (Phase 1)**: sin violaciones; repetido tras retirar a los profesionales y añadir el filtro por localidad. No hace falta ADR: no cambia la arquitectura.

## Project Structure

### Documentation (this feature)

```text
specs/026-medicine-analytics-dashboard/
├── spec.md
├── plan.md                  # Este fichero
├── research.md              # Phase 0
├── data-model.md            # Phase 1
├── quickstart.md            # Phase 1
├── contracts/
│   ├── api-analisis.md
│   └── ui-panel-analisis.md
├── checklists/requirements.md
└── tasks.md                 # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
├── schemas/analisis.ts           # nuevo: consulta y respuestas (zod), exportado desde index.ts
├── config.ts                     # + ANALYTICS_DASHBOARD
└── ayuda/secciones.ts            # + sección «analisis»

packages/reports/
├── src/datos.ts                  # + salidasAnalisis, bajasVigentes, envasesDispensados, titularesAnalisis en RegistrosService
├── src/analisis.ts               # nuevo, puro: agregación de actividad y movimientos
├── src/localidades.ts            # nuevo, puro: municipio desde la dirección, mínimo de 5 y actividad de una localidad
├── src/municipios-ine.json       # nuevo: [código INE, nombre], con fuente y fecha
├── src/index.ts                  # + exports
├── test/analisis.test.ts         # nuevo
├── test/localidades.test.ts      # nuevo
└── test/registros.int.test.ts    # + cuadre, fechas y rendimiento

apps/api/
├── src/plugins/auth.ts           # + ROLES.analisis
├── src/rutas/analisis.ts         # nuevo; se registra en app.ts
├── src/rutas/sistema.ts          # + analisisHabilitado en la configuración pública
├── openapi.json                  # regenerado
└── test/analisis.test.ts         # nuevo: roles, interruptor, privacidad, descarga y auditoría

apps/web/
├── src/lib/analisis.ts           # nuevo, puro: periodos, filtros de la URL, diez primeros + «Otros»
├── src/lib/analisis.test.ts
├── src/componentes/graficos.tsx  # nuevo: TablaBarras y Evolucion
├── src/paginas/analisis.tsx      # nuevo
├── src/main.tsx                  # + ruta /analisis
├── src/componentes/sidebar.tsx   # + «Análisis», según rol e interruptor
└── e2e/analisis.spec.ts          # nuevo

infra/np/main.bicep                # + ANALYTICS_DASHBOARD, activada desde el cierre de D-16; sin aplicar hasta cumplir «Condiciones externas»
.env.example, AGENTS.md, SPEC.md (§7, §8, §9.2, §13), docs/glosario.md, docs/dudas.md
```

**Structure Decision**: monorepo existente. Las consultas van en `RegistrosService` para compartir la expresión de fecha
del registro; la agregación va aparte, en ficheros puros.

## Entrega

Todo está implementado en la rama. Orden y dependencias:

1. **US1** (consulta de actividad, cifras y evolución de movimientos, página e interruptor): primera versión útil por sí sola.
2. **US3**: especies, sobre la misma consulta.
3. **US5**: completa la consulta de movimientos con medicamentos, proveedores y motivos.
4. **US4**: localidades de los clientes; la primera que descifra datos del titular.
5. **US2**: localidad de los centros y filtro por localidad. Va al final porque necesita los titulares de la US4 para aplicar el
   mínimo. Sustituye a la clasificación de centros y profesionales, ya retirada (spec, Clarifications).

La rama sale de `main` (`c6066c6`), que ya incluye los specs 020 y 022. El 023 (`sidebar.tsx`) y el 025 tocan ficheros
cercanos: se esperan conflictos pequeños.

El spec 027 (US1) conservará el centro de cada receta. Conviene integrarlo para la US2: sin él, las recetas antiguas de un
veterinario que cambió de clínica cuentan en la localidad de su centro actual (research R5).

**Condiciones externas**

- Para activar en producción: política de privacidad publicada y clientes informados. D-16 se confirmó el 2026-12-25.
- Antes de activar: medir en el entorno de pruebas (SC-005), probar con un lector de pantalla (SC-007) y hacer la sesión con
  personas (SC-001 y SC-006).
- La relación de municipios del INE está incluida con su fuente y fecha; su licencia está comprobada (research R6).

## Complexity Tracking

Sin violaciones que justificar.
