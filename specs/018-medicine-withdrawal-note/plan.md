# Implementation Plan: Albarán de retirada de medicamentos

**Branch**: `claude/amazing-heisenberg-84f666` (feature `018-medicine-withdrawal-note`) | **Date**: 2026-12-16 |
**Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/018-medicine-withdrawal-note/spec.md`

## Summary

El personal registra en la app las retiradas de medicamentos (caducados, alertas sanitarias, devoluciones a proveedor,
roturas, robos) como un albarán con líneas: cantidad, código nacional, nombre CIMAVet, lote, caducidad, motivo y
proveedor. La caducidad y el proveedor salen del registro de entradas cuando el lote está en él.

Se apoya en lo que ya existe ([research.md](research.md)):

1. **Tablas de solo inserción** `retirada`, `retirada_linea` y `retirada_anulacion`, con número `RET-AAAA-NNNN` sin
   huecos (R1, R2).
2. **Casilla «Actualizar stock en Siweb360»** por línea: con `SIWEB_STOCK_WRITE_MODE = entries_and_withdrawals` (nuevo,
   constitución 1.2.0) se encola una operación nueva del outbox con clave `MMX-RET-…`; la guarda del outbox sigue
   rechazando cualquier otra salida (R3, R4).
3. **Conciliación de movimientos** ampliada: vínculo `AUTO_RETIRADA` por clave o, para las desmarcadas, por CN + lote +
   unidades (salida posterior a la retirada o hasta 7 días anterior); las no vinculadas van a pendientes (R5).
4. **Registro de bajas y de psicótropos** con las retiradas, y columnas nuevas de caducidad y proveedor (R6).
5. **Importación** de retiradas con el flujo de importación existente (R10).
6. **Albarán imprimible** desde el navegador, sin dependencias nuevas (R9).

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22, pnpm 9

**Primary Dependencies**: Fastify + zod (API), React + TanStack Router/Query (web), Drizzle ORM, decimal.js — todas ya
en el repo; ninguna nueva

**Storage**: PostgreSQL 16; migración `0024_retiradas.sql` (renumerar si otra rama la toma) (tablas nuevas, trigger de solo inserción, columna
`retirada_linea_id` en `movimiento_justificacion`)

**Testing**: Vitest (dominio con `it.each`, servicios, reports), MSW con `fixtures/` para Siweb360, Testcontainers
para la migración y la numeración concurrente, Playwright smoke de «nueva retirada»

**Target Platform**: Azure Container Apps (API + worker), navegador de escritorio y móvil

**Project Type**: monorepo web (apps/api, apps/web, apps/worker, packages/*)

**Performance Goals**: alta de 3 líneas < 2 min de trabajo de usuario (SC-001); importación de 100 filas < 1 min
(SC-006); búsqueda de retiradas por CN + lote < 1 s

**Constraints**: nada de `UPDATE`/`DELETE` en retiradas; ninguna escritura de salida fuera de la operación de retirada;
sin datos personales; sin llamadas reales a Siweb360/CIMAVet en tests

**Scale/Scope**: decenas de retiradas al mes, una tienda; 1 pantalla nueva (lista + alta), 1 vista de impresión,
1 bloque nuevo en la importación, cambios en registros, pendientes y conciliación

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principio | Cómo se cumple | Estado |
| --- | --- | --- |
| I. Code quality | Reglas de la retirada (motivos, referencia de alerta, proveedor único, emparejamiento) como funciones puras en `packages/domain`, con `Clock` inyectado; esquemas zod en `packages/shared`; errores `DomainError` con código (`RETIRADA_CN_DESCONOCIDO`, `RETIRADA_PROVEEDOR_MIXTO`…); sin dependencias nuevas | ✅ |
| II. Testing discipline | Tablas `it.each` para validación y emparejamiento (lote con espacios/mayúsculas, ±N días, dos líneas iguales, venta vs retirada); MSW para el ajuste: 5xx, timeout → `needs_reconciliation` sin reintento, 409 stock ilimitado; numeración concurrente con Testcontainers | ✅ |
| III. Security and data protection | La retirada no lleva receta ni propietario; logs sin datos personales; permisos por rol en la API, no solo en la UI | ✅ |
| IV. Maintainability | Reutiliza outbox, conciliación, importación y registros; sin abstracciones nuevas; plazo de vínculo como configuración documentada | ✅ |
| V. Spanish product / English constitution | Textos en español claro («Código nacional»); términos nuevos (`retirada`, `albarán de retirada`) en `docs/glosario.md` | ✅ |
| Regulatory compliance and traceability | Solo inserción + anulación como contramovimiento; auditoría de alta, anulación, envío e importación; escritura de salida solo por la excepción de la 1.2.0 (operación propia, modo propio, prueba vigente, clave en `notes`, sin reintento) | ✅ |
| Workflow and quality gates | `pnpm lint && pnpm typecheck && pnpm test` + `pnpm test:int`; revisión explícita de los cambios en `packages/domain`; ADR para la excepción de escritura de salidas | ✅ |

Sin violaciones: no hace falta *Complexity Tracking*.

**Re-check tras el diseño (Phase 1)**: ✅. El modelo de datos no tiene columnas mutables, la guarda del outbox sigue
siendo cerrada por operación, y el contrato de la API valida los motivos y el proveedor único en el servidor.

## Project Structure

### Documentation (this feature)

```text
specs/018-medicine-withdrawal-note/
├── plan.md              # This file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   └── api.md           # Phase 1: endpoints y operación del outbox
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/
├── shared/src/
│   ├── config.ts                      # SIWEB_STOCK_WRITE_MODE + entries_and_withdrawals; WITHDRAWAL_LINK_WINDOW_DAYS
│   └── schemas/retirada.ts            # NUEVO: MOTIVOS_RETIRADA, cuerpos y respuestas zod
│   └── schemas/stock-siweb.ts         # + ALERTA_SANITARIA en MOTIVOS_JUSTIFICACION
├── domain/src/
│   ├── retirada.ts                    # NUEVO: validar retirada, motivo → reason de Siweb360, número
│   └── conciliacion-movimientos.ts    # + AUTO_RETIRADA (clave y emparejamiento)
├── db/
│   ├── src/schema/retiradas.ts        # NUEVO: retirada, retirada_linea, retirada_anulacion
│   ├── src/schema/infra.ts            # movimiento_justificacion.retirada_linea_id
│   └── migrations/0024_retiradas.sql  # NUEVO
├── siweb/src/
│   ├── outbox.ts                      # OPERACION_RETIRADA, claveRetirada, guarda por operación, encolarRetirada
│   ├── prueba-escritura.ts            # resultado con salidaOk
│   └── conciliacion-movimientos.ts    # lee líneas de retirada para el dominio
└── reports/src/
    ├── datos.ts                       # bajas() y psicotropos() con retiradas
    ├── entradas.ts                    # Baja + caducidad/proveedor; tablaBajas con columnas nuevas
    ├── importar.ts                    # analizarRetiradas + plantilla
    └── semanal.ts                     # sección de retiradas pendientes en Siweb360
