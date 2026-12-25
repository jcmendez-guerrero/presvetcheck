# Research: Panel de análisis

No queda ningún NEEDS CLARIFICATION. La licencia del fichero del INE está comprobada (R6).

## R1. Dónde se agrega

- **Decision**: la base de datos devuelve filas con pocas columnas y funciones puras las agregan en la API.
- **Rationale**: las reglas (grafías de un centro, colegiado sin colegio, prescrito frente a entregado) se prueban con
  tablas de casos y no se duplican en SQL. Con 100.000 filas estrechas (dos años) se espera holgura; lo confirma la prueba de rendimiento.
- **Alternatives considered**: `GROUP BY` por bloque (reglas de texto en SQL y ocho consultas); vistas materializadas o
  tablas de agregados (migración, refresco y purga de retención propios); Databricks u otra herramienta externa (saca datos
  del sistema, fuera de alcance). Si la prueba no cumple 3 s, el siguiente paso es agregar en SQL.
- **Resultado de la prueba**: leer las salidas dos veces (actividad y movimientos) no cumplía 3 s. Los envases dispensados por
  medicamento de «Movimientos» se suman ahora en SQL (`envasesDispensados`), y una prueba comprueba que coinciden con el
  recuento fila a fila. El resto sigue en funciones puras. Además, veterinarios, catálogo y titulares se leen
  una vez cada uno en lugar de unirse a cada salida.

## R2. Reutilizar `RegistrosService`

- **Decision**: añadir una consulta estrecha, `salidasAnalisis`, en la misma clase y con la misma `fechaRegistro` y
  `dispensacionVigente`. `entradas()` se reutiliza tal cual.
- **Rationale**: `salidas()` carga la confirmación completa de cada receta, con datos cifrados del titular, y no devuelve
  identificador de receta, colegio ni código prescrito.
- **Hallazgo**: ningún código escribe `recepcion_ajuste` y el registro oficial no lo lee. El panel tampoco, para
  cuadrar con el registro. La especificación se corrigió.

## R3. Retiradas

- **Decision**: método `bajasVigentes`, que parte del registro de bajas (retiradas con albarán y bajas justificadas) y
  excluye las anuladas o sustituidas en cualquier fecha.
- **Rationale**: `bajas()` solo emite la anulación si cae en el periodo; restar sus filas dejaría contada una retirada
  anulada después. Los movimientos vinculados a un albarán ya se excluyen ahí y no se cuentan dos veces.

## R4. Más recetados y más dispensados

- **Decision**: recetado = `cnPrescrito`; si falta, el entregado. Se cuentan recetas distintas por medicamento.
  Dispensado = `cn` entregado, sumando `unidades` solo si no es una fracción (`unidadesForma` vacío).
- **Importadas**: si la cantidad es un texto («1 caja 20 comprimidos»), la importación guarda en `unidades` su primera
  cifra y el texto en `unidadesTexto`. Esa cifra puede ser de comprimidos, no de envases: solo se suma si la cantidad era
  un número sin más. Las demás se cuentan aparte y se avisa. No se cambia la importación, que alimenta el registro oficial.
- **Límite conocido**: si la receta solo indicaba el principio activo no hay código prescrito; cuenta el entregado.
- **Antibióticos**: por el medicamento recetado, con `cimavet_medicamento.antibiotico` a través de la presentación. Sin
  presentación o sin valor → «sin clasificar». Una receta cuenta si al menos una línea es antibiótico; es «sin clasificar»
  si ninguna lo es y alguna no se conoce.

## R5. Profesionales, centros y especies

- **Decision**: el panel no identifica a profesionales ni centros. Dentro del servidor se cuentan los distintos para aplicar el
  mínimo: profesional = último grupo de cifras de su número de colegiado, sin ceros iniciales («28/0777» = «777»); centro =
  nombre sin mayúsculas, tildes, signos ni espacios. Sin número o sin centro, no ayudan a llegar al mínimo.
- **Rationale**: el cumplimiento de protección de datos está por encima del resto (spec, Clarifications). Juntar por error a dos
  profesionales solo oculta más; separar a uno en dos podría revelar una cifra.
