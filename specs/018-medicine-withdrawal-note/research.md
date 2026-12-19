# Research: Albarán de retirada de medicamentos (018)

Phase 0. Each decision lists what was chosen, why, and what was rejected. Paths are repo-relative.

## R1. Dónde se guardan las retiradas

- **Decision**: tablas nuevas `retirada` (cabecera) y `retirada_linea`, de solo inserción con el mismo trigger que
  `dispensacion` y `movimiento_justificacion` (migración 0001). La anulación es una fila en `retirada_anulacion`, no un
  `UPDATE`; el estado se deriva (vigente / anulada).
- **Rationale**: la constitución prohíbe `UPDATE`/`DELETE` de registros regulatorios; las correcciones son
  contramovimientos. Es el patrón ya usado por `importacion` + anulación y por las justificaciones.
- **Alternatives**: reutilizar `movimiento_justificacion` con `tipo = MOTIVO` (rechazado: exige un movimiento de
  Siweb360 que todavía no existe y no tiene cabecera de albarán); columna `anulada_at` en `retirada` (rechazado: sería un
  `UPDATE`).

## R2. Número correlativo sin huecos

- **Decision**: `numero` = `RET-AAAA-NNNN`, calculado dentro de la transacción de confirmación con
  `pg_advisory_xact_lock` + `max(secuencia)+1` del año (Europe/Madrid), con `unique (anio, secuencia)`.
- **Rationale**: una `sequence` de PostgreSQL deja huecos si la transacción falla; el spec pide números sin huecos ni
  repetidos con dos personas a la vez. El volumen (decenas al mes) hace irrelevante el coste del bloqueo.
- **Alternatives**: `bigserial` (huecos); UUID visible (no sirve como número de albarán).

## R3. Escritura de la salida en Siweb360 (FR-010, constitución 1.2.0)

- **Decision**: operación nueva del outbox `stock_adjustment_withdrawal`, clave `MMX-RET-{retiradaId}-L{n}` en
  `notes`, `mode: delta`, `quantity: -unidades`, `batch_number: lote`, `expiry_date: caducidad`. Motivo de Siweb360 por
  motivo de retirada: Caducado → `expiry`; Rotura → `damage`; Robo o pérdida → `theft`; Devolución a proveedor →
  `return_supplier`; Alerta sanitaria y Otro → `adjustment_negative` (enum de `docs/ref/siweb360-openapi.json`).
  Se encola en la misma transacción que confirma la retirada y solo si la línea tiene la casilla marcada y
  `SIWEB_STOCK_WRITE_MODE = entries_and_withdrawals`.
- La guarda `exigirEntrada` de `packages/siweb/src/outbox.ts` pasa a ser una guarda por operación: entradas como hoy;
  retiradas solo con `quantity < 0`, `delta`, motivo de la lista anterior, clave `MMX-RET-` y modo
  `entries_and_withdrawals`. Cualquier otra salida sigue lanzando `SIWEB_SALIDAS_PROHIBIDAS` (dispensaciones nunca).
- Timeouts y respuestas dudosas: el mismo `needs_reconciliation` + `verificarDudosos` (búsqueda exacta de `notes` en el
  historial) que las entradas; sin reintento automático.
- Anular una retirada ya enviada no encola nada: la UI muestra el recordatorio de dar la entrada a mano (constitución).
- **Alternatives**: reutilizar `OPERACION_ENTRADA` con cantidad negativa (rechazado: rompe la guarda que protege las
  dispensaciones); escribir directamente sin outbox (prohibido).

## R4. Modo de escritura y prueba de escritura

- **Decision**: `SIWEB_STOCK_WRITE_MODE ∈ { off, entries_only, entries_and_withdrawals }` en
  `packages/shared/src/config.ts` y `ModoEscritura`. En producción, `entries_and_withdrawals` exige
  `ENTRY_CUTOVER_DATE` como `entries_only`. El dispatcher no envía retiradas sin prueba de escritura vigente (30 días).
- La prueba existente (`packages/siweb/src/prueba-escritura.ts`) ya aplica +1 y después **−1 del mismo lote** y comprueba
  ambos en el historial: cubre la salida. Se amplía su resultado guardado con `salidaOk` (el −1 aplicado y visible en el
  historial con su nota) y las retiradas exigen `salidaOk`; las entradas siguen exigiendo lo de hoy.
- **Rationale**: no hace falta una segunda prueba manual; basta con registrar que la parte de salida pasó.
- **Alternatives**: prueba separada solo de salida (duplica el procedimiento y la variante `TEST-`).

## R5. Vínculo con los movimientos de Siweb360 (FR-011, FR-012, FR-014)

- **Decision**: ampliar la función pura `conciliarMovimientos` (`packages/domain/src/conciliacion-movimientos.ts`):
  1. por clave: `notes = MMX-RET-{id}-L{n}` → vínculo `AUTO_RETIRADA`;
  2. sin clave (casilla desmarcada, o envío fallido o resuelto a mano): salida (`quantity < 0`) del mismo CN, lote (`batchNumber`, comparado sin mayúsculas
     ni espacios), `quantity = -unidades`, posterior a la confirmación o como mucho N días anterior; la línea libre más antigua; cada línea se
     vincula una sola vez.
  `movimiento_justificacion` gana la columna `retirada_linea_id` y el tipo `AUTO_RETIRADA`. N =
  `WITHDRAWAL_LINK_WINDOW_DAYS` (por defecto 7, en `.env.example`).
  3. retirada anulada: su salida se vincula solo por clave (1). Si esa línea tiene una salida vinculada, la entrada
     (`quantity = +unidades`, mismo CN y lote, posterior a la anulación, motivo distinto de `purchase_receipt` y
     `return_customer`) se vincula a ella como `AUTO_RETIRADA`, una sola vez. La ANULACIÓN BAJA ya devuelve las unidades
     al registro: justificar la entrada con un motivo las sumaría otra vez (ALTA en psicótropos).