apps/
├── api/src/
│   ├── servicios/retiradas.ts         # NUEVO: lotes por CN, confirmar, anular, listar
│   ├── servicios/importaciones.ts     # tipo 'retiradas'
│   ├── servicios/pendientes.ts        # retiradas pendientes de dar de baja
│   └── rutas/retiradas.ts             # NUEVO (registrada en app.ts)
├── web/src/
│   ├── paginas/retiradas.tsx          # NUEVO: lista con filtros + alta de retirada
│   ├── paginas/retirada-albaran.tsx   # NUEVO: vista de impresión
│   ├── paginas/registros.tsx          # importación: tipo «Retiradas»
│   ├── lib/ayudas.ts                  # textos de ayuda de la casilla y motivos
│   └── main.tsx, componentes/layout   # rutas y entrada de navegación
└── worker/src/jobs/outbox.ts          # envía retiradas solo en entries_and_withdrawals
docs/
├── adr/0019-escritura-salidas-retirada.md  # NUEVO (renumerar si otra rama lo toma)
└── glosario.md                        # retirada, albarán de retirada
SPEC.md §5.2.4, .env.example           # modo nuevo y plazo de vínculo
```

**Structure Decision**: el monorepo existente; la feature añade un servicio y una ruta en `apps/api`, dos páginas en
`apps/web` y amplía los paquetes que ya cubren outbox, conciliación, registros e importación.

## Complexity Tracking

Sin violaciones de la constitución que justificar.
