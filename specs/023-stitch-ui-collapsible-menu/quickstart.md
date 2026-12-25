# Quickstart: comprobar el estilo nuevo y el menú plegable

## Preparación

```bash
pnpm i
```

```bash
pnpm demo
```

Modo de desarrollo con lectura de recetas simulada. La primera vez descarga el
Nomenclátor público; las pruebas automáticas no llaman a ningún servicio.

## Comprobaciones automáticas

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
pnpm test:e2e
```

| Prueba                                    | Demuestra                                                            | Requisitos                      |
| ----------------------------------------- | -------------------------------------------------------------------- | ------------------------------- |
| `src/estilos.test.ts`                     | Contraste de todos los pares de tokens y ausencia de colores sueltos | FR-010, FR-013, FR-017          |
| `e2e/menu-plegable.spec.ts` (nueva)       | Historia 1 completa                                                  | FR-001 a FR-008                 |
| `e2e/estilo-pantallas.spec.ts` (nueva)    | Contraste, letra, tamaño táctil y desbordamiento en todas las rutas  | FR-016 a FR-021, SC-005, SC-006 |
| `e2e/bandas.spec.ts`                      | Las bandas fijas no se tapan entre sí ni tapan el foco               | FR-019, FR-023                  |
| `e2e/humo.spec.ts` y las demás existentes | Los flujos no cambian                                                | FR-022, SC-007                  |

## Recorrido manual

1. **Plegar**: a 1280 px, pulsar «Plegar menú». El contenido gana 184 px. Recargar: sigue plegado y sin salto.
2. **Nombres**: pasar el ratón y tabular por los iconos con la ventana a 500 px de alto y el menú desplazado. Cada nombre
   sale a la altura de su icono. Escape lo oculta.
3. **Escáner**: en dispensación, plegar con el ratón y leer un envase sin tocar nada más. La lectura entra.
4. **Formulario**: en revisión de receta, cambiar un dato sin guardar y plegar. El dato sigue.
5. **Cajón**: estrechar a 900 px con el menú plegado. El botón de menú abre el cajón con textos. Ensanchar: plegado.
6. **Roles**: repetir con empleado, veterinaria responsable y administración. Mismas opciones que antes.
7. **Bandas**: en una sustitución y en un psicótropo, desplazar la página. La banda se queda debajo de la cabecera.
8. **Error en un campo**: dejar un campo obligatorio vacío. Se ven el borde, el fondo y el texto de error.
9. **Forzado**: escribir un motivo y pulsar Escape. No se cierra ni se pierde el texto.
10. **Impresión**: imprimir un albarán de retirada y un recorrido de trazabilidad con avisos, en claro, en oscuro y con el menú en ambos estados. Comparar cada PDF con uno hecho desde `main`: debe ser igual.
11. **Sin almacenamiento**: bloquear los datos del sitio en el navegador. La app arranca con el menú desplegado.

## Resultado de las comprobaciones (2026-12-22)

- **Teclado**: receta → revisión → resultado → dispensación registrada, de principio a fin sin ratón a 1280 × 800. En los ocho
  controles que se usan, el foco se ve y nada lo tapa. Elegir el fichero de la receta se simuló, porque lo abre el sistema.
- **Impresos**: albarán y recorrido con avisos, en claro y en oscuro, comparados con los de `main`: mismo contenido y mismo
  diseño. Desde el tema oscuro, los avisos del recorrido salen ahora con el color del tema claro (antes, amarillo pálido).
- **Pendiente de una persona**: recorrido con VoiceOver (T067), lector físico y cámara real, y el visto bueno de la farmacia.

## Aprobación (SC-004 y SC-008)

Capturas de todas las rutas en claro y en oscuro junto a su referencia de Stitch, revisadas contra la tabla de rasgos del
[spec](./spec.md). Usar solo datos de prueba. La persona responsable de la farmacia aprueba inicio, resultado,
dispensación y recepciones antes de publicar.
