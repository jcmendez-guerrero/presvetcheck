# Quickstart: Persona destinataria en la trazabilidad por lote

Requisitos: `pnpm i` y `pnpm dev` con `AUTH_MODE=dev`. Usar solo datos inventados.

## Comprobaciones automáticas

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
pnpm test:e2e
```

## Recorrido manual

| #   | Acción                                                              | Resultado esperado                                                        |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Vender sin receta en la tienda sin datos                            | Se registra como antes                                                    |
| 2   | Vender el mismo lote con nombre y teléfono                          | Se registra; con uno solo de los dos no deja confirmar                    |
| 3   | Hacer un pedido online y una dispensación con receta del mismo lote | Se registran como antes                                                   |
| 4   | Abrir el recorrido del lote                                         | Tres destinatarios y una «Persona no identificada»; ningún documento      |
| 5   | Descargar la lista de personas a avisar                             | Cuatro filas; el recuento coincide con la pantalla                        |
| 6   | Anular una entrega y volver a abrir                                 | Sigue en Movimientos; no en el recuento ni en la lista                    |
| 7   | Imprimir y descargar el Excel sin marcar la casilla                 | Sin destinatarios                                                         |
| 8   | Repetir con la casilla marcada                                      | Con destinatarios y «Contiene datos personales»                           |
| 9   | Abrir el medicamento completo                                       | Sin columna de destinatarios                                              |
| 10  | Con la casilla marcada, imprimir desde el menú del navegador        | Sin destinatarios                                                         |
| 11  | Como administración, abrir «Consultas de destinatarios»             | Un apunte por apertura, lista, informe e impresión, sin datos de clientes |
| 12  | Borrar el contacto de la venta del paso 2                           | «Persona no identificada»; la venta sigue y hay un apunte de borrado      |
| 13  | En Registros, todas las salidas con «Incluir datos del propietario» | Las ventas en la tienda no muestran contacto; las online y con receta, sí |

SC-001 se comprueba cronometrando los pasos 4 y 5. Contratos: [api.md](./contracts/api.md) y [ui.md](./contracts/ui.md).
