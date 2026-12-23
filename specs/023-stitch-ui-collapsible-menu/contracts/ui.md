# Contrato de interfaz: estilo común y menú lateral

## 1. Tokens (`apps/web/src/estilos.css`)

Única fuente de color. Los que no aparecen conservan su valor.

| Token                 | Claro     | Oscuro    | Uso                        | Contraste mínimo medido      |
| --------------------- | --------- | --------- | -------------------------- | ---------------------------- |
| `fondo`               | `#f2f8f9` | `#00171d` | Lienzo                     |                              |
| `superficie`          | `#ffffff` | `#042630` | Tarjetas, diálogos, campos |                              |
| `menu` (nuevo)        | `#ffffff` | `#002028` | Menú lateral y cabecera    |                              |
| `texto`               | `#002028` | `#e2f2f7` | Texto principal            | 15,8 / 13,8                  |
| `texto-atenuado`      | `#475569` | `#9bb8c2` | Texto de apoyo y rótulos   | 7,1 / 7,6                    |
| `marca`               | `#016581` | `#4cc3e6` | Títulos, iconos, enlaces   | 6,2 / 7,7                    |
| `accion` (nuevo)      | `#016581` | `#016581` | Fondo del botón principal  |                              |
| `accion-hover`        | `#015167` | `#017494` | Botón principal al pasar   | 8,4 / 4,8 con `sobre-accion` |
| `sobre-accion`        | `#ffffff` | `#e2f6ff` | Texto sobre `accion`       | 6,6 / 5,9                    |
| `secundario` (nuevo)  | `#d4f3fe` | `#052c36` | Fondo del botón secundario | 5,7 / 7,2 con `marca`        |
| `borde-campo` (nuevo) | `#6f787d` | `#7e9da8` | Contorno de campos         | 4,2 / 5,5 (mínimo 3)         |

Los colores de estado regulatorio (texto y fondo), `dorado` y las primitivas `mmx-*` no cambian: los fija SPEC §2.1. `estilos.test.ts` comprueba todos los pares.

**Prohibido en `.tsx` y en `lib/`** (lo comprueba una prueba): `slate-*`, `gray-*` y demás paletas de Tailwind, `bg-white`,
colores hexadecimales y tamaños de letra menores de 12 px. Únicas excepciones: el albarán impreso
(`retirada-albaran.tsx`), las clases `print:` de `trazabilidad.tsx`, el fondo del código QR y el velo negro de la cámara.

El icono «i» de ayuda va dentro del rótulo de un campo: su zona pulsable es de 24 px (WCAG 2.5.8), porque con 44 px taparía
el campo de debajo.

## 2. Sustituciones

| Antes                                                | Después                       |
| ---------------------------------------------------- | ----------------------------- |
| `bg-white dark:bg-superficie`                        | `bg-superficie`               |
| `border-slate-200/90 dark:border-white/10`           | `border-borde`                |
| `text-slate-400`, `text-slate-500`, `text-slate-600` | `text-texto-atenuado`         |
| `text-slate-700`, `text-slate-800`                   | `text-texto`                  |
| `bg-slate-50`, `bg-slate-100`                        | `bg-fondo`                    |
| `text-marca dark:text-acento`                        | `text-marca`                  |
| `bg-marca text-white … dark:text-mmx-noche`          | `bg-accion text-sobre-accion` |
| `rounded-2xl` en tarjetas y diálogos                 | `rounded-xl`                  |
| `rounded-xl` en botones y campos                     | `rounded-lg`                  |

La tabla guía la revisión fichero a fichero; no es una sustitución ciega.

## 3. Piezas comunes (`componentes/ui.tsx` y `componentes/layout.tsx`)

| Pieza           | Contrato                                                                                                                   |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `Boton`         | Mismas propiedades. `principal` = `accion`; `secundario` = fondo `secundario` sin borde grueso; `peligro` = rojo           |
| `Tarjeta`       | Mismas propiedades. 12 px de esquina, sombra suave                                                                         |
| `Campo`         | Mismas propiedades. El error y «Revisar» se ven en borde y fondo, además de en texto                                       |
| `Mensaje`       | Mismas propiedades. Añade el icono de su tipo, que no se imprime (`print:hidden`)                                          |
| `Pagina`        | Añade `descripcion` opcional bajo el título                                                                                |
| `Dialogo` nuevo | `titulo`, `icono?`, `pie`, `children`, `alEscape?`, `rol?`. Retiene y devuelve el foco. Sin `alEscape`, Escape no cierra   |
| `Pildora` nueva | `tono` (los cinco estados y neutro), `icono`, `children`. Siempre con icono y texto                                        |
| `.tabla`        | Clase CSS: cabecera tenue en mayúsculas de 12 px, celdas de 14 px, separadores y fila resaltada. Va en `@layer components` |

En `Dialogo`, el título y el pie quedan fijos y se desplaza el cuerpo. Con menos de 576 px de alto se desplaza el panel entero.

`EstadoDecision` conserva `data-decision` y sus textos. Ningún `data-testid`, `role`, `id` ni texto visible existente
cambia de nombre.

## 4. Menú lateral

| Aspecto       | Desplegado                            | Plegado                                          |
| ------------- | ------------------------------------- | ------------------------------------------------ |
| Ancho         | 256 px                                | 72 px                                            |
| Marca         | Logotipo y número de registro         | Isotipo (`/favicon.png`), con el mismo destino   |
| Grupos        | Rótulo                                | Línea separadora; el rótulo sigue para el lector |
| Opción        | Icono y texto                         | Icono; el texto sale al pasar o enfocar          |
| Opción actual | `aria-current`, fondo y barra lateral | Igual                                            |
| Botón         | «Plegar menú», `aria-expanded="true"` | «Desplegar menú», `aria-expanded="false"`        |

- El botón está en la cabecera del menú, fuera de la zona desplazable, y lleva `aria-controls` hacia la navegación.
- Navegación: sigue siendo `navigation` con nombre «Navegación principal».
- Animación del ancho: 200 ms, anulada por la regla existente de movimiento reducido.
- Escape oculta la etiqueta emergente sin mover el foco.
- El cajón de menos de 1024 px no cambia de comportamiento. Comparte la lista de opciones con el menú fijo.
