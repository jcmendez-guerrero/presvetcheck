# Quickstart: comprobar la entrega de un envase más pequeño

## Requisitos

- `pnpm i` y Docker en marcha.
- La muestra `PrescripcionVET.sample.xml` en `fixtures/nomenclator/` (ver su `README.md`). La cargan las pruebas de API.

## Pruebas automáticas

```bash
pnpm --filter @mmx/domain test
```

```bash
pnpm --filter @mmx/api exec vitest run test/dispensacion-formato.test.ts
```

```bash
pnpm --filter @mmx/web exec playwright test e2e/elegir-presentacion.spec.ts
```

```bash
pnpm lint && pnpm typecheck && pnpm test
```

## Comprobación a mano

Con `pnpm dev`, `RETROSPECTIVE_DISPENSATION_MODE=enabled`, `MANUAL_PRESCRIPTION_ENTRY=enabled` y un medicamento con dos
tamaños (140 y 14 en el ejemplo):

1. **Formación**: receta de 1 envase de 140; activar el modo formación con la fecha original. Aparece elegido el de 140. Elegir el
   de 14: indica «hasta 10 envases» y consulta las ventas de ese código nacional. Registrar 3. En el registro de salidas
   constan 3 envases de 14, y la receta queda entregada en parte.
2. **Tope**: volver a la misma receta. El de 14 admite 7 y el de 140 no se puede elegir. Con 8 de 14 se bloquea sin opción de
   forzar.
3. **En vivo**: otra receta de 1 de 140 con existencias de ambos. Elegir el de 14: cambia el lote recomendado, se pide
   confirmar el cambio y no se admiten más envases que los disponibles.
4. **Alta manual**: dar de alta 1 de 140 y registrar 3 de 14 sin confirmaciones. Con 11 en otra alta, queda el aviso.
5. **Cierre**: entregar 3 de 14 marcando «El cliente no quiere el resto». El medicamento consta como entregado; al anular la entrega, vuelve a quedar pendiente.
6. **Sin cambios**: entregar el envase prescrito no pide ningún paso nuevo.
