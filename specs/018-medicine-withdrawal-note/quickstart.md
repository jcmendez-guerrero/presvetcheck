# Quickstart: validar el albarán de retirada (018)

Datos y servicios de prueba únicamente: `AUTH_MODE=dev`, Siweb360 simulado (MSW) y la caché de CIMAVet del seed.

## Preparación

```bash
pnpm i
pnpm dev            # PostgreSQL + Azurite, API y web
pnpm db:migrate && pnpm db:seed
```

En `.env` local: `SIWEB_STOCK_WRITE_MODE=off` para los escenarios 1–3 y `entries_and_withdrawals` para el 4.

## Escenarios

1. **Alta con relleno** (US1). Con una recepción finalizada del seed, abre «Retiradas» → «Nueva retirada», escanea
   su código nacional, elige su lote. Esperado: nombre de CIMAVet bloqueado, caducidad y proveedor rellenos, casilla
   «Actualizar stock en Siweb360» marcada. Confirma 2 envases por «Caducado»: número `RET-2026-0001`, albarán
   imprimible, recordatorio de dar la salida (escritura desactivada).
2. **Validaciones** (US1, edge cases). «Alerta sanitaria» sin referencia → error; dos proveedores con «Devolución a
   proveedor» → error; CN inexistente → «solo se pueden retirar medicamentos registrados».
3. **Registros** (US2). `Registros → Bajas` del día: una BAJA con caducidad, proveedor y referencia `RET-…`. Anula la
   retirada: aparece la ANULACIÓN BAJA y la original sigue.
4. **Escritura y vínculo** (US2). Con `entries_and_withdrawals` y una prueba de escritura vigente simulada, confirma
   otra retirada con la casilla marcada y ejecuta `pnpm worker outbox-dispatcher` y `pnpm worker sales-reconciliation`
   contra el MSW: el ajuste lleva `quantity < 0` y `notes = MMX-RET-…-L1`, y el movimiento queda `AUTO_RETIRADA`, fuera de
   «Movimientos sin justificar».
5. **Importación** (US4). `Registros → Importar anteriores → Retiradas`: sube la plantilla con 5 filas (una con CN
   inexistente). Esperado: error en esa fila; tras corregirla, 5 líneas «importado» en el registro de bajas; anular la
   importación las anula todas.

## Comprobaciones automáticas

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm test:int       # migración 0024, numeración concurrente, trigger de solo inserción
```

Las pruebas de dominio cubren el emparejamiento sin clave (lote con espacios y mayúsculas, más de 7 días antes o después, dos líneas
iguales, una venta `sale_shipment` que no debe vincularse) y la guarda del outbox (una salida que no es retirada sigue
dando `SIWEB_SALIDAS_PROHIBIDAS`).
