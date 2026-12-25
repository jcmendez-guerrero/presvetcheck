# Quickstart: validar la consulta justificada del DNI

## Preparación

```bash
pnpm i
```

```bash
pnpm dev
```

```bash
pnpm db:migrate && pnpm db:seed
```

Con `AUTH_MODE=dev`, la barra superior permite elegir usuario y activar el doble factor simulado. Usa solo datos de
prueba, como el DNI `12345678Z`.

## Escenarios

| # | Pasos | Resultado esperado |
| --- | --- | --- |
| 1 | Como empleada, dispensa un psicótropo con DNI de quien retira. Como administración con doble factor, Registros → «Todas las salidas» → «Ver DNI completo», con motivo y referencia | Se ven los DNI separados por persona; a los 2 minutos se ocultan |
| 2 | Repite sin doble factor, y luego como empleada y como veterinaria llamando a la API | 403 y un apunte «denegada» por intento |
| 3 | Escribe `12345678Z` en la referencia | No se acepta, y el mensaje no repite el DNI |
| 4 | Exporta un periodo con dos medicamentos, acotando a uno | El recuento coincide; el fichero solo trae ese medicamento |
| 5 | Pide `/api/registros/salidas?…&incluirPropietario=1&dniCompleto=1` como administración con doble factor | El DNI sale enmascarado |
| 6 | Abre la ficha de una receta antes y después de dispensarla | Completo antes; después, enmascarado también en el texto leído |
| 7 | En una receta dispensada, completa el registro sin tocar el DNI y consúltalo después por la vía controlada | El DNI sigue entero |
| 8 | Dispensa en parte una receta de dos líneas, vuelve a confirmarla y dispensa el resto | El DNI sigue entero |
| 9 | Como veterinaria responsable, abre «Consultas de DNI» | Aparecen las anteriores, sin ningún DNI |
| 10 | Vende online con un pasaporte, y luego escribe `12345678A` como «otro documento» | El pasaporte se acepta; el DNI con la letra mal, no |

## Comprobación automática

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
pnpm test:int
```

La prueba decisiva para SC-004 busca el DNI de prueba en **todo** `audit_event`, en la lista de consultas y en los
registros técnicos, y no lo encuentra. El reporte semanal solo lleva recuentos. Para FR-014, una prueba hace fallar el apunte y comprueba que la respuesta no contiene el DNI.
