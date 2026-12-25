# Quickstart: validar las recetas a la espera de pedido

## Preparación

```bash
pnpm i
```

```bash
pnpm dev
```

Con `AUTH_MODE=dev`, `EXTRACTOR=fake` y la semilla cargada (`pnpm db:migrate` y `pnpm db:seed`). Nunca contra servicios
reales.

## Comprobaciones automáticas

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
pnpm test:e2e
```

## Recorridos

| #   | Pasos                                                                                            | Resultado esperado                                                          |
| --- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| 1   | Evaluar una receta sin existencias (resultado «Pedir»), salir sin pulsar nada y abrir Pendientes | Aparece como «No consta pedido»                                             |
| 2   | Reponer existencias, abrir la receta desde la lista y salir sin entregar                         | Sigue en la lista                                                           |
| 3   | Pulsar dos veces «Añadir a lista de pedido»                                                      | Un solo pedido, con los envases que faltan                                  |
| 4   | Finalizar una recepción con ese código nacional                                                  | «Ha llegado», la primera de la lista; Inicio avisa y el enlace lleva a ella |
| 5   | Entregar todo desde la lista                                                                     | Sale de la lista y el aviso de Inicio desaparece                            |
| 6   | Entregar 1 envase de 2                                                                           | Sigue en la lista con 1 envase, como «Pedido» si tenía pedido               |
| 7   | Receta de dos medicamentos: entregar uno, dejar el otro pendiente y reabrirla                    | Solo falta el segundo; el primero sale como «Ya entregado»                  |
| 8   | Anular la entrega del recorrido 5                                                                | Vuelve a la lista                                                           |
| 9   | «Ya no se espera» y reabrir la receta                                                            | No vuelve a la lista; sí vuelve si se añade a la lista de pedido            |
| 10  | Con un pedido abierto, quitar esa línea en la revisión o cambiar su medicamento                  | Se guarda sin error y el pedido queda cancelado                             |
| 11  | Filtrar por parte del número, del nombre sin tildes y del código nacional                        | Solo quedan las coincidencias                                               |

En todos: la respuesta de `GET /api/pendientes` no contiene nombre, teléfono, documento, dirección ni contacto del tutor.

Contratos: [contracts/api.md](contracts/api.md). Condiciones y transiciones: [data-model.md](data-model.md).
