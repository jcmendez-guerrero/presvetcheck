# Research: Nuevo estilo visual y menú lateral plegable

Inventario hecho sobre `origin/main` en `c6066c6` (2026-12-22), no sobre `chore/np-alta-manual-recetas`, que va por
detrás en unas 2.300 líneas de `apps/web`. Los colores se han medido en las pantallas de Stitch renderizadas.

## Punto de partida

| Qué                                             | Cuánto                                                                                   |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Rutas                                           | 21                                                                                       |
| Opciones del menú                               | 13 en 4 grupos                                                                           |
| Clases `slate-*` escritas a mano                | 301 en 28 ficheros                                                                       |
| Clases `dark:`                                  | 433 en 28 ficheros; un tercio en `inicio.tsx`                                            |
| `bg-white` directo                              | 43 en 14 ficheros                                                                        |
| Colores de paleta suelta (`green-700`, `red-…`) | 17 en 5 ficheros                                                                         |
| Textos de 10 u 11 px                            | 17 en 6 ficheros                                                                         |
| Diálogos y paneles                              | 11; tres sin retención de foco (forzado, ticket, sustitución manual) y también la cámara |
| Tablas                                          | 11 en 10 ficheros                                                                        |

## D1. Colores: cambiar los tokens y usar solo nombres semánticos

- **Decision**: actualizar los valores de `apps/web/src/estilos.css` y sustituir en los componentes `slate-*`, `bg-white`
  y la paleta suelta por tokens (`bg-superficie`, `border-borde`, `text-texto-atenuado`…). Los tokens ya cambian solos
  en oscuro, así que la mayoría de las clases `dark:` se borran.
- **Rationale**: es lo que pide FR-010 y deja menos código. Una prueba impide que vuelvan los colores sueltos.
- **Alternatives considered**: redefinir la escala `slate` de Tailwind (cambia todo de golpe, pero `slate-400` dejaría de
  significar lo que dice); configurar una segunda hoja de estilos (dos definiciones de lo mismo).

## D2. Separar el color de acción del color de marca

- **Decision**: añadir `accion`, `accion-hover` y `sobre-accion`. `marca` queda para títulos, iconos y enlaces.
- **Rationale**: en oscuro, Stitch usa turquesa claro para los títulos y petróleo con texto claro para los botones. Hoy
  `marca` hace los dos papeles, y por eso cada botón necesita `dark:text-mmx-noche`.
- **Alternatives considered**: dejar el botón oscuro turquesa actual (menos cambio, pero no sigue la referencia, FR-012).

## D3. Colores de estado regulatorio

- **Decision**: no cambian. Se conservan texto y fondo de los cinco estados, y también el azul petróleo `#016581` como color
  de marca en claro.
- **Rationale**: SPEC §2.1 fija esos valores exactos y ya cumplen el contraste. Además, el ámbar de Stitch da 3,08:1 sobre
  su fondo. De Stitch se adopta la forma de la píldora, no sus tonos (FR-013, FR-016).
- **Alternatives considered**: los fondos más suaves de Stitch (obligaría a cambiar SPEC §2.1 por una diferencia mínima); el
  título en `#004c62` de sus pantallas (se aparta del manual de marca).

## D4. Tamaños de letra, controles y esquinas

- **Decision**: lectura, campos y tablas a 14 px o más; rótulos a 12 px o más; título de página a 24 px. Tarjetas con
  `rounded-xl` (12 px) y controles con `rounded-lg` (8 px). Se añade `min-width: 44px` a la regla global de `button`.
- **Rationale**: Stitch usa 10, 12 y 13 px, por debajo de FR-018. La regla global ya garantiza 44 px de alto (gana a las
  clases `h-8`), pero no de ancho: el selector de tema mide hoy 32 px de ancho por opción.

## D5. Bordes de los campos y estado de error

- **Decision**: token nuevo `borde-campo` con contraste de al menos 3:1 y mover las reglas de color de
  `input, select, textarea` a `@layer base`. La regla de altura mínima se queda fuera de las capas.
- **Rationale**: hay un defecto real. Esas reglas están fuera de las capas de Tailwind y ganan a cualquier clase, así que
  el borde y el fondo que `Campo` pone en error o en «Revisar» nunca se ven. Comprobado con un caso mínimo. Además, el
  borde actual da 1,23:1.
- **Cuidado**: al mover las reglas empiezan a actuar clases que hoy no hacen nada. Hay que revisar todos los formularios.

## D6. Cómo se pliega el menú

- **Decision**: el estado vive en `Layout`, al lado del tema, y se pasa a `Sidebar`. La misma lista se dibuja con otro
  ancho: 256 px desplegado y 72 px plegado. El ancho del contenido se adapta solo porque ya es una fila flexible.
- **Rationale**: un solo árbol conserva el foco y no desmonta la página (FR-007). La app se dibuja en el navegador, así
  que leer la preferencia en el estado inicial evita el salto al cargar (FR-005) sin tocar `index.html`.
- **Alternatives considered**: solo CSS con una clase en `<html>` (haría falta otro guion previo y no daría
  `aria-expanded`); dos componentes de menú (duplicación).

## D7. Nombre de cada opción con el menú plegado

