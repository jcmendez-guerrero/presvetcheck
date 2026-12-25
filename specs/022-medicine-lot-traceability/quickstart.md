# Quickstart: validar la trazabilidad por lote (022)

Contratos: [api.md](contracts/api.md), [ui.md](contracts/ui.md). Datos: [data-model.md](data-model.md).

## Requisitos

specs/020 fusionada en la rama, Node.js 22, pnpm 9 y Docker (solo para `test:int`). No hay migraciones ni variables de
entorno nuevas. Los datos de prueba son siempre inventados.

## Comprobaciones automáticas

```bash
pnpm --filter @mmx/reports test
```

```bash
pnpm --filter @mmx/api test
```

```bash
pnpm --filter @mmx/api openapi
```

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm test:int
```

`pnpm test:int` es obligatorio: las consultas nuevas tienen que pasar en PostgreSQL 16 y no solo en PGlite (specs/012).
El cambio de `openapi.json` solo debe añadir los tres endpoints de trazabilidad.

## Recorrido manual

Con `pnpm demo` y el usuario de prueba «Empleada»:

| #   | Pasos                                                                                                  | Resultado                                                                                |
| --- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| 1   | Recibir 10 envases de un lote; dispensar 2 con receta, vender 1 sin receta y retirar 3. Buscar el lote | Proveedor y albarán correctos; 2, 1 y 3 en sus destinos; saldo 4                         |
| 2   | Escanear (o pegar) el código GS1 de ese envase                                                         | Se abre el recorrido sin pasar por la lista                                              |
| 3   | Buscar por albarán, receta y número de retirada                                                        | El lote sale en las tres búsquedas                                                       |
| 4   | Pulsar «Con receta» en el mapa                                                                         | La tabla muestra solo esa salida                                                         |
| 5   | Con el filtro puesto, imprimir                                                                         | Tabla completa, sin menú ni contactos                                                    |
| 6   | Descargar el Excel                                                                                     | Cuatro hojas, mismos totales, sin datos del propietario; «Entró con» si lo dice la serie |
| 7   | Anular la dispensación y volver al recorrido                                                           | Sigue visible como anulada; saldo 6                                                      |
| 8   | Pedir los contactos sin motivo y con motivo                                                            | Sin motivo no deja; con motivo, nombre y teléfono, sin DNI ni dirección                  |
| 9   | Revisar la auditoría                                                                                   | Una entrada por consulta o descarga, sin nombres ni teléfonos                            |
| 10  | Importar una salida de un lote sin entrada y buscarlo                                                  | «No consta la entrada»; ningún proveedor                                                 |
| 11  | Entrar como «Administración»                                                                           | Ve todo; sin enlaces a recetas ni recepciones, con enlace a retiradas                    |
| 12  | Buscar por código nacional y abrir «Ver el medicamento completo»; descargar el Excel                   | Todos los lotes y «Sin lote» al final; el Excel añade la hoja «Lotes»                    |
| 13  | Escanear un envase cuyo código no lleva lote                                                           | Se abre el medicamento completo                                                          |
| 14  | Recorrer la página solo con teclado y en un ancho de 375 px                                            | Todo se puede usar y leer                                                                |

## Rendimiento (SC-003)

En `packages/reports/test/trazabilidad.int.test.ts`: 50.000 movimientos inventados repartidos en 5 años y 500 medicamentos; 20 búsquedas y 20
recorridos, y otros 20 del medicamento completo con más movimientos (6.500, en 100 lotes). Se acepta si el percentil 95 de cada grupo baja de 3 segundos. Se ejecuta sin otros procesos pesados en
marcha. Lo que tarda la página en mostrar 6.000 movimientos se mide en `apps/web/e2e/trazabilidad.spec.ts`, con la aplicación compilada.

## Prueba con personas (SC-001, SC-002, SC-007)

La hace el equipo de la tienda antes de darla por terminada; no la cubren los tests.
