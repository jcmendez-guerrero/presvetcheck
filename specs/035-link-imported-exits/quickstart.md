# Quickstart: Vincular los movimientos de Siweb360 a las salidas importadas

## Pruebas automáticas

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
pnpm --filter @mmx/siweb test:int
```

```bash
pnpm --filter @mmx/web test:e2e movimientos-siweb
```

`test:int` necesita Docker.

## Comprobación a mano

En local con `pnpm dev`, `ENTRY_CUTOVER_DATE` puesta y movimientos de prueba. Nunca con datos reales.

1. Importa en Registros un fichero con una salida de 1 unidad del mismo código nacional y día que una salida sin
   justificar.
2. En Pendientes, elige vincular esa salida. **Esperado**: aparece con «· importado».
3. Escribe una nota y guarda. **Esperado**: deja la lista y el registro de bajas no cambia.
4. Abre otra salida del mismo medicamento y día. **Esperado**: la salida importada ya no se ofrece.
5. Anula la importación. **Esperado**: el movimiento del paso 3 vuelve a la lista.
6. Registra hoy una entrega de un día anterior y abre la salida de aquel día. **Esperado**: se ofrece con la fecha de
   entrega.

Contrato en [contracts/api.md](./contracts/api.md) y reglas en [data-model.md](./data-model.md).

## Tras publicar

En el entorno donde se vio el fallo, abre una de las salidas pendientes. Si sigue sin ofrecer nada, compara su código
nacional y su día con los de la fila del registro.
