# Research: Persona destinataria en la trazabilidad por lote

## R1. Una ruta aparte y auditada, no ampliar el recorrido

**Decisión**: `GET /api/trazabilidad/recorrido` no cambia. Se añade `POST /api/trazabilidad/destinatarios`, que apunta el
acceso y devuelve los destinatarios de un lote por identificador de movimiento. La página la llama sola al abrir un lote.

**Por qué**: el recorrido y su Excel siguen sin datos personales por construcción (FR-012), y sus tests lo siguen
probando. Si el apunte falla, falla solo esta ruta y el recorrido se ve igual, con un aviso (US4, escenario 2). Es `POST`
porque escribe un apunte, y así el lote, que es texto libre, no va en la dirección.

**Alternativas**: incluir los datos en `Recorrido` (habría que auditar un `GET` y quitarlos en el informe, la búsqueda y
el medicamento completo); la ruta con motivo de specs/022 R11 (sustituida por la decisión del 2026-12-29).

## R2. De dónde salen los datos

**Decisión**: `RegistrosService.salidas(..., { incluirPropietario: true, dniCompleto: false, cns })`, la misma consulta
del registro oficial, filtrada por `claveLote`. Una función pura, `destinatariosDe()`, en
`packages/reports/src/trazabilidad.ts`, elige qué se muestra.

**Por qué**: ya resuelve venta, titular de la receta, alta manual y salida importada, con la precedencia correcta, tapa
los DNI escritos en otros campos y no falla con un dato dañado (`ILEGIBLE`). El `id` de cada `Salida` ya es el `id` de su
movimiento en el recorrido.

**Alternativa**: consulta propia solo de `propietario` (duplicaría la precedencia y podría discrepar del registro).

## R3. Código REGA

**Decisión**: añadir `rega` a `Salida`, leído de `receta.rega` solo con `incluirPropietario`. No se añade a ninguna
exportación existente.

**Por qué**: el dato ya está en la tabla; las columnas oficiales de `SPEC.md` §4.8 no cambian. Las salidas importadas no
lo tienen.

## R4. Qué cuenta como localizable

**Decisión**: una entrega vigente es localizable si tiene teléfono o dirección legibles. Un nombre sin contacto o un dato
dañado cuenta como sin localizar. Los envases se suman con `totalesDe()`, que ya separa las fracciones.

## R5. Auditoría

**Decisión**: `appendAudit` en su propia transacción, confirmada **antes** de responder. Acción
`trazabilidad_destinatarios`, entidad `lote`, y en `despues`: `cn`, `lote`, `uso` (`pantalla`, `lista`, `informe`,
`impreso`) y `entregas`. El lote es el que consta en los registros, no el texto recibido. Sin coincidencias se responde
404 y no se apunta nada, porque no se entrega ningún dato.

**Por qué**: es el patrón de `ConsultaDniService`. `actor` identifica a la persona y `at` la fecha. El nombre se guarda en
`usuario`, fuera del apunte, con la misma función que usa ese servicio, extraída para compartirla (FR-026).

**Coste**: `appendAudit` toma un bloqueo corto global; un apunte por apertura es asumible. La página no debe repetirlo sin
motivo (R6).

## R6. Caché de la página

**Decisión**: consulta con `gcTime: 0`, `staleTime: Infinity`, `retry: false` y sin recarga al recuperar el foco.

**Por qué**: los datos desaparecen al salir y no se crean apuntes por volver a la pestaña. El reintento es un botón.

## R7. Lista e informe

**Decisión**: la misma ruta con `uso`: `lista` devuelve un Excel de una hoja con las entregas vigentes; `informe`, el
Excel actual más las columnas de destinatario en la hoja «Salidas» y la fila «Contiene datos personales». Para imprimir,
`uso: 'impreso'` apunta y, solo si responde bien, la página abre la impresión.

Una casilla «Incluir destinatarios en el informe», sin marcar, gobierna Excel e impresión, y se desmarca después de cada
uso (FR-012). Los destinatarios y el recuento llevan **siempre** `print:hidden`, salvo mientras dura una impresión ya
apuntada: la página lo quita cuando `impreso` responde bien y lo repone con `afterprint`. Así, imprimir desde el menú del
navegador nunca los saca sin apunte, tampoco con la casilla marcada.

**Alternativa**: PDF en el servidor (dependencia nueva, ya descartada en specs/022 R10).

## R8. Venta sin receta en la tienda

**Hallazgo**: `venta.tsx` ya ofrece nombre, móvil, dirección de entrega y documento como opcionales, y la API los guarda
cifrados en `propietario`.

**Decisión**: en presencial quedan nombre y teléfono, con el texto de su finalidad. `packages/domain/src/venta.ts` añade
`validarContactoVoluntario()`: los dos o ninguno, y sin dirección ni documento; lanza `VALIDACION`. Se llama solo desde
la venta sin receta presencial. `validarPropietario('presencial', …)` no cambia, porque también sirve a la dispensación
con receta.

**Por qué**: sin obligación legal que lo pida, el documento y la dirección no son necesarios para avisar. No hace falta
migración y lo ya guardado se conserva.

**Riesgo**: una página abierta antes del despliegue que envíe dirección o documento recibirá un error con el texto que
explica qué quitar.

**Borrado (FR-024)**: `dispensacion` no admite cambios y tiene clave foránea a `propietario`, así que se vacían las
columnas cifradas y `dni_hash` de la fila de `propietario` y se conserva la fila. `mmx_app` ya puede hacerlo: sin
migración. En la misma transacción se guarda el apunte `contacto_voluntario_borrar`. Cada venta crea su propia fila, así
que no afecta a otras ventas. Solo procede con venta propia, sin receta y presencial.

**Registros (FR-025)**: la plantilla B ya no lleva propietario. `tablaTodasSalidas()` sí: dejará vacías esas columnas en
las ventas en la tienda, salvo en la exportación justificada (`dniRetira`), que debe seguir localizando los DNI antiguos.
El panel de análisis no cambia: solo usa la dirección, que ya no se pide.

## R9. Base normativa

La guía del repositorio (§10.1, RD 666/2023) pide el destinatario en las salidas con receta y en la venta a distancia, no
en la venta sin receta en la tienda. No se ha contrastado con el texto legal. No se añade ninguna regla al motor.

## R10. Lista de accesos

**Decisión**: `GET /api/trazabilidad/destinatarios/consultas` y un bloque «Consultas de destinatarios» junto a «Consultas
de DNI», para los mismos roles.

**Alternativa**: mezclarlos en la lista de DNI (sus campos de motivo, referencia y destinatario no existen aquí).
