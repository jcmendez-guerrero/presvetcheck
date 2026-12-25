# Quickstart: validar el panel de análisis

## Requisitos

```bash
pnpm i
```

```bash
ANALYTICS_DASHBOARD=enabled pnpm dev
```

Usa solo datos inventados. Reglas en [data-model.md](./data-model.md) y respuestas en
[contracts/api-analisis.md](./contracts/api-analisis.md).

## Pruebas automáticas

```bash
pnpm --filter @mmx/reports test -- analisis localidades
```

```bash
pnpm --filter @mmx/api test -- analisis
```

```bash
pnpm --filter @mmx/web test -- analisis
```

```bash
pnpm test:int
```

```bash
pnpm --filter @mmx/web test:e2e -- analisis
```

```bash
pnpm lint && pnpm typecheck && pnpm test
```

## Recorrido

| #   | Acción                                                                 | Resultado esperado                                 | Spec           |
| --- | ---------------------------------------------------------------------- | -------------------------------------------------- | -------------- |
| 1   | Entrar como empleado y pedir `/api/analisis/actividad`                 | Sin menú; 403                                      | FR-001         |
| 2   | Apagar el interruptor                                                  | Sin menú; 404                                      | FR-002         |
| 3   | Comparar recetas y envases con el registro del mismo periodo           | Coinciden                                          | SC-002         |
| 4   | Receta de A entregada con B                                            | A en recetados, B en dispensados                   | US1-2          |
| 5   | Anular una salida                                                      | Deja de sumar                                      | US1-3          |
| 6   | Entrega pasada registrada hoy                                          | Suma en su mes original                            | US1-4          |
| 7   | Entrega de 10 comprimidos sueltos                                      | Suma receta, no envase                             | Edge case      |
| 8   | Salida importada con «1 caja 20 comprimidos»                           | Suma receta, no envase; aviso con su número        | FR-006         |
| 9   | Filtrar por una localidad de un solo veterinario                       | No se ofrece; por enlace, 400 sin cifras           | US2-2, US2-5   |
| 10  | Filtrar por una localidad con 5 clientes, veterinarios y centros       | Solo sus recetas; filas pequeñas agrupadas         | US2-3          |
| 11  | Venta sin receta con especie                                           | No cuenta en especies                              | US3-2          |
| 12  | Localidades con 2, 5 y 20 titulares                                    | La de 2 no se nombra ni se deduce                  | US4, SC-004    |
| 12b | Una localidad con mínimo en octubre y un solo veterinario en noviembre | Octubre se ve; noviembre y los dos juntos, no      | FR-031, SC-004 |
| 13  | Misma persona con y sin DNI                                            | Cuenta como un titular                             | FR-020         |
| 14  | «Calle Toledo 5, Madrid»                                               | Madrid, nunca Toledo                               | FR-023         |
| 15  | Retirada anulada fuera del periodo                                     | No suma                                            | US5-3          |
| 16  | Descargar localidades de los centros                                   | Mismas cifras; `exportar_analisis` en la auditoría | FR-029         |
| 17  | Hacer fallar localidades                                               | Aviso en ese bloque; el resto funciona             | Edge case      |
| 18  | Recorrer con teclado, lector de pantalla y tableta                     | Todo utilizable                                    | SC-007         |

## Privacidad (SC-003)

La prueba de la API crea titulares con valores únicos reconocibles y busca esos valores en las respuestas, el XLSX, los
errores, las trazas y la auditoría: 0 coincidencias.

## Rendimiento (SC-005)

En `registros.int.test.ts`, dos años con 50.000 salidas cada uno (60.000 recetas y titulares) y la vista «último año», que
lee también el anterior: las tres consultas en paralelo, menos de 3 s en el p95 de 20 repeticiones.

| Fecha      | Equipo                                                 | Carga del equipo | Mediana   | p95       |
| ---------- | ------------------------------------------------------ | ---------------- | --------- | --------- |
| 2026-12-22 | Apple M4 Pro, 24 GB; PostgreSQL 16 en Docker con 2 CPU | ~20–30           | 1,2 s     | 1,6 s     |
| 2026-12-22 | El mismo                                               | ~20–30           | 1,9 s     | 2,6 s     |
| 2026-12-22 | El mismo, versión con localidades de centros           | ~8               | 1,1 s     | 1,7 s     |
| 2026-12-22 | La misma versión, con otras pruebas a la vez           | ~13–40           | 1,3–3,4 s | 2,2–6,5 s |

Con filtro de localidad, 1,2 s como máximo en 5 repeticiones con el equipo tranquilo. El tiempo depende mucho de lo ocupado que
esté el equipo: la prueba falló tres veces con él cargado y pasó al repetirla con él tranquilo. Repite la medida en el entorno de pruebas antes de activar: una
réplica pequeña será más lenta que un portátil.

## Sesión con personas (SC-001 y SC-006)

La veterinaria responsable busca los cinco medicamentos más recetados del último mes: menos de 30 segundos desde que abre
el panel. Después, 5 personas explican la diferencia entre «Más recetados» y «Más dispensados»: aciertan al menos 4.
