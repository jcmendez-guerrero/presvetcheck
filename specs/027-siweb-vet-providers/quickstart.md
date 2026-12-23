# Quickstart: validar la funcionalidad 027

Todo se prueba con simuladores. **Ningún paso llama a Siweb360 real**, salvo el último apartado, que es manual.

## Preparación

```bash
pnpm i
```

```bash
pnpm db:migrate
```

```bash
pnpm dev
```

En `.env`: `AUTH_MODE=dev`, `EXTRACTOR=fake`. Para los envíos, `SIWEB_BASE_URL` apunta a un simulador local, con
`SIWEB_STOCK_WRITE_MODE=entries_only` y `SIWEB_CONTACTS_WRITE=true`.

## Comprobaciones automáticas

Turbo ejecuta los paquetes en paralelo:

```bash
pnpm turbo run test --filter=@mmx/domain --filter=@mmx/shared --filter=@mmx/siweb --filter=@mmx/reports
```

```bash
pnpm turbo run test --filter=@mmx/api --filter=@mmx/worker --filter=@mmx/web
```

La migración y la retención se comprueban además con PostgreSQL real:

```bash
pnpm test:int
```

Antes de cerrar cada entrega:

```bash
pnpm lint && pnpm typecheck && pnpm test
```

## Escenarios

| #   | Pasos                                                                                                    | Resultado esperado                                                 | Historia |
| --- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------- |
| 1   | Dispensar con receta de la clínica A; confirmar otra del mismo veterinario con B; exportar salidas       | La primera muestra A y la segunda B                                | US1      |
| 2   | Confirmar una receta sin teléfono de un veterinario que ya lo tenía                                      | La ficha conserva el teléfono                                      | US1      |
| 3   | Confirmar con veterinario y clínica nuevos y completos                                                   | Dos proveedores, cada uno con su bloque de notas                   | US2      |
| 4   | Repetir con otra receta igual                                                                            | Ninguna escritura                                                  | US2      |
| 5   | Cortar la respuesta del `POST`                                                                           | «Por comprobar»; una segunda pasada no crea otro                   | US2      |
| 6   | Fallar el `PUT` tras el `POST` y pulsar «Reintentar»                                                     | Se completa el mismo contacto                                      | US2      |
| 7   | Confirmar sin colegio                                                                                    | Ningún contacto; pendiente «Falta el colegio»                      | US2      |
| 8   | Rellenar el teléfono desde la ficha y evaluar                                                            | Sigue el aviso «falta el teléfono en la receta»                    | US3      |
| 9   | Contacto con el mismo nombre y sin más datos                                                             | «Dudoso»; no se crea ni se relaciona                               | US3      |
| 10  | Receta de un veterinario conocido con otra clínica; probar las tres decisiones                           | Relaciones según lo elegido; la clínica solo se envía si se acepta | US4      |
| 11  | La misma clínica con otras mayúsculas o tildes                                                           | Sin diferencia                                                     | US4      |
| 12  | Conciliar con teléfono distinto, hueco y contacto eliminado; repetir                                     | Una diferencia, un hueco completado, un aviso; sin duplicados      | US5      |
| 13  | Conciliar con un detalle sin `notas` ni `direccion`                                                      | «No comparables»; no se escriben notas ajenas                      | US5      |
| 14  | Confirmar en modo formación (un alta manual, en cambio, sí se trata)                                     | Nada cambia en fichas, relaciones ni outbox                        | FR-024   |
| 15  | Abrir una recepción después del 3                                                                        | No aparecen como distribuidores                                    | FR-011   |
| 16  | `SIWEB_CONTACTS_WRITE=false` y repetir 3 y 10                                                            | Nada se encola; la diferencia de clínica sí se abre                | FR-022   |
| 17  | Despachador de **stock** con un contacto pendiente en la cola                                            | La fila de contacto no cambia                                      | R3       |
| 18  | Confirmar a la vez dos recetas de veterinarios distintos con la misma clínica nueva                      | Una clínica y un proveedor                                         | US2      |
| 19  | Rellenar la clínica desde la ficha, dispensar y exportar salidas; repetir marcando «Consta en la receta» | Vacía la primera vez, con la clínica la segunda                    | US3      |

La conciliación también se lanza así:

```bash
pnpm worker siweb-contacts-reconciliation
```

## Activación en el entorno real (manual, administración)

1. Actualizar el RAT.
2. Ejecutar la prueba de contactos. Crea un contacto `TEST-PRESVETCHECK` que la API no permite borrar.
3. Comprobar en el resultado que las notas se leen igual que se escribieron y que
   `tipo_relacion` es `Proveedor`. Abrir el contacto en la pantalla de Siweb360 y ver si figura como proveedor. Añadir una
   respuesta anonimizada a `fixtures/siweb/` y los campos no documentados a `docs/ref/`.
4. Activar `SIWEB_CONTACTS_WRITE` y revisar las primeras altas en Siweb360.
