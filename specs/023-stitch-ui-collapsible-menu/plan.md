# Implementation Plan: Nuevo estilo visual según Stitch y menú lateral plegable

**Branch**: `023-stitch-ui-collapsible-menu` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/023-stitch-ui-collapsible-menu/spec.md`

## Summary

Cambio solo de `apps/web`, en tres entregas:

1. **Menú plegable**: un estado en `Layout`, guardado en el navegador, que cambia el ancho del menú de 256 a 72 px.
2. **Base visual**: valores nuevos de los tokens, piezas comunes (`Boton`, `Tarjeta`, `Campo`, `Dialogo`, `Pildora`, `.tabla`),
   menú y cabecera.
3. **Pantallas**: sustituir los colores escritos a mano por tokens y ajustar la jerarquía de cada pantalla.

Sin dependencias, migraciones, endpoints ni variables de entorno nuevas. De paso se corrigen tres defectos que el
rediseño dejaría a la vista: el estado de error de los campos no se ve, las bandas regulatorias se solapan con la
cabecera y `useFocusTrap` puede sacar el foco de un diálogo (research D5, D12 y D10).

## Technical Context

**Language/Version**: TypeScript estricto, Node.js 22

**Primary Dependencies**: React 19, TanStack Router, Tailwind CSS 4, lucide-react, fuentes `@fontsource-variable`. Nada nuevo.

**Storage**: `localStorage`, clave `mmx-menu-lateral`

**Testing**: Vitest con `renderToString` (la web no tiene jsdom) y Playwright con API en memoria

**Target Platform**: navegador de escritorio, tableta y teléfono de la farmacia

**Project Type**: aplicación web (monorepo `apps/*` + `packages/*`)

**Performance Goals**: transiciones de 250 ms o menos; sin salto del menú al cargar

**Constraints**: WCAG 2.2 AA, controles de 44 px, letra de 12 px o más, desde 360 px de ancho; sin recursos externos

**Scale/Scope**: 21 rutas (22 si specs/026 entra antes), 28 ficheros con colores a mano, 11 diálogos o paneles, 11 tablas, 2 temas

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

| Principio              | Cumple | Cómo                                                                                                                                 |
| ---------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| I. Calidad             | ✅     | No toca `packages/domain` ni reglas. Sin dependencias nuevas                                                                         |
| II. Pruebas            | ✅     | Dos recorridos de Playwright nuevos y prueba de tokens. Las de comportamiento no se modifican. Sin servicios reales                  |
| III. Datos y seguridad | ✅     | La preferencia no es personal. El forzado conserva casilla, motivo y botón no principal; la API no cambia                            |
| IV. Mantenibilidad     | ✅     | Una sola definición de estilo. Tres PR acotados                                                                                      |
| V. Idioma              | ✅     | Textos nuevos en español europeo claro                                                                                               |
| Trazabilidad           | ✅     | Registros, exportaciones e impresos sin cambios; se comparan los dos impresos (albarán de retirada y trazabilidad) con los de `main` |

**Re-check tras el diseño (Phase 1)**: sin violaciones. No hace falta ADR: no hay decisión de arquitectura.

## Project Structure

### Documentation (this feature)

```text
specs/023-stitch-ui-collapsible-menu/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/ui.md
├── checklists/requirements.md
└── tasks.md             # lo crea /speckit-tasks
```

### Source Code (repository root)

```text
apps/web/
├── src/
│   ├── estilos.css                 # tokens, reglas de campos en @layer base, .tabla
│   ├── estilos.test.ts             # pares nuevos y prohibición de colores sueltos
│   ├── lib/
│   │   ├── preferencias.ts         # nuevo: leer y guardar sin fallar (menú y tema)
│   │   ├── a11y.ts                 # useFocusTrap: función de cierre en una referencia
│   │   └── textos.ts               # clases de estado, si cambian
│   ├── componentes/
│   │   ├── layout.tsx              # estado del menú, ancho máximo, Pagina con descripción
│   │   ├── sidebar.tsx             # plegado y lista compartida con el cajón
│   │   ├── topbar.tsx              # 56 px, buscador ancho
│   │   ├── ui.tsx                  # Dialogo, Pildora y estilo de las piezas
│   │   ├── bandas.tsx, visor-receta.tsx   # posición bajo la cabecera
│   │   └── …                       # resto: paso a tokens
│   └── paginas/                    # todas: paso a tokens y jerarquía
└── e2e/
    ├── helpers.ts                  # función de auditoría
    ├── menu-plegable.spec.ts       # nuevo
    └── estilo-pantallas.spec.ts    # nuevo
SPEC.md                             # §2.1 y §8: estilo y menú plegable
```

**Structure Decision**: se amplían los ficheros existentes de `apps/web`. Solo hay un módulo nuevo, `preferencias.ts`.

## Entregas

| PR  | Contenido                                                                    | Historias | Se puede publicar solo |
| --- | ---------------------------------------------------------------------------- | --------- | ---------------------- |
| 1   | Menú plegable, preferencias, ancho máximo, `useFocusTrap`                    | 1         | Sí                     |
| 2   | Tokens, piezas comunes, diálogos, tablas, menú y cabecera, bandas, auditoría | 2 y 4     | No: habría dos estilos |
| 3   | Pantallas, prohibición de colores sueltos, SPEC                              | 2, 3 y 4  | Sí, junto con el 2     |

Cada fusión en `main` despliega en `dev`, así que el PR 3 se abre contra la rama del PR 2 y ambos entran en `main` a la vez.

Orden de pantallas en el PR 3, por riesgo de uso: flujo de receta (nueva, revisión, resultado, dispensación, sustitución,
venta), recepciones y retiradas, inicio y pendientes, registros, trazabilidad y vademécum, administración, asistente,
ayuda, acceso y teléfono. La auditoría se activa pantalla a pantalla, a medida que se migra cada una.

## Riesgos

| Riesgo                                                          | Medida                                                                                                     |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Conflictos con dos ramas sin fusionar y con specs/025 y 026     | Worktree desde `origin/main`; fusionar antes esas ramas; PR 3 dividido por bloques de pantallas            |
| Mover las reglas de los campos activa clases que hoy no actúan  | Cambio aislado en su propio commit y revisión de todos los formularios en ambos temas                      |
| Una sustitución de color altera un estado regulatorio           | Los tokens de estado no cambian; prueba de contraste y revisión visual por estado                          |
| Cambia un impreso (albarán de retirada o trazabilidad)          | Albarán excluido de la migración, trazabilidad solo cambia en pantalla; comparación de PDF antes y después |
| Pruebas que fijan clases visuales                               | Se actualizan en el mismo PR, sin quitar las de comportamiento                                             |
| Imprimir desde el tema oscuro con los grises nuevos, más claros | Los tokens oscuros solo se aplican en pantalla; el papel usa siempre los claros                            |

**Punto de partida (T001 y T002, 2026-12-22)**: la rama sale de `origin/main`. Siguen sin fusionar
`claude/amazing-bardeen-f5aeb8` (1 commit, 8 ficheros de la web) y `claude/youthful-boyd-6721e8` (4 commits, 15 ficheros de
la web): la que se fusione después tendrá que resolver conflictos. specs/025 y specs/026 no tienen commits propios. Antes de
empezar pasaban lint, tipos, pruebas y e2e.

## Complexity Tracking

Sin violaciones. Una desviación del principio IV: los PR no corresponden a un bloque de SPEC §12.1, porque esa lista recoge
los entregables iniciales y no incluye un rediseño. Cada PR se limita a una entrega de este plan y lo indica en su
descripción.
