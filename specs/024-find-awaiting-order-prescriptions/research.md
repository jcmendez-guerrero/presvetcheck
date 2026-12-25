# Research: Recetas a la espera de pedido

Todo sale de la lectura del código del 2026-12-20; no se ha ejecutado la aplicación.

## R1. Cómo se sabe que una línea espera

- **Decision**: dos fechas en `receta_linea`: `espera_desde` (primera vez que el resultado fue `PEDIR` o se pidió) y
  `espera_descartada_at` («Ya no se espera»).
- **Rationale**: `POST /api/recetas/:id/evaluar` se ejecuta cada vez que se abre el resultado y sobrescribe
  `receta_linea.decision`. Si la lista mirase `decision = 'PEDIR'`, abrir la receta cuando ya hay existencias y salir sin
  entregar la haría desaparecer.
- **Alternatives considered**:
  - Filtrar por `decision`: falla por lo anterior.
  - Crear un pedido automático al evaluar: mezclaría «hay que pedirlo» con «alguien lo ha pedido».
  - Usar el estado `PEDIDA`, que existe en el enumerado sin uso: `estadoRecetaSegunLineas` pasaría la receta a
    «entregada en parte» sin haber entregado nada.

## R2. Recetas anteriores a esta feature

- **Decision**: la migración pone `espera_desde = updated_at` en las líneas `PENDIENTE` con `decision = 'PEDIR'` de recetas
  que no son de alta manual. Las `PENDIENTE_ENTREGA` entran en la lista por su estado, sin relleno.
- **Rationale**: recupera las recetas perdidas con datos que ya están guardados. Los pedidos antiguos sin línea no se
  asocian a ninguna receta: coincidir en el medicamento no prueba que fuera de ella.
- **Límite**: una receta antigua que se volvió a abrir cuando ya había existencias no conserva `PEDIR` y no se recupera.

## R3. De dónde sale la lista

- **Decision**: campo nuevo `enEspera` en `GET /api/pendientes`. Sin límite de filas; el filtro se aplica en el navegador
  con `normalizeText`.
- **Rationale**: es la consulta que ya usa la página, y SC-001 exige que estén todas. El volumen esperado es de decenas.
- **Alternatives considered**: ruta propia con búsqueda y paginación en el servidor; innecesaria a este volumen.

## R4. Envases que faltan

- **Decision**: `cantidad_envases` (1 si no consta) menos las unidades de dispensaciones vigentes. Si la línea se entrega
  fraccionada, se muestran las unidades de dosificación que faltan (`unidades_forma_prescritas` menos las entregadas).
- **Rationale**: mismo criterio que `yaDispensado` y el cálculo de `completa` al dispensar.

## R5. Ciclo de vida del pedido

- **Decision**: funciones en `servicios/pedidos.ts`, siempre dentro de la transacción de quien las llama y con la línea
  bloqueada (`FOR UPDATE`):
  - **Asegurar**: si la línea ya tiene un pedido `pendiente` o `recibido`, se devuelve ese; si no, se crea.
    Si llega un contacto del tutor y el pedido existente no lo tiene, se guarda cifrado en él.
  - **Tras entregar**: línea completa → sus pedidos abiertos pasan a `entregado`. Incompleta → vuelven a `pendiente` con
    las unidades que faltan.
  - **Cancelar**: los abiertos pasan a `cancelado`.
- **Rationale**: hoy ninguna entrega cierra pedidos, y cada entrega con líneas pendientes inserta otro pedido para la misma
  línea. El bloqueo evita duplicados por doble clic.
- **Alternatives considered**: índice único parcial; la migración fallaría si ya hay duplicados.

## R6. Qué cuenta el aviso de Inicio

- **Decision**: recetas distintas de la lista con algún medicamento recibido, con la misma función que la lista. Se conserva
  el nombre del campo `pedidosRecibidosPendientesEntrega`.
- **Rationale**: FR-010 exige que coincidan. Los pedidos recibidos sin receta, o de líneas ya entregadas, dejan de contar:
  por ellos el aviso no se apagaba nunca.

## R7. Corregir o quitar una línea en la revisión

- **Decision**: en `sincronizarLineas`, si cambia `cn_prescrito`, se cancela el pedido abierto y se limpian las dos fechas. Si
  la línea se borra, antes se cancelan y desvinculan sus pedidos.
- **Rationale**: `pedido_pendiente.receta_linea_id` es clave ajena sin borrado en cascada. Hasta ahora los pedidos del botón
  no llevaban línea; al vincularlos, borrar la línea fallaría.

## R8. Líneas ya entregadas en el resultado

- **Decision**: la evaluación devuelve el `estado` guardado de cada línea. Con `DISPENSADA`, la tarjeta muestra «Ya entregado»
  y ninguna acción, y la línea no se envía entre las pendientes.
- **Rationale**: la evaluación trata todas las líneas como si estuvieran por entregar. Al reabrir una receta entregada en
  parte, la línea entregada podría salir como «Pedir», con su botón.

## R9. Recetas de alta manual

- **Decision**: fuera de la lista, filtrando por `receta.origen`.
- **Rationale**: registran entregas pasadas y `exigirAccesoManual` impide abrirlas al resto del personal; el aviso daría
  cifras distintas según quién mire.