- **Decision**: el texto del enlace sigue en el documento y, plegado, se convierte en la etiqueta emergente: posición fija
  a la derecha del menú, con la altura medida al pasar el ratón, al enfocar y al desplazar el menú. Escape la oculta.
- **Rationale**: el nombre accesible no cambia, y las pruebas que buscan el enlace por su nombre siguen valiendo.
  Probado en Chromium: la versión solo con CSS queda descolocada tantos píxeles como se haya desplazado el menú; con la
  altura medida coincide con ratón, con Tab y con desplazamiento.
- **Alternatives considered**: atributo `title` (no sale con teclado); posicionamiento por anclas de CSS (soporte aún
  desigual para los navegadores admitidos en specs/007); una librería de tooltips (dependencia para pocas líneas).

## D8. No perder el foco del escáner

- **Decision**: el botón de plegar cancela la acción por defecto de `mousedown`.
- **Rationale**: así el foco no se mueve con ratón o dedo, y con teclado se queda en el botón. Probado: se escribe «ab», se
  pulsa el botón y se escribe «cd», y el campo contiene «abcd».
- **Alternatives considered**: enfocar `#campo-escaneo` después (sacaría el foco de otro campo a medio rellenar).

## D9. Ancho del contenido

- **Decision**: subir el máximo de las páginas normales de `max-w-6xl` (1152 px) a `max-w-7xl` (1280 px), el de Stitch.
- **Rationale**: a 1280 px, plegar deja 1208 px libres. Con el máximo actual solo se aprovecharían 128 px, menos de los
  170 de SC-001. Con el nuevo se aprovechan los 184.

## D10. Diálogos

- **Decision**: un componente `Dialogo` en `ui.tsx` (icono, título, cuerpo desplazable y pie fijo) para los seis diálogos
  centrados: forzado, ticket, sustitución manual, copiar fila, usar el móvil y sesión caducada. Ficha del medicamento, asistente, cajón del menú, buscador y cámara conservan su estructura y reciben el estilo; la
  cámara añade además la retención de foco.
- **Escape**: se cierra solo donde ya se cierra hoy. Forzado, ticket y sustitución manual siguen sin cerrarse con Escape
  para no perder un motivo a medio escribir.
- **Corrección previa**: `useFocusTrap` se reinicia cuando cambia la función de cierre y devuelve el foco al botón de
  origen. Si se pasa una función en línea, escribir en el diálogo sacaría el foco. Se guarda la función en una
  referencia dentro del hook, que arregla a todos los que lo usan.
- **Alternatives considered**: el elemento nativo `<dialog>` (válido, pero la casa ya tiene su hook con pruebas).

## D11. Tablas

- **Decision**: una clase `.tabla` en `estilos.css` para cabecera, celdas, separadores y resaltado, aplicada a las tablas
  de la app. No se crea un componente. Queda excluida la del albarán impreso, y en trazabilidad solo se aplica en pantalla.
- **Rationale**: las tablas ya tienen estructuras distintas y solo comparten aspecto. specs/025 cambia su comportamiento
  (filas alternas, columnas fijas) con utilidades de Tailwind: `.tabla` va en `@layer components` para no anularlas, que es
  el mismo problema de D5.

## D12. Bandas y visor bajo la cabecera fija

- **Decision**: colocar las bandas de sustitución y psicótropo y el visor de la receta por debajo de la cabecera, con la
  variable `--altura-cabecera` que ya usa `scroll-padding-top`. La cabecera pasa de 64 a 56 px.
- **Rationale**: hoy se quedan fijas a 8 o 16 px del borde superior, en la misma zona que la cabecera, y se solapan con
  ella. Son avisos regulatorios (FR-023, FR-019).

## D13. Comprobación automática

- **Decision**: una función de auditoría en `e2e/helpers.ts` que mide contraste, tamaño de letra, tamaño táctil y
  desbordamiento, y un recorrido por todas las rutas en ambos temas, anchos y estados del menú. Se reutilizan
  `contrastRatio` y `compositeColor`, que ya existen. Las rutas con identificador se auditan dentro de un flujo real.
- **Alternatives considered**: axe-core (dependencia nueva; no mide el mínimo de letra ni los 44 px del proyecto);
  comparación de capturas (frágil entre sistemas y no hay nada parecido en el repositorio).

## D14. Pruebas existentes que comprueban clases

- **Decision**: actualizar las que fijan clases visuales (`ui.test`, `inicio.test`, `inicio-adversarial`,
  `layout-adversarial`) para que comprueben el token nuevo. No se tocan sus comprobaciones de comportamiento, y ninguna
  se elimina sin sustituta.

## D15. Rama y convivencia con otros trabajos

- **Decision**: implementar en un worktree propio creado desde `origin/main`.
- **Rationale**: esta carpeta la usan varias sesiones a la vez y la rama actual está atrasada. Hay dos ramas sin fusionar
  que tocan las mismas pantallas: `claude/amazing-bardeen-f5aeb8` (recetas en espera: inicio, pendientes, resultado) y
  `claude/youthful-boyd-6721e8` (consulta del DNI: dispensación, revisión, venta, registros). Conviene fusionarlas antes
  de migrar esas pantallas. La prueba de D1 detectará lo que llegue después con el estilo viejo.
