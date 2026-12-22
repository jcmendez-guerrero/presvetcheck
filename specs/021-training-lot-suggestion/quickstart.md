# Quickstart: validar el lote propuesto

Reglas en [data-model.md](data-model.md); respuestas y estados de pantalla en
[contracts/lotes-vendidos.md](contracts/lotes-vendidos.md).

## Pruebas automáticas

Ninguna llama a Siweb360 real.

```bash
pnpm --filter @mmx/domain test
```

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
pnpm test:e2e
```

## Escenarios

Con `RETROSPECTIVE_DISPENSATION_MODE=enabled`. Las pruebas de API usan un cliente de Siweb360 simulado; las de navegador
interceptan la consulta (research R10):

1. **Un lote**: una venta de B2026, caducidad 2027-06-30. Se propone; hasta confirmarlo no se puede registrar. Al
   confirmar y registrar, la dispensación queda con `ventas_dia` y la evidencia contiene el lote.
2. **Varios lotes**: A2026 y B2026. Salen ambos, ninguno elegido; se guarda el elegido.
3. **Venta sin lote**: se explica la causa y se registra a mano.
4. **Un lote y otra venta sin lote**: se ofrece la opción, pero no como propuesta.
5. **Otro lote**: se registra uno no vendido ese día; aparece el aviso y no se pide motivo.
6. **Dato manipulado**: enviar `ventas_dia` con un lote no vendido, en vivo o en alta manual devuelve `VALIDACION`.
7. **Siweb360 caído**: la pantalla ofrece reintentar; no dice que no hubo ventas.
8. **Cambio de fecha**: desaparece el lote confirmado; permanece el escaneado.
9. **Sustitución**: los lotes son los del sustituto entregado.
10. **Regresión**: en vivo sigue el lote FEFO; el alta manual no muestra la tarjeta.
11. **Sustituir lo confirmado**: con 1 envase pedido y B2026 confirmado, escanear C2026 deja solo C2026.
12. **Exceso**: confirmar un lote con 1 envase vendido y subirlo a 2 guarda 1 como `ventas_dia` y 1 como `manual`.

## Comprobación previa con datos reales

Hecha el 2026-12-19; resultado en [research.md](research.md), R9.
