# Implementation Plan: Encontrar y completar las recetas a la espera de pedido

**Branch**: `024-find-awaiting-order-prescriptions` | **Date**: 2026-12-20 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/024-find-awaiting-order-prescriptions/spec.md`

## Summary

Pendientes gana una tarjeta «Recetas a la espera de pedido» que enlaza con el resultado de cada receta, donde ya existe
todo el proceso de entrega. Para que la lista sea fiable, la espera se guarda en la línea de receta (dos fechas nuevas)
y el pedido se vincula a su línea, no se duplica y se cierra al entregar. El aviso de Inicio cuenta esa misma lista.

No hay pantallas, dependencias, variables de entorno ni reglas legales nuevas. Decisiones: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: las existentes: Fastify + zod, Drizzle ORM, React + TanStack Router/Query

**Storage**: PostgreSQL 16. Migración `0028` escrita a mano: dos columnas en `receta_linea` y relleno de las existentes

**Testing**: Vitest (API sobre la base de datos de pruebas de `entorno.ts`; web con renderizado estático), Playwright

**Target Platform**: Azure Container Apps; navegador de escritorio, tableta y móvil

**Project Type**: monorepo web (API + web + paquetes)

**Performance Goals**: localizar una receta en menos de 30 s con 100 en la lista (SC-002)

**Constraints**: sin datos personales en la lista, los errores ni los registros; nada se escribe en Siweb360

**Scale/Scope**: una farmacia; decenas de recetas en espera, 100 como caso de prueba

## Constitution Check

_GATE: antes de la fase 0 y repetido tras la fase 1._

| Principio              | Antes | Después | Motivo                                                                                                                                     |
| ---------------------- | ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| I. Calidad             | ✅    | ✅      | No cambia `packages/domain`. Entradas validadas con zod; errores `DomainError` con códigos existentes                                      |
| II. Pruebas            | ✅    | ✅      | Pruebas de API por cada transición y e2e del recorrido. Sin servicios reales                                                               |
| III. Seguridad y datos | ✅    | ✅      | La consulta no lee `propietario` ni `contacto_tutor_enc`. No se modifica ninguna `dispensacion`. Los bloqueos siguen en la API al entregar |
| IV. Mantenibilidad     | ✅    | ✅      | D-10b no se toca. Glosario y Ayuda actualizados                                                                                            |
| V. Idioma              | ✅    | ✅      | Interfaz en español, «Código nacional» sin abreviar                                                                                        |
| Trazabilidad           | ✅    | ✅      | Pedir, cerrar, cancelar y dejar de esperar quedan en `audit_event`, en la misma transacción                                                |

Sin incumplimientos: no hace falta «Complexity Tracking».

## Project Structure

### Documentation (this feature)

```text
specs/024-find-awaiting-order-prescriptions/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/api.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
packages/db/
├── migrations/0028_receta_linea_espera.sql   # nueva, más su entrada en meta/_journal.json
└── src/schema/recetas.ts                     # dos columnas en receta_linea

apps/api/
├── src/servicios/pedidos.ts                  # nuevo: asegurar, ajustar tras entregar y cancelar el pedido de una línea
├── src/servicios/pendientes.ts               # lista enEspera y contador de Inicio a partir de ella
├── src/servicios/recetas.ts                  # marca la espera al evaluar; cancela al corregir o quitar una línea
├── src/servicios/dispensaciones.ts           # usa pedidos.ts al entregar y en las líneas pendientes
├── src/rutas/operativa.ts                    # POST /api/pedidos vinculado; POST …/dejar-de-esperar
├── src/schemas.ts                            # PedidoDto
└── test/recetas-en-espera.test.ts            # nuevo

apps/web/
├── src/lib/tipos.ts                          # estado de la línea evaluada
├── src/componentes/recetas-en-espera.tsx     # nuevo: tarjeta con filtro
├── src/paginas/pendientes.tsx                # la tarjeta, la primera de la página; error de carga
├── src/paginas/resultado.tsx                 # pedido vinculado; línea ya entregada sin acciones
├── src/paginas/inicio.tsx                    # texto del aviso
├── src/paginas/inicio*.test.tsx              # textos del aviso
└── e2e/recetas-en-espera.spec.ts             # nuevo

packages/shared/src/ayuda/secciones.ts        # Ayuda › Pendientes
docs/glosario.md                              # «Receta a la espera de pedido»
SPEC.md                                       # §4.3, §6 (columnas) y §8.9
```

**Structure Decision**: se mantiene la estructura actual. El único módulo nuevo es `pedidos.ts`, porque lo usan tres
sitios (ruta de pedidos, dispensaciones y recetas) y hoy la inserción está escrita dos veces.

## Orden de implementación

1. **Base**: migración, columnas, `pedidos.ts` y marcado de la espera al evaluar.
2. **Historia 1 (P1)**: lista en Pendientes con filtro y enlace; líneas ya entregadas señaladas en el resultado. Se
   puede publicar sola.
3. **Historia 2 (P2)**: pedido vinculado, cierre al entregar y aviso de Inicio.
4. **Historia 3 (P3)**: «Ya no se espera».
5. **Cierre**: Ayuda, glosario, SPEC y `pnpm lint && pnpm typecheck && pnpm test`, más el e2e.

## Riesgos

| Riesgo                                                                                                                | Tratamiento                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Al vincular pedidos, quitar una línea en la revisión chocaría con la clave ajena                                      | Antes de borrarla se cancela y desvincula su pedido; con prueba                                                      |
| Al desplegar aparecen de golpe recetas antiguas abandonadas                                                           | Es lo pedido (se recuperan las perdidas). Se retiran con «Ya no se espera»                                           |
| Otra rama sin fusionar usa la migración `0027`. Drizzle omite las migraciones con fecha anterior a la última aplicada | Aquí se usa `0028`, con fecha posterior. Fusionar y desplegar antes la `0027`; si no, ponerle una fecha más reciente |
