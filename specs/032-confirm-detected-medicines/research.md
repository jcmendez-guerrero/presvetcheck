# Research: Confirmar o quitar los medicamentos detectados en una receta

Basado en la lectura del código de `main` (3b35074) y de la rama de specs/024.

## R1. Dónde se guarda la respuesta

- **Decision**: campo `enReceta: boolean | null` en cada línea de `RecetaConfirmada`, `null` por defecto. La línea quitada
  se queda en la lista, en su posición.
- **Rationale**: el borrador se guarda solo y ya conserva la confirmación entera, así que las respuestas a medias salen
  gratis. Las dudas y correcciones se identifican por posición (`lineas.0.cn`, `lineas[0].cn`): si la lista no cambia, no
  se atribuyen a otro medicamento (FR-018). Recuperar una línea es cambiar un valor.
- **Alternatives considered**: sacar la línea de la lista (desplaza posiciones y pierde los datos); una lista aparte de
  descartadas (no representa «sin responder» y choca con el mínimo de una línea al guardar el borrador).

## R2. Cuándo se exige la respuesta

- **Decision**: si la extracción guardada tiene más de una línea y la receta no es de alta manual, al confirmar con
  `comprobadoConOriginal` debe haber respuesta para **cada línea extraída**. Se compara con la extracción, no con lo que
  envía el cliente: omitir una línea cuenta como no responder.
- **Rationale**: sin confirmar, el motor ya bloquea con `DATOS_NO_COMPROBADOS`, que no se puede forzar. Basta con
  impedir la confirmación para impedir la entrega (FR-003, FR-019), también con registro diferido.
- **Recetas anteriores**: ya confirmadas con `enReceta` a `null`, siguen siendo dispensables. `null` cuenta como recetado.

## R3. Estados de línea y borrado

- **Decision**: dos valores nuevos en `EstadoLinea`: `NO_EN_RECETA` y `NO_QUERIDA`. La fila de `receta_linea` nunca se
  borra al quitar un medicamento.
- **Rationale**: `receta_linea.estado` es texto sin restricción, no hace falta migración. Borrar fallaría si hay pedido,
  sustitución, conversación o entrega anulada que apunten a la fila, y perdería el rastro.
- **Cuándo se aplica**: solo al confirmar. La revisión guarda un borrador un segundo después de cada cambio; si el
  borrador tuviera efectos, un clic por error cancelaría pedidos o cerraría la receta.
- **Líneas omitidas**: al confirmar, una línea guardada que ya no llega y no exige respuesta (R2) pasa a `NO_EN_RECETA`. Si
  quedara pendiente, la receta no se cerraría nunca.
- **Alternatives considered**: columnas nuevas. Hay migraciones 0029 a 0031 repartidas en cuatro ramas sin integrar, y
  una más complicaría el orden sin aportar nada.

## R4. Cierre de la receta

- **Decision**: función pura `estadoRecetaSegunLineas(estados, hayEntrega)` en `packages/domain/src/parcial.ts`, con la
  tabla de [data-model.md](data-model.md). Sustituye al método privado del servicio de dispensaciones.
- **Rationale**: la necesitan cuatro operaciones: dispensar, anular, confirmar y marcar. `hayEntrega` hace falta porque
  una línea entregada a medias y renunciada queda `NO_QUERIDA`: solo con los estados no se sabría si se entregó algo.

## R5. Concurrencia

- **Decision**: dispensar, anular, confirmar y marcar bloquean primero la fila de `receta` y después las líneas. Dentro
  del bloqueo vuelven a leer el estado de la línea.
- **Rationale**: hoy dispensar bloquea solo la línea. Si a la vez se marca otra línea, cada operación calcularía el cierre
  sin ver a la otra y la receta quedaría en parte para siempre, justo lo que se quiere evitar. Confirmar ya empieza por la
  receta: con el mismo orden en todas no hay interbloqueos.

## R6. Qué cuenta de un medicamento no querido

- **Decision**: sigue en la evaluación, así que cuenta para validez, duplicados y datos obligatorios de la receta. Sus incidencias
  propias, incluidos los datos que falten solo en él, no afectan a las demás líneas. Se excluye del resumen y de lo que `comprobar` avisa antes de seguir.
- **Rationale**: el motor ya reparte las incidencias por línea; solo mezclan líneas `comprobar` y el resumen. Mantenerlo
  en la validez es lo prudente: la receta se emitió con ese medicamento.
- **Decidido** (2026-12-25): el farmacéutico garante confirma el criterio de validez. No hay que avisar al veterinario de una
  renuncia, solo de una sustitución por otro laboratorio.

## R7. Quién y cuándo

- **Decision**: las respuestas quedan en `receta.correcciones` (ya guarda campo, persona y hora) y en `audit_event`. La
  marca se registra en `audit_event` sobre la línea, y la evaluación lee de ahí el último evento para mostrarlo.
- **Nombre**: ambos guardan el código de la cuenta. Al responder o marcar se apunta el nombre en la tabla `usuario`, que ya
  existía, y se une al leer. Va fuera de la transacción, para no retener otro bloqueo.
- **Rationale**: la auditoría es de solo inserción y tiene índice por entidad e identificador. No se duplica el dato.

## R8. Pedidos y sustituciones abiertos

- **Decision**: al marcar, o al confirmar que no está en la receta, los pedidos de la línea en `pendiente` o `recibido` pasan a `cancelado`. Deshacer no
  los recrea: la persona vuelve a pedir si hace falta. Las sustituciones sin entregar se conservan, pero dejan de contar
  como pendientes de aprobación.
- **Límite conocido**: en `main`, «Añadir a lista de pedido» no enlaza el pedido con la línea, así que esos no se pueden
  cancelar. Lo resuelve specs/024 (FR-008).

## R9. Relación con specs/024

- **Situación**: implementada en otra rama, sin integrar. Toca los mismos sitios: `sincronizarLineas`, `evaluar`,
  dispensar y la tarjeta de resultado. Ya aporta `cancelarPedidos` y `LineaEvaluada.estado`.
- **Decision**: se recomienda integrar 024 antes y reutilizar ambas piezas. Este plan funciona también sin ella.
- **Reparto**: con la receta retenida, la lista de espera ofrece «El propietario no lo quiere», que cierra. Sin nada
  entregado, mantiene «Ya no se espera», que solo quita la receta de la lista.
- **Resultado (T001)**: specs/024 ya está en `main` y en esta rama. Se reutilizan `cancelarPedidos`,
  `entregadoPorLinea` y `LineaEvaluada.estado`; el reparto anterior se aplica en la lista de espera (T031).
- **Atención**: 024 borraba la fila cuando una línea desaparece de la confirmación. Con R3 eso ya no ocurre.

## R10. Receta de ejemplo

- **Decision**: `fixtures/recetas/demo-dos-medicamentos.expected.json`, inventada, con el mismo formato que las demás demos.
- **Rationale**: todas las actuales tienen una sola línea. No imita ninguna respuesta externa: es el resultado interno de
  la lectura.
