# Contrato: comportamiento de la API en modo formación

Sin endpoints nuevos ni cambios incompatibles.

## POST /api/recetas/:id/evaluar

- Cuerpo: añade `retrospectivo?: boolean` (opcional) a `EvaluarBody`. Si se indica, manda sobre el modo de la
  confirmación (la pantalla de dispensación lo envía siempre); si no, cuenta el modo con que se confirmó la receta.
- La dispensación evalúa siempre con su propio `modo`: una receta confirmada en formación y dispensada en vivo se valora
  hoy (validez y existencias actuales).
- Si el modo resultante es formación y `RETROSPECTIVE_DISPENSATION_MODE = enabled`:
  - la decisión de la línea no depende de las existencias actuales (nunca `PENDIENTE_STOCK` por falta de stock);
  - `evidencias.lotes.recomendado` no se rellena con stock real;
  - la validez de la receta se valora en la fecha original (`fechaReferencia` de la respuesta = fecha original).
- `FECHA_ORIGINAL_INVALIDA` (422) si la fecha original de la receta en formación es anterior a la emisión o posterior a hoy.
- Con la variable en `disabled`, se evalúa como en vivo (el modo formación lo rechaza la dispensación).
- Con `retrospectivo = true` es una vista previa: no se guarda la evaluación en la receta ni en sus líneas ni deja
  registro de auditoría `receta_evaluar`. La evaluación que cuenta es la que hace la propia dispensación.

## POST /api/dispensaciones (conReceta: true | false) con `modo = retrospectivo`

- Sin cambios en el cuerpo.
- No se exige `motivoLoteDistinto`; la respuesta no propone lote.
- Caducidad del envase y validez de la receta valoradas en `fechaOriginal`; `receta.primeraDispensacionAt` toma la
  fecha original más antigua.
- Nuevo en formación: `FECHA_ORIGINAL_INVALIDA` (422) si la fecha original es posterior a hoy o, con receta, anterior a su emisión.
- Se mantiene: `MODO_RETROSPECTIVO_DESHABILITADO` si la variable está en `disabled`; `VALIDACION` sin `fechaOriginal`;
  aviso forzable `SIN_MOVIMIENTO_STOCK_RETROSPECTIVO` si no hubo venta ese día.

## Validez en la revisión

El aviso inmediato de validez de la revisión usa la fecha original cuando la receta está en modo formación. Si la
fecha original no es válida, `POST /api/recetas/:id/validez` responde `FECHA_ORIGINAL_INVALIDA` y la revisión muestra
el mensaje en lugar del aviso de validez.

## Modo en vivo y alta manual

Modo en vivo: sin cambios. Alta manual, dos ajustes (FR-008):

- La pantalla de dispensación ya no muestra «(entregado)» como lote recomendado ni pide motivo de lote distinto: la API
  ya lo ignoraba en el alta manual.
- Una dispensación con `sustitucionId` pasa por la comprobación de la sustitución: si no es de esa línea, responde
  `NO_ENCONTRADO` en lugar de ignorar el identificador.
