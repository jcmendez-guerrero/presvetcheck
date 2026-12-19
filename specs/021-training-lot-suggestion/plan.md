# Implementation Plan: Lote propuesto en modo formación a partir de las ventas de la fecha original

**Branch**: `021-training-lot-suggestion` | **Date**: 2026-12-19 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/021-training-lot-suggestion/spec.md`

## Summary

En modo formación, proponer el lote y la caducidad que constan en las ventas de la fecha original para que la persona los
confirme. La aplicación ya consulta esas ventas, pero descarta el lote: se conserva, se agrupa en una función pura del
dominio, se devuelve por el endpoint existente y se muestra en una tarjeta. Al guardar, el servidor comprueba que un lote
marcado como «confirmado desde las ventas» realmente se vendió ese día.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: las actuales (Fastify, zod, Drizzle, React, TanStack Query). Ninguna nueva

**Storage**: PostgreSQL 16, sin migraciones

**Testing**: Vitest con cliente de Siweb360 simulado

**Target Platform**: API en contenedor y web en navegador

**Project Type**: monorepo pnpm (API, web y paquetes)

**Performance Goals**: una consulta de ventas por producto y fecha al abrir la pantalla; la entrada manual no espera

**Constraints**: límite de Siweb360 (1.000 peticiones/h); nunca escribir en Siweb360; sin datos personales

**Scale/Scope**: una pantalla, un endpoint ampliado, un valor de enumeración y una función de dominio

## Constitution Check

| Principio          | Evaluación                                                                                                            | Estado |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- | ------ |
| I. Calidad         | Agrupación pura en el dominio; tipos inferidos de zod; sin reloj ni E/S                                               | Cumple |
| II. Pruebas        | Tabla de casos en dominio; API con cliente simulado, incluida la caída; pantalla con Playwright; sin servicios reales | Cumple |
| III. Seguridad     | Validación en servidor; ningún bloqueo se relaja; solo inserciones; sin datos personales nuevos                       | Cumple |
| IV. Mantenibilidad | Sin variables nuevas; glosario y ayuda actualizados                                                                   | Cumple |
| V. Idioma          | Textos y documentos en español; «Código nacional», no «CN»                                                            | Cumple |
| Trazabilidad       | Origen del lote y ventas consultadas quedan guardados; nada se escribe en Siweb360                                    | Cumple |

Revisión posterior al diseño: sin cambios, ninguna infracción. No hace falta ADR: se amplía un mecanismo existente.

## Project Structure

### Documentation (this feature)

```text
specs/021-training-lot-suggestion/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/lotes-vendidos.md
├── checklists/requirements.md
└── tasks.md                      # lo crea /speckit-tasks
```

### Source Code (repository root)

```text
packages/domain/src/conciliacion.ts                  # lotesVendidos; campos opcionales del movimiento
packages/domain/test/stock-retrospectivo.test.ts     # tabla de casos
packages/shared/src/enums.ts                         # MetodoCaptura + ventas_dia
packages/shared/src/schemas/conciliacion.ts          # respuesta ampliada
packages/db/src/schema/recetas.ts                    # comentario de metodo_captura (sin migración)
apps/api/src/servicios/dispensaciones.ts             # conservar lote, devolver propuesta, validar ventas_dia
apps/api/test/dispensacion-retrospectiva.test.ts     # consulta, registro, rechazos y evidencia
apps/api/test/dispensacion-alta-manual.test.ts       # ventas_dia rechazado en alta manual
apps/web/src/lib/lotes-vendidos.ts                   # reglas puras de la pantalla (nuevo)
apps/web/src/lib/lotes-vendidos.test.ts              # sus pruebas (nuevo)
apps/web/src/componentes/lotes-vendidos.tsx          # tarjeta (nuevo)
apps/web/src/componentes/lotes-vendidos.test.tsx     # estados de la tarjeta (nuevo)
apps/web/src/paginas/dispensacion.tsx                # consulta, confirmación, aviso y cambio de fecha
apps/web/e2e/lotes-vendidos.spec.ts                  # confirmar, bloquear, cambiar fecha y sustituir (nuevo)
apps/web/playwright.config.ts                        # activar el modo formación en las pruebas
packages/shared/src/ayuda/secciones.ts               # ayuda del modo formación
docs/glosario.md                                     # «Lote vendido» y ajuste de modo retrospectivo
specs/017-training-mode-skip-stock/spec.md           # nota: FR-002 sustituido en parte por specs/021
```

**Structure Decision**: se mantiene la estructura actual. Los módulos nuevos son la tarjeta y sus reglas puras, separadas
porque las pruebas web pintan HTML estático y no pueden simular pulsaciones.

## Orden de implementación

1. Dominio y esquemas compartidos, con su tabla de casos.
2. API: consulta ampliada, evidencia y validación de `ventas_dia`.
3. Pantalla: un lote, varios lotes, causas sin propuesta, aviso y cambio de fecha.
4. Sustituciones y cambios de formato: usar siempre el código nacional del producto entregado.
5. Ayuda, glosario, nota en specs/017 y verificación completa.

## Riesgos

- **Ventas sin lote** (research R9): comprobado; solo afecta a entregas anteriores al 1 de septiembre de 2026.
- **Lote mal elegido en el TPV**: se exige confirmación y el escaneo prevalece.
- **Ventas de otros almacenes**: la consulta actual no filtra por almacén y podría mostrar lotes ajenos a Farmacia. Se
  mantiene el criterio existente para que propuesta y comprobación usen las mismas ventas.
