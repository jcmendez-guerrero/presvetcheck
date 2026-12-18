# Quickstart: validar el modo formación sin lotes ni existencias actuales

## Requisitos

- `pnpm i`, Docker en marcha (Testcontainers).
- `.env` local con `RETROSPECTIVE_DISPENSATION_MODE=enabled`, `EXTRACTOR=fake`, `AUTH_MODE=dev`.

## Pruebas automáticas

```bash
pnpm --filter @mmx/api exec vitest run test/dispensacion-retrospectiva.test.ts
```

Esperado: pasan los casos nuevos (ver [research.md](research.md) R5) y los existentes de alta manual y en vivo.

```bash
pnpm lint && pnpm typecheck && pnpm test
```

## Validación manual (`pnpm dev`)

1. Con el simulador de Siweb360 de `fixtures/siweb/`, elige un producto con 0 unidades hoy y una venta en una fecha
   pasada.
2. Sube una receta de ese producto, confírmala marcando «Modo formación» con esa fecha.
3. Resultado: la línea no aparece como «Pendiente de stock».
4. Dispensación: no aparece «Lote recomendado»; registra un lote cualquiera y una caducidad posterior a la fecha
   original y anterior a hoy. No se pide motivo y se guarda.
5. Completa el registro: la conciliación de esa fecha empareja la salida con el ticket.
6. Con una receta de antibiótico de plazo 10 días emitida antes de la fecha original y caducada hoy, repite los pasos
   2–4: no aparece «Receta caducada». Con una fecha original posterior al plazo, sí aparece y bloquea.
7. Repite el paso 2 sin marcar «Modo formación»: la línea sigue en «Pendiente de stock» (en vivo sin cambios).

Contrato: [contracts/comportamiento-api.md](contracts/comportamiento-api.md).