- **Fuentes**: el artículo 19 de la [LOPDGDD](https://www.boe.es/buscar/act.php?id=BOE-A-2018-16673) presume el interés legítimo
  para datos de contacto y función, con fines limitados. En lo consultado del RD 666/2023 y del RDL 1/2015 no se encontró una
  prohibición expresa de una estadística interna, pero no se leyeron completos: no es un dictamen legal.
- **Límites conocidos**: `veterinario` guarda solo el último centro y dirección, así que las recetas anteriores a un cambio cuentan
  en la localidad nueva (`specs/027-siweb-vet-providers` lo mejorará). Un centro con dos nombres muy distintos cuenta como dos.
- **Clave en la URL**: huella corta (SHA-256, 16 caracteres), también en especies y localidades. No es un secreto.
- **Alternatives considered**: nombres con justificación documentada (depende de un dictamen); seudónimos («Centro 1»), que se
  reconocen por su volumen.

## R6. Localidad desde la dirección

- **Decision**: relación de municipios del INE incluida en el repositorio, solo en el servidor. La dirección se divide por
  comas, guiones y paréntesis, y se compara cada segmento **completo**, sin código postal, con los nombres oficiales y sus
  variantes («Alicante/Alacant», «Coruña, A»).
  - Las dos primeras cifras del código postal fijan la provincia y descartan municipios de otra.
  - Si un segmento es la capital que da nombre a la provincia y hay otro municipio válido, gana el otro («Madrid - Alcobendas»).
  - Cero candidatos o más de uno → «desconocida». Nunca se adivina.
- **Rationale**: comparar segmentos completos evita que «Calle Toledo 5, Madrid» cuente como Toledo.
- **Alternatives considered**: servicio de geocodificación (envía direcciones fuera); localidad del centro (no es la del
  cliente); guardar la localidad al registrar (dato nuevo, FR-024); deducirla solo del código postal (varios municipios
  comparten código).
- **Licencia (comprobada)**: el [aviso legal del INE](https://www.ine.es/dyngs/AYU/index.htm?cid=125) aplica CC BY 4.0, que
  permite redistribuir y adaptar. Exige citar la fuente («Elaboración propia con datos extraídos del sitio web del INE:
  www.ine.es»), indicar la fecha de actualización y no sugerir su respaldo. Fichero
  [diccionario26.xlsx](https://www.ine.es/daco/daco42/codmun/diccionario26.xlsx), del 13/03/2026. Fuente y fecha constan en
  `municipios-ine.json`. El INE lo publica cada año: hay que regenerarlo cuando cambie.

## R7. Titulares distintos y ocultación

- **Decision**: clave = DNI normalizado; si falta, nombre (comparado como en R5) + teléfono. Si ese nombre + teléfono aparece en otra entrega con
  DNI, se usa el DNI, para no contar dos veces a la misma persona. Sin clave, la entrega suma, pero no ayuda a llegar a 5.
- **Origen**: `propietario`; si falta, el titular cifrado de la receta; y las columnas cifradas de las importadas.
- **Ocultación**: si «Otras localidades» no llega a 5, `otras` y `cobertura` son `null` y los porcentajes se calculan sobre
  las nombradas. La respuesta de actividad no incluye el número total de entregas.
- **Periodo**: solo meses naturales completos y ningún filtro. El recorte lo hace la API.
- **Filtro de localidad**: mínimo de 5 titulares, 5 veterinarios y 5 centros, en el conjunto y en cada fila. Una supresión
  secundaria agrupa también las filas visibles más pequeñas hasta que el grupo cumple, y el acumulado solo suma lo visible. Lo
  mismo decide qué localidades de centros se nombran y cuáles se ofrecen como filtro (`separar`): el total de recetas está en la
  misma pantalla y, restando las visibles, acotaría la oculta. No se
  combina con otros filtros ni compara con el periodo anterior: la resta entre dos vistas daría la cifra oculta.
- **Mes a mes**: el mínimo se comprueba en cada mes con datos, y solo se muestra lo visible en todos ellos. Con un mínimo sobre el
  periodo entero, octubre (5 recetas) y octubre–noviembre (8) descubrían las 3 de noviembre, de un solo veterinario. Así, la
  resta de dos periodos solo da meses que ya se podían ver. Coste: en periodos largos se nombran menos localidades.
- **Localidad del cliente**: mismo mínimo, no solo titulares; si no, nombraría un pueblo con un único veterinario.
- **Alternatives considered**: exigir solo titulares (un pueblo con un veterinario describiría a ese veterinario); redondear
  cifras (no cuadrarían con el registro).

## R8. Gráficos

- **Decision**: una tabla con barra en cada fila (gráfico y tabla a la vez) y un SVG propio para la evolución, con su tabla
  desplegable. Colores de los tokens existentes; entradas y salidas se distinguen también por etiqueta y forma.
- **Rationale**: cubre la spec y la accesibilidad sin dependencias.
- **Alternatives considered**: Recharts o ECharts (peso y accesibilidad adicional); tarta (peor comparación); mapa (fuera de
  alcance).

## R9. Descargas

- **Decision**: solo XLSX, con `aXlsx`, generado desde la misma respuesta que la pantalla. Auditoría
  `exportar_analisis` antes de enviar.
- **Rationale**: en XLSX los textos se guardan como texto; en CSV un centro que empiece por `=` podría ejecutarse como fórmula.

## R10. Interruptor

- **Decision**: `ANALYTICS_DASHBOARD=enabled|disabled`, por defecto `disabled`, como `MANUAL_PRESCRIPTION_ENTRY`. Apagado, la
  API responde 404 y el menú no aparece.
- **Rationale**: la base jurídica está pendiente de confirmar; permite desplegar sin activar el tratamiento.

## R12. Oposición de un cliente (FR-033)

- **Decision**: `oposicion_estadisticas` guarda huellas (HMAC) del DNI y de nombre y teléfono, comparados como en R7. `oposicion_dato` marca los
  `propietario`, `receta` y `salida_importada` que coinciden: al registrar la oposición y, después, en la transacción que guarda cada dato nuevo.
- **Rationale**: cada venta crea su propio `propietario`, así que una marca en esa ficha se perdería en la siguiente compra. Descifrar a los
  titulares en cada consulta llevaba el panel a 3,5 s; con las marcas basta un filtro en la base de datos.
- **Límites conocidos**: si el cliente usa otro teléfono y no se tiene su DNI, hay que registrarlo también así. No hay lista de personas opuestas,
  porque no se guarda su nombre. Solo cubre a clientes: de los veterinarios no se muestra nada.
- **Alternatives considered**: campo en la ficha del cliente (no hay una ficha única); lista con nombres cifrados (guarda más datos).

## R11. Periodos

- **Decision**: la web calcula los periodos predefinidos y envía `desde` y `hasta`. «Últimos 3 meses» son los dos meses
  anteriores completos y el actual hasta hoy; «Último año», los 11 anteriores y el actual. La API calcula el periodo
  anterior: el mismo número de días, justo antes.
- **Evolución**: hasta 31 días, por días; hasta 182, por semanas (desde el lunes); más, por meses. Los tramos sin datos
  salen con cero. Máximo consultable: 2 años. Con cinco (250.000 salidas), una vista
  llegaba a 631 MB y el servidor tiene 1 GB; para más años habría que sumar en SQL.
