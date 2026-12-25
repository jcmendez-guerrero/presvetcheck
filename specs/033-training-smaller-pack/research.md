# Research: Entregar o registrar un envase más pequeño del mismo medicamento

Resultado de leer el código el 2026-12-23 y el 2026-12-25. No se ha reproducido en la aplicación.

## R1. Por qué no se puede elegir otro tamaño

- En una entrega pasada, `RecetasService.evaluar` simula existencias solo del envase prescrito. `decidirLinea` acaba siempre en
  el paso 2 (`DISPENSAR`) y no evalúa las demás presentaciones.
- En vivo ocurre lo mismo si queda el prescrito. Si no queda, el paso 3 propone una sola alternativa.
- `dispensarConReceta` rechaza cualquier código nacional distinto de `cnPermitido`.

## R2. Dónde se ofrece la elección

- **Decision**: añadir `evidencias.presentaciones` a la decisión, solo en `DISPENSAR` y `DISPENSAR_CON_AVISO`. El orden de
  decisión no cambia.
- **Rationale**: la decisión responde a si se puede dispensar. El tamaño lo elige la persona entre opciones ya validadas. Así no
  cambian el resumen de la receta, el asistente ni los reportes.
- **Alternatives considered**: simular existencias de todas las presentaciones en las entregas pasadas (seguiría ganando la
  prescrita en el paso 2); una decisión nueva (obligaría a cambiar todos los consumidores); una ruta nueva (repetiría la
  evaluación).

## R3. Cómo se indica la elegida

- **Decision**: usar el `cn` que la petición ya envía. No hay campo nuevo.
- **Rationale**: hoy se compara con la única propuesta; basta compararlo con la lista.

## R4. Máximo de envases

- **Decision**: `envasesRestantes(prescrito, entregado, candidato)`:
  1. Sin entregas previas, o todas del mismo código nacional y sin fracciones: máximo de la regla menos lo entregado. Para el prescrito, el máximo es el número de envases recetados, como hoy.
  2. En otro caso: parte entera de (total prescrito − total entregado) / total por envase, sin bajar de 0. Una fracción
     cuenta por sus unidades.
  3. Si falta algún dato para el paso 2: el prescrito se cuenta por envases, como hoy, y los demás quedan en 0.

  El total prescrito es envases × contenido. Si la receta indica unidades (`unidades_forma_prescritas`) y son menos, son esas unidades. Solo el prescrito en el paso 1 las ignora, porque hoy se entrega el envase entero.

- **Rationale**: el paso 1 mantiene lo que hoy funciona con medicamentos sin cantidades normalizables. El paso 3 nunca supone
  una cantidad.
- **Error actual que corrige**: con 2 envases de 140 recetados y 1 entregado, hoy se admiten 19 de 14 (266 comprimidos), porque
  se restan envases de distinto tamaño.
- **Integración**: a `validarEnvases` se le pasa `max = envases ya entregados + restantes`. Se conservan así el bloqueo y el tope
  de un envase de los psicótropos, que cuenta envases de cualquier tamaño.

## R5. Cuándo queda completa la línea

- **Decision**: al entregar envases enteros, completa si los de ahora alcanzan los restantes de esa presentación. Al entregar una
  fracción, completa si cubre las unidades pendientes. Son las de la receta menos las ya entregadas, también las de envases
  enteros. Si no se pueden calcular, vale la condición de hoy.
- **Cambio posterior (specs/031)**: una fracción cierra siempre la línea, aunque falte cantidad. Lo entregado en otros tamaños
  limita la fracción por su cantidad de principio activo.
- **Rationale**: usar el máximo nuevo también con fracciones cerraría la línea tras la primera, porque ya no cabría un envase
  entero.

- **Cierre por decisión del cliente**: con `cerrarResto`, la línea pasa a `DISPENSADA` aunque queden restantes. La auditoría de la
  entrega guarda `cerrarResto: true` y `restantes`, además de quién y cuándo, que ya guarda. Anular ya devuelve la línea a
  pendiente. No hace falta migración.
- **Alternatives considered**: un estado de línea nuevo (obligaría a cambiar pantallas, reportes y conciliación); cerrar siempre
  (perdería lo que sí queda pendiente).

## R6. Qué presentaciones aparecen

- **Decision**: la prescrita, las que cumplen `mismoMedicamento` y, si la hay, la alternativa que hoy se propone aunque tenga
  otro nombre comercial. Las del mismo medicamento que no cumplen la regla aparecen desactivadas con su motivo.
- **Rationale**: la propuesta actual admite otro nombre del mismo laboratorio con igual concentración. Quitarla cambiaría lo que
  ya funciona en vivo.

- En el paso 3 de la decisión se descartan las alternativas con 0 restantes, y la evaluación sigue con la siguiente.

## R7. Existencias

- **Decision**: en vivo se usan las que ya se leen. Para una presentación distinta de la prescrita, la API rechaza más envases
  de los disponibles. En una entrega pasada, `disponible` es `null` y no se comprueba.
- **Rationale**: para la prescrita hoy no se comprueba la cantidad y FR-015 pide no cambiarla.

## R8. Confirmaciones y avisos

- **Decision**: en vivo y en formación, las mismas que exige hoy `DISPENSAR_CON_AVISO`. En alta manual no se exigen y el cambio queda como aviso. Allí se admite cualquier presentación del mismo medicamento, aunque incumpla la regla, porque la constitución (III) pide registrar los defectos como avisos: si supera la cantidad, `UNIDADES_SUPERAN_PRESCRITAS`; si no se puede calcular, solo `CAMBIO_FORMATO`; si cambia la concentración, `CAMBIO_CONCENTRACION`. Por lo mismo, no le afecta `ALLOW_PACK_SIZE_CHANGE`. En todos los modos se guardan los avisos de la presentación elegida (`CAMBIO_FORMATO`,
  `CAMBIO_CONCENTRACION`, `DOSIS_NO_AJUSTABLE`), también si la decisión era `DISPENSAR`.
- La auditoría añade `cnPrescrito`, para que `decision: DISPENSAR` con otro código nacional no lleve a error.

## R9. Sustituciones

- **Decision** (respuesta del usuario, 2026-12-25): el máximo de un sustituto sale de la cantidad que falta, como en R4, sumando
  laboratorios y tamaños. Se calcula en `envasesRestantesSustituto`; las demás condiciones de `SPEC.md` §4.4 no cambian.
- La equivalencia ya comprobó que la concentración es la misma, así que se usa la del prescrito. Si el sustituto se buscó a mano,
  se usa la suya.
- Si no se puede calcular, no se propone solo («revisar a mano»). Una sustitución ya creada conserva entonces su tope en envases.
- La pantalla recibe el máximo en `restantes` de `GET /api/sustituciones/:id`.
- Corregido de paso: en modo formación una sustitución no se guardaba como tal (`esSustitucion`) ni pedía apartar la receta.

## R10. Pantalla

- **Decision**: grupo de opciones (`fieldset` con `radio`) sobre el lote recomendado, visible solo si hay más de una
  presentación. Va plegado, para que el lote y el escaneo sigan a la vista. Las reglas van en funciones puras, porque las pruebas de la web pintan HTML estático (specs/021).
- Al cambiar de presentación se vacían los envases añadidos y las confirmaciones. Si había envases, se pide confirmación antes.
- `pedidos`, que limita y compara envases, pasa a ser el máximo de la elegida cuando no es la prescrita. El comparador dice
  entonces «Máximo que admite la receta» y no marca como falta una cantidad menor.
