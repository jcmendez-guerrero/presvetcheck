# ADR-19 · Escribir en Siweb360 la salida de las retiradas de medicamentos

- **Estado:** propuesta (pendiente de aprobación de JC)
- **Especificación:** `specs/018-medicine-withdrawal-note/`
- **Constitución:** 1.2.0 (excepción a «la app nunca escribe salidas de stock»)

## Contexto

Las retiradas (caducados, devoluciones a proveedor, alertas sanitarias, roturas, robos) tenían registro en la app
solo si alguien justificaba a mano el movimiento de Siweb360. Ahora se registran con un albarán de retirada numerado
(`RET-AAAA-NNNN`). La salida de stock de esas unidades se hacía siempre a mano en Siweb360, con el riesgo de
olvidarla o de hacerla dos veces.

La constitución prohibía cualquier salida escrita por la app. La dispensación no puede escribir stock: el ticket del
TPV ya lo descuenta. Una retirada, en cambio, no tiene ticket. Si la app no da la salida, nadie la da.

## Decisión

- **Excepción única y por línea.** Solo una línea de retirada con «Actualizar stock en Siweb360» marcada puede
  escribir una salida: un ajuste en modo `delta`, con cantidad negativa, el lote y la caducidad, y la clave
  `MMX-RET-{retirada}-L{línea}` en la nota. La casilla está marcada por defecto. Una línea desmarcada, o una que no
  se pudo encolar, deja un recordatorio para dar la salida a mano. Las retiradas importadas nunca escriben stock.
- **Modo aparte.** `SIWEB_STOCK_WRITE_MODE` admite `off` (por defecto), `entries_only` y `entries_and_withdrawals`.
  Solo el último encola y envía salidas. Con `entries_only` las retiradas quedan como «escritura desactivada».
- **Guarda por operación en el outbox.** `exigirOperacion` deja pasar las entradas (`purchase_receipt`, cantidad
  positiva) y las salidas de retirada solo con el modo `entries_and_withdrawals`. Esas salidas deben tener cantidad
  entera negativa, modo `delta`, un motivo de Siweb360 de retirada (`expiry`, `damage`, `theft`, `return_supplier`,
  `adjustment_negative`) y la clave `MMX-RET-`. Cualquier otra salida (una venta, `sale_shipment`) se rechaza con
  `SIWEB_SALIDAS_PROHIBIDAS`. **Una dispensación nunca escribe stock.**
- **Prueba de escritura con salida.** La prueba de Administración ya revertía la entrada con −1. Ahora además
  comprueba que esa reversión consta en el historial con su nota (`salidaOk`). Sin una prueba con `salidaOk`
  superada en los últimos 30 días, el outbox no envía salidas, aunque el modo lo permita. En producción no se
  activa hasta que esa prueba pase.
- **Mismas garantías que las entradas.** Un *timeout* deja la salida en `needs_reconciliation` y nunca se reenvía
  sola. Un 409 (stock ilimitado) la deja en `failed`. La verificación de envíos dudosos busca la clave en el
  historial con el motivo de la retirada.
- **Vínculo con el historial.** La conciliación nocturna vincula cada salida de Siweb360 con su línea
  (`AUTO_RETIRADA`): por su clave o, si se hizo a mano, por código nacional, lote y unidades, si es posterior
  a la retirada o como mucho `WITHDRAWAL_LINK_WINDOW_DAYS` días anterior (7 por defecto). Una línea sin vínculo pasado ese plazo aparece en Pendientes y en el
  informe semanal. Si la salida no casa sola (en varias veces, para varias líneas o sin lote), una persona la vincula desde «Movimientos sin
  justificar»; la línea sigue pendiente hasta que sus salidas suman todas sus unidades.
- **Anular no devuelve stock solo.** Anular una retirada añade una anulación (no se borra nada) y recuerda las líneas
  que pudieron salir en Siweb360 (por la app o a mano), para comprobarlo y dar la entrada a mano. La conciliación vincula esa entrada a la línea
  anulada (mismo código nacional, lote y unidades), para que no se sume otra vez en el registro de psicótropos. Si vuelve en partes o sin lote, se vincula a mano.

## Consecuencias

- La salida de una retirada deja de depender de la memoria de alguien, sin abrir la puerta a escribir ventas.
- Encender `entries_and_withdrawals` exige una prueba de escritura reciente con salida comprobada.
- La devolución de stock tras anular sigue siendo manual. Automatizarla sería otra excepción a la constitución.
