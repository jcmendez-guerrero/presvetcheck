# Implementation Plan: Consulta justificada del DNI completo

**Branch**: `claude/youthful-boyd-6721e8` (feature `023-controlled-dni-unmask`) | **Date**: 2026-12-19 |
**Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/023-controlled-dni-unmask/spec.md`

## Summary

Una única vía para ver o exportar un DNI completo: administración con doble factor, motivo legal y referencia, y rastro
revisable. Se apoya en lo que ya existe ([research.md](research.md)):

1. **Rastro** en `audit_event`, que ya es de solo inserción y va encadenado. Sin migración (R1). El apunte se confirma
   antes de entregar el dato (R2).
2. **Rutas nuevas** bajo `/api/registros/dni`; desaparece `dniCompleto` de la exportación actual (R3).
3. **Motivos** en `config/rules/motivos-dni.v1.yaml` (R5).
4. **Ficha de la receta** enmascarada desde la primera dispensación, también en el texto leído por el OCR (R7), y
   protección para no guardar la máscara encima del DNI (R8).
5. **Interfaz** en Registros: acción de fila, exportación y lista de consultas.

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22, pnpm 9

**Primary Dependencies**: Fastify + zod (API), React + TanStack Query (web), Drizzle ORM; ninguna nueva

**Storage**: PostgreSQL 16; tablas existentes, sin migraciones

**Testing**: Vitest (dominio con `it.each`, API con `apps/api/test/entorno`, reports), Playwright con `page.route` para
el diálogo y el temporizador

**Target Platform**: Azure Container Apps; navegador de escritorio y tableta

**Project Type**: monorepo web (`apps/*` + `packages/*`)

**Performance Goals**: consulta individual en menos de 1 minuto de trabajo de la persona (SC-001)

**Constraints**: ningún DNI en rastro, logs, errores, direcciones ni caché; las exportaciones normales no cambian

**Scale/Scope**: pocas consultas al año; 5 rutas nuevas, 4 modificadas, 1 diálogo, 1 tarjeta y 1 hoja del reporte

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principio | Cómo se cumple | Estado |
| --- | --- | --- |
| I. Code quality | `contieneDni` y `resolverDni` puras en `packages/domain`; esquemas zod en `packages/shared`; errores `DomainError` con código (`DNI_NO_CONSTA`, `DNI_ILEGIBLE`); sin dependencias nuevas | ✅ |
| II. Testing discipline | Tablas `it.each` para detección y conservación del DNI; API: permisos, apunte que falla, DNI ausente en todo el rastro; sin servicios reales | ✅ |
| III. Security and data protection | Permisos en la API; DNI fuera de logs, errores y rastro; motivos en `config/rules`, no en la interfaz; solo inserción | ✅ |
| IV. Maintainability | Reutiliza auditoría, reglas y registros; sin variables de entorno nuevas | ✅ |
| V. Spanish product / English constitution | Textos en español claro; «consulta de DNI» en `docs/glosario.md` | ✅ |
| Regulatory compliance and traceability | Cada entrega queda ligada a persona, motivo, referencia y versión de la lista; la retención de 5 años no cambia | ✅ |
| Workflow and quality gates | `pnpm lint && pnpm typecheck && pnpm test` + `pnpm test:int`; revisión expresa de `packages/domain` y `config/rules` | ✅ |

**Re-check tras el diseño (Phase 1)**: ✅ sin violaciones. No hace falta ADR: no hay decisión de arquitectura nueva.

## Project Structure

### Documentation (this feature)

```text
specs/023-controlled-dni-unmask/
├── spec.md
├── plan.md              # Este fichero
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── api.md
│   └── ui.md
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
config/rules/motivos-dni.v1.yaml        # NUEVO

packages/
├── shared/src/
│   ├── rules.ts                        # + motivosDni en RULE_FILES y su esquema
│   ├── schemas/consulta-dni.ts         # NUEVO: justificación, filtros y respuestas
│   ├── errors.ts, i18n/                # + DNI_NO_CONSTA, DNI_ILEGIBLE
│   └── ayuda/secciones.ts              # sección «registros» y datos del titular
├── domain/src/dni.ts                   # + patrones, contieneDni, taparDnis, ocultarDnis, resolverDni, documentoValido
├── db/src/audit.ts                     # tapa DNI en los textos libres; db pasa a depender de domain
├── assistant/src/pii.ts                # importa los patrones del dominio
└── reports/src/
    ├── datos.ts                        # Salida + dniRetira y tieneDni; búsqueda de una salida por id
    ├── formato.ts                      # Tabla + salidasConDni
    ├── movimientos.ts                  # columna «DNI DE QUIEN RETIRA», solo en la exportación nueva
    └── semanal.ts                      # hoja «9 Consultas de DNI»

apps/api/
├── src/rutas/consulta-dni.ts           # NUEVO: las 5 rutas; permiso antes de validar el cuerpo
├── src/servicios/consulta-dni.ts       # NUEVO: exigirPermiso, consultar, exportar, listar
├── src/rutas/registros.ts              # quita dniCompleto; salidasConDni para administración
├── src/rutas/recetas.ts                # enmascararFicha en GET /api/recetas/:id
├── src/servicios/recetas.ts            # resolverDni en confirmar y completarRegistro
├── src/schemas.ts, src/app.ts, src/plugins/errores.ts
├── openapi.json                        # regenerado
└── test/consulta-dni.test.ts, test/receta-dni-enmascarado.test.ts   # NUEVOS; flujos.test.ts ajustado

apps/web/
├── src/componentes/consulta-dni.tsx    # NUEVO: diálogo, exportación y lista
├── src/componentes/campo-documento.tsx # NUEVO: tipo y número de documento
├── src/componentes/tabla-registro.tsx  # acción de fila (viene de specs/020)
├── src/paginas/registros.tsx, src/paginas/revision.tsx
├── src/lib/api.ts                      # descargar admite POST con cuerpo
└── e2e/consulta-dni.spec.ts            # NUEVO

packages/domain/test/dni.test.ts, apps/web/src/paginas/revision-dni.test.tsx  # NUEVOS
SPEC.md (§4.7, §7, §9.1, §9.2), docs/glosario.md, infra/README.md
```

**Structure Decision**: monorepo existente. La consulta va en ruta y servicio propios para que todo lo que entrega un DNI
completo se pueda revisar en un solo sitio.

## Entrega

1. **Servidor y ficha de la receta**: no dependen de nadie. La protección al guardar (R8) va en el mismo cambio que el
   enmascarado de la ficha, nunca después: por separado se perderían DNI.
2. **Pantalla de Registros**: cuando `020-registries-table-navigation` esté en `main` (R12).

Antes de producción: validar los motivos, decidir la conservación del rastro (R1) y actualizar el Registro de Actividades de Tratamiento.

## Complexity Tracking

Sin violaciones que justificar.
