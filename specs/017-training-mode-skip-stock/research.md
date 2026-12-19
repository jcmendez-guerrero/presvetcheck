# Research: El modo formación no exige lotes ni existencias actuales

## R1. Dónde se leen hoy las existencias y los lotes actuales en modo formación

**Hallazgo** (código en `main`):

| Sitio | Qué hace hoy en modo formación |
|-------|--------------------------------|
| `RecetasService.evaluar` (`apps/api/src/servicios/recetas.ts`) | Solo el alta manual usa stock «entregado»; formación llama a `leerStock` → `PENDIENTE_STOCK` / `SIN_MAPEO` si el producto ya se vendió. |
| `dispensarConReceta`, decisión `DISPENSAR` / `DISPENSAR_CON_AVISO` | `loteRecomendado` sale de las evidencias (stock actual) y se pasa a `validarEnvases` → exige motivo de lote distinto. |
| `dispensarConReceta`, decisión `SUSTITUIR` | Llama a `this.d.stock.lotes(cnPermitido)` para proponer lote. |
| `validarEnvases` | `hoy` = fecha original solo en alta manual; en formación la caducidad se mira hoy. |
| `dispensarSinReceta` | Llama a `this.d.stock.lotes` para el lote recomendado. |
| `apps/web/src/paginas/dispensacion.tsx` | Muestra «Lote recomendado FEFO» y pide motivo salvo en alta manual. |

**Decision**: introducir una única condición `entregaPasada = manual || (retrospectivo && RETROSPECTIVE_DISPENSATION_MODE === 'enabled')`
y usarla en todos esos sitios en lugar de `manual`.

**Rationale**: el alta manual ya resolvió el mismo problema (la entrega ocurrió y el TPV ya descontó stock). Reutilizar
la misma rama es el cambio más pequeño, no toca el dominio y mantiene un único comportamiento para «entregas pasadas».

**Alternatives considered**:
- Leer existencias «a la fecha original» reconstruyéndolas desde movimientos: Siweb360 no da un stock histórico por
  lote y la comprobación de ventas del día ya cubre la prueba que se busca. Descartado.
- Nuevo valor de decisión en el dominio para formación: añade complejidad en `packages/domain` sin beneficio.

## R2. Cómo sabe la evaluación que es modo formación

**Hallazgo**: el modo se guarda en la receta confirmada (`RecetaConfirmada.modo`, casilla en la revisión), pero la
pantalla de dispensación también deja marcar la casilla. La evaluación de la línea se pide antes de dispensar.

**Decision**: `evaluar` considera formación si `conf.modo === 'retrospectivo'` **o** si recibe `retrospectivo: true`
(nuevo campo opcional en `EvaluarBody`, y parámetro que pasa `dispensarConReceta` cuando `s.modo === 'retrospectivo'`).
Siempre condicionado a `RETROSPECTIVE_DISPENSATION_MODE === 'enabled'` en el servidor.

**Rationale**: cubre los dos puntos de entrada sin obligar a volver a la revisión; la API decide (FR-007).

**Alternatives considered**: exigir el modo solo en la revisión — rompe el flujo actual de la casilla en dispensación.

## R3. Caducidad del envase

**Decision**: en formación, `validarEnvases` recibe `hoy = fechaOriginal`, igual que en alta manual.

**Rationale**: un envase válido el día de la entrega no debe bloquear por estar caducado hoy (FR-004).

## R4. Validez de la receta en la fecha original

**Hallazgo**: en formación la validez se calcula con la fecha de hoy. Solo el alta manual usa la fecha original, en tres
sitios: `RecetasService.validez` (aviso de la revisión), `evaluacionDocumental` (evaluación) y `fechaRef` en
`dispensarConReceta`, que además alimenta `primeraDispensacion(...)` al guardar `receta.primeraDispensacionAt`.

**Decision**: usar la misma condición `entregaPasada` de R1 en esos tres sitios: la fecha de referencia es
`fechaReferencia ?? conf.fechaOriginal` (o `s.fechaOriginal` al dispensar), y `primeraDispensacionAt` toma la fecha
original más antigua. El dominio (`fechaReferenciaValidez`) ya admite la primera dispensación como referencia; no se
toca. La caducidad sigue siendo `BLOQUEANTE_DURO` si ya lo era en la fecha original.

**Rationale**: mismo patrón que el alta manual; cambio pequeño y sin dominio nuevo.

**Alternatives considered**: convertir «receta caducada» en aviso en formación, como en alta manual. Descartado: la
constitución solo permite esa excepción en el alta manual, y en formación se quiere practicar el bloqueo real.

## R6. Rango de la fecha original en modo formación

**Hallazgo**: la fecha original solo se comprueba (entre emisión y hoy) en el alta manual: `datosManuales` en
`recetas.ts` y `prepararManual` en `dispensaciones.ts`. En formación solo se exige que exista. Con R4, una fecha
anterior a la emisión haría pasar por válida una receta caducada sin forzarla: «Receta caducada» es un defecto de
forma (`BLOQUEANTE_FORMA`), que solo pasa forzado con motivo y queda en la auditoría.

**Decision**: extraer la regla a `fechaOriginalValida(fecha, fechaEmision, hoy)` en `recetas.ts`, usarla en los dos
sitios del alta manual y en todos los de modo formación (dispensación con y sin receta, evaluación con
`retrospectivo`, aviso de la revisión), con el error existente `FECHA_ORIGINAL_INVALIDA` antes de evaluar.

**Alternatives considered**: comprobarlo solo en la pantalla — la constitución exige que los bloqueos duros se apliquen
en la API.

## R5. Pruebas

**Decision**: ampliar `apps/api/test/dispensacion-retrospectiva.test.ts` (Testcontainers + MSW con `fixtures/siweb/`):
stock vacío hoy + venta el día original → dispensa; receta en plazo en la fecha original pero caducada hoy → válida; receta ya caducada en la fecha original → bloquea; segunda línea valorada desde la fecha original; fecha original anterior a la emisión o futura → `FECHA_ORIGINAL_INVALIDA`; conciliación de la fecha original con un ticket de `ticket_demo` → emparejada; lote distinto sin motivo; caducidad posterior a la fecha original;
sustitución sin stock del sustituto; formación con la variable `disabled` → error; en vivo sin stock → sigue en
`PENDIENTE_STOCK` (regresión). Sin fixtures nuevos: se reutilizan los de movimientos de venta ya usados por ese test.
