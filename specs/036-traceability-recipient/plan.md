# Implementation Plan: Persona destinataria en la trazabilidad por lote

**Branch**: `claude/gifted-vaughan-b607b1` | **Date**: 2026-12-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/036-traceability-recipient/spec.md`

## Summary

Al abrir un lote, la página pide sus destinatarios a una ruta nueva que deja un apunte y los devuelve por movimiento. El
recorrido actual no cambia, así que el informe normal sigue sin datos personales. La misma ruta entrega la lista de
personas a avisar y el informe con destinatarios. La venta sin receta en la tienda, que ya admitía datos opcionales, se
queda en nombre y teléfono, con su finalidad a la vista, se puede borrar y no sale en los registros. Una lista en pantalla
enseña quién ha consultado destinatarios.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: Fastify, zod, Drizzle, React, TanStack Query, ExcelJS. Ninguna nueva.

**Storage**: PostgreSQL 16, sin migración

**Testing**: Vitest (dominio, informes y API con PGlite) y Playwright con la API simulada

**Target Platform**: API y web existentes en Azure Container Apps

**Project Type**: Aplicación web en monorepo

**Performance Goals**: el 95 % de los recorridos en menos de 3 s con 5 años de registros (SC-006)

**Constraints**: apunte antes de entregar datos; nada personal en direcciones, registros técnicos ni errores; DNI nunca

**Scale/Scope**: decenas o cientos de entregas por lote; 3 rutas nuevas y 3 pantallas

## Constitution Check

_GATE: superado antes de la fase 0 y revisado tras la fase 1._

| Principio                   | Cumplimiento                                                                                                                                                     |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I. Calidad                  | Funciones puras para elegir y contar; esquemas zod en `packages/shared`; la regla de la venta, en el dominio                                                     |
| II. Pruebas                 | Tablas de casos, permisos, fallo del apunte y pantalla; ningún servicio real                                                                                     |
| III. Seguridad y datos      | Rol comprobado en la API, apunte previo, `no-store`, redacción en el log y DNI fuera del tipo                                                                    |
| IV. Mantenibilidad          | Sin configuración nueva; `SPEC.md`, specs/022, Ayuda y glosario al día                                                                                           |
| V. Español                  | Textos en español claro                                                                                                                                          |
| Cumplimiento y trazabilidad | Los registros no se modifican: solo se vacía `propietario` a petición del cliente, con apunte; sin escritura de stock; la conservación de 5 años sigue como está |

Tras el diseño: sin infracciones.

## Project Structure

### Documentation (this feature)

```text
specs/036-traceability-recipient/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/{api,ui}.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
packages/domain/src/venta.ts                  # validarContactoVoluntario
packages/shared/src/
├── schemas/trazabilidad.ts                   # DestinatariosBody, Destinatario, DestinatariosResponse
└── ayuda/secciones.ts                        # Trazabilidad y Venta sin receta
packages/reports/src/
├── salidas.ts, datos.ts                      # rega en Salida
├── movimientos.ts                            # sin contacto voluntario en todas las salidas
└── trazabilidad.ts                           # destinatariosDe, tablaAvisar, tablasTrazabilidad con destinatarios
apps/api/src/
├── app.ts                                    # redacción de destinatarios
├── rutas/trazabilidad.ts                     # POST destinatarios y GET destinatarios/consultas
├── rutas/operativa.ts                   # DELETE /api/dispensaciones/:id/contacto
└── servicios/{trazabilidad,dispensaciones,consulta-dni}.ts
apps/web/src/
├── paginas/{trazabilidad,venta,registros}.tsx
└── componentes/consulta-destinatarios.tsx    # lista de accesos
SPEC.md, docs/glosario.md, specs/022-medicine-lot-traceability/spec.md
```

**Structure Decision**: se amplían los módulos existentes de specs/022; ningún paquete ni servicio nuevo.

## Riesgos

| Riesgo                                                            | Respuesta                                                   |
| ----------------------------------------------------------------- | ----------------------------------------------------------- |
| Imprimir destinatarios por error                                  | `print:hidden` salvo impresión apuntada (R7), con test      |
| Muchos apuntes por recargas automáticas                           | Consulta sin recarga ni reintento automáticos (R6)          |
| Página antigua que envía documento en la venta en tienda          | Error que dice qué quitar (R8)                              |
| Uso con datos reales antes de revisar el registro de tratamientos | Tarea de la organización, anotada como condición en la spec |