- Pendientes: líneas desmarcadas sin vínculo pasados N días → bandeja de pendientes y reporte semanal («pendiente de dar
  de baja en Siweb360»). Las marcadas se siguen por el outbox (bandeja de envíos con problemas existente).
- FR-014 sale solo: el registro de bajas lee justificaciones `MOTIVO`; un movimiento con `AUTO_RETIRADA` no lo es.
- Una salida que también tenga ticket ya se concilia como venta antes; las retiradas no compiten con ventas porque el
  motivo de Siweb360 de una venta es `sale_shipment` y se excluye del emparejamiento sin clave.
- **Alternatives**: emparejar solo por clave (dejaría todas las desmarcadas en la bandeja, trabajo doble).

## R6. Registros (FR-013, FR-015)

- **Decision**: `RegistrosDatos.bajas()` (`packages/reports/src/datos.ts`) une las líneas de retirada (BAJA, y
  ANULACIÓN BAJA si la retirada está anulada, con fecha de la anulación) con las justificaciones de hoy. `Baja` gana
  `caducidad`, `proveedor` y `origen` (`retirada | justificacion | importado`); `tablaBajas` añade las columnas
  CADUCIDAD y PROVEEDOR; REFERENCIA = número de retirada. `psicotropos()` añade las retiradas de psicótropos con el
  mismo filtro por `nregistro`. El reporte semanal usa `tablaBajas`, así que hereda el cambio.
- **Alternatives**: tabla «Retiradas» aparte (dos sitios donde mirar las bajas; el spec pide el mismo registro).

## R7. Relleno desde el registro de entradas (FR-004, FR-005)

- **Decision**: consulta por CN sobre `recepcion_linea` (recepciones no abiertas) y `entrada_importada` vigente:
  lista de `{ lote, caducidad, proveedores[] }`. Proveedor = `distribuidor.nombre` (o el texto de la importada). Lote
  comparado normalizado. El nombre del medicamento sale de `cimavet_presentacion` por CN (incluye las dadas de baja).
- **Alternatives**: leer los lotes de Siweb360 (no tienen proveedor y dependen de que Siweb360 responda).

## R8. Aviso de stock (FR-016)

- **Decision**: al añadir la línea, lectura en vivo del stock por lote con el `StockPort` existente
  (`apps/api/src/puertos/`). Se guarda en la línea `aviso_stock ∈ { null, STOCK_INSUFICIENTE, STOCK_NO_CONSULTADO }`
  y las unidades leídas. Nunca bloquea.

## R9. Albarán imprimible

- **Decision**: vista de impresión en la web (`/retiradas/$id/albaran`) con CSS `@media print`; «Descargar» abre el
  diálogo de impresión del navegador (Guardar como PDF). Reimpresión con la marca «Copia» y, si procede, «Anulada».
- **Rationale**: ninguna dependencia nueva (no hay librería de PDF en el repo; AGENTS.md pide justificarlas).
- **Alternatives**: generar PDF en el servidor (dependencia pesada sin necesidad).

## R10. Importación (FR-020–FR-023)

- **Decision**: `importacion.tipo` admite `retiradas`. Analizador puro nuevo `analizarRetiradas` en
  `packages/reports/src/importar.ts` (junto a `analizarEntradas`/`analizarSalidas`), mismo flujo de
  `ImportacionesService` (vista previa → importar → anular). Columnas: FECHA, CÓDIGO NACIONAL, LOTE, CADUCIDAD, UNIDADES,
  MOTIVO, PROVEEDOR, REFERENCIA ALERTA, NOTA; plantilla descargable igual que las otras. Las filas se agrupan en una
  retirada por (FECHA, PROVEEDOR), con `importacion_id`, numeradas como las demás y sin casilla (nunca escriben stock ni
  esperan vínculo). Anular la importación inserta una anulación por cada retirada suya.
- Permiso: el de las importaciones actuales (`veterinaria_responsable`, `admin`).
- **Alternatives**: una retirada por fila (cientos de números para un histórico); una por importación (mezcla fechas
  en un solo albarán).

## R11. Permisos

- **Decision**: crear y anular retiradas: `operativaYAdmin` (el mismo que justificar movimientos, spec Assumptions);
  consultar: `ROLES.lecturaRegistros`; importar: `veterinaria_responsable`, `admin`.

## R12. Motivo nuevo «Alerta sanitaria»

- **Decision**: motivos de retirada como enum propio `MOTIVOS_RETIRADA` en `packages/shared` (CADUCADO,
  ALERTA_SANITARIA, DEVOLUCION_PROVEEDOR, ROTURA, ROBO_PERDIDA, OTRO). Se añade también `ALERTA_SANITARIA` a
  `MOTIVOS_JUSTIFICACION` (solo salida) para que una salida hecha a mano en Siweb360 se pueda justificar igual.
  Las validaciones (referencia de alerta, nota en «Otro», proveedor único en devoluciones) son funciones puras en
  `packages/domain/src/retirada.ts`.
