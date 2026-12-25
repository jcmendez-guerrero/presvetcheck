# Quickstart: validar la funcionalidad

Contrato en [contracts/api.md](contracts/api.md); estados en [data-model.md](data-model.md).

## Preparación

```bash
pnpm i
```

Pruebas automáticas:

```bash
pnpm --filter @mmx/domain test
pnpm --filter @mmx/api exec vitest run test/medicamentos-detectados.test.ts
pnpm --filter @mmx/web exec playwright test e2e/medicamentos-detectados.spec.ts
```

Para probar a mano, `pnpm dev` con `EXTRACTOR=fake` y la receta de ejemplo `demo-dos-medicamentos`.

## Escenarios

1. **Quitar el sobrante (US1)**: en la revisión se lee «Se han detectado 2 medicamentos». Sin responder, «Ver qué
   dispensar» señala cuál falta. Marca el 1 como «Está en la receta» y el 2 como «No está en la receta». El resultado solo
   muestra el 1. Al entregarlo, la receta queda `DISPENSADA`.
2. **Confirmar ambos (US2)**: marca los dos como «Está en la receta». El resultado muestra los dos y se dispensan por
   separado. Con `demo-compania-papel`, de un solo medicamento, no aparece la pregunta.
3. **No lo quiere (US3)**: con los dos confirmados, pulsa «El propietario no lo quiere» en el 2. El aviso explica que la
   receta en papel queda retenida. Al entregar el 1, la receta queda `DISPENSADA` y el 2 aparece como «No entregado: el
   propietario no lo quiere», con persona y fecha.
4. **Renuncia posterior (US3)**: entrega el 1 dejando el 2 pendiente. La receta queda `DISPENSADA_PARCIAL`, con un pedido.
   Marca el 2: el aviso dice que la receta se cerrará y no se podrá deshacer. Al aceptar, el pedido queda `cancelado` y la receta, `DISPENSADA`.
5. **Rechazos en la API**: confirmar omitiendo una línea detectada devuelve `MEDICAMENTOS_SIN_CONFIRMAR`; quitar una línea
   entregada, `MEDICAMENTO_YA_ENTREGADO`; dispensar la no querida, `MEDICAMENTO_NO_DISPENSABLE`.

## Antes de terminar

```bash
pnpm lint && pnpm typecheck && pnpm test
```
