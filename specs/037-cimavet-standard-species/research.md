# Research: Especies de destino según el estándar de CIMAVet

Fuentes: código del repositorio y `DICCIONARIO_ESPECIES_DESTINO.xml` con `PrescripcionVET.xml` descargados (371 especies,
138 usadas). No se han consultado datos del entorno.

## R1. Dónde vive la correspondencia

- **Decision**: función pura en `packages/domain/src/especies.ts`; `packages/db/src/especies.ts` carga sus datos.
- **Rationale**: hoy hay dos copias de `especiePorTexto` (`MedicamentosService` y `CimavetRepository`) y una expresión
  regular en `borrador.ts`. Con una sola, el mismo texto da siempre la misma especie (FR-008).
- **Alternatives considered**: hacerlo en SQL: se duplicaría al leer recetas y sería más difícil de probar.

## R2. Orden de la correspondencia

- **Decision**: 1) nombre oficial, exacto o cambiando entre singular y plural (`s`, `es`), en los dos sentidos; 2) sinónimo de
  `especies.v1.yaml`; 3) asignación de la veterinaria responsable. Si no hay nada, queda sin identificar. Las genéricas y
  las excluidas no se asignan en los pasos 1 y 2. Los tres pasos valen en todos los flujos (FR-008).
- **Rationale**: lo oficial manda. Una asignación manual no puede cambiar lo que dice CIMAVet.
- **Consecuencia**: «perra» pasa de proponer «Perros» (14) a «Perras» (323), que es su nombre oficial. La autorización no
  cambia, porque `especie_padre` ya cubre 323 con 14. En Análisis «Perras» y «Perros» son filas distintas.

## R3. Clasificación de las entradas del diccionario (D-21)

- **Decision**: `config/rules/especies.v1.yaml` con `sinonimos`, `excluidas`, `genericas`, `produccion` y `habituales`.
  - **excluidas** (25): no se ofrecen ni se reconocen. Ningún medicamento usa ninguna.
    - Con asterisco: 33, 50, 66, 67, 88, 92, 93, 95, 100, 111 («Instalaciones ganaderas»), 123, 142, 156 y 157.
    - «Equino» (6), «Todas las especies» (87), «Humanos» (256), «Sin especificar» (350), «Todas las especies…» (355 a 359
      y 368) y «Todos los rumiantes» (371).
  - **genericas** (71): grupos de animales. Se ofrecen, pero nunca se asignan solas a partir de un texto.
    - Usadas por algún medicamento: 11, 12, 43, 97, 99, 106, 126, 128, 133, 136, 148, 154, 306 y 370.
    - Sin uso: 68, 72, 73, 74, 90, 96, 113, 114, 135, 137, 172, 174 a 179, 182, 183, 210, 235, 236, 240, 252, 273, 274,
      280, 285 a 305, 315 a 320, 339, 346 y 369.
  - **produccion**: los valores actuales de las diez especies de la revisión. Las subcategorías de `especie_padre` toman el
    de su especie base.
  - **habituales**: esas mismas diez, en el orden actual.
- **Rationale**: son criterios de la veterinaria responsable, no de código. Se marcan con `TODO(decision D-21)`.
- **Alternatives considered**: calcular las habituales con las recetas: más código para casi el mismo resultado.

## R4. Nombres repetidos

- **Decision**: entre códigos con el mismo nombre normalizado, el canónico es el vigente que más medicamentos usan y, si
  empatan, el menor. Los demás se traducen al canónico al mostrar y agrupar. Para la autorización se traducen tanto la especie de la
  receta como las del medicamento, en el punto donde la API lo carga, y así el motor recibe códigos ya unificados.
- **Rationale**: «Pavos» es 9 (258 usos) y 84 (0); «Cabras», 203 (64) y 372 (0); «Ovejas gestantes», 76 (3) y 163 (0).

## R5. Especies retiradas por CIMAVet

- **Decision**: columna `vigente` en `cimavet_maestra`. Tras leer entero el diccionario de especies, las no vistas pasan a
  `false`. Si el fichero falta o no trae registros, no se toca nada.
- **Rationale**: hoy la importación solo inserta y actualiza, así que una especie retirada se ofrecería siempre.

## R6. Salidas nuevas

- **Decision**: columna `dispensacion.especie_ids integer[]`, nula en las anteriores. `especie_txt` guarda los nombres
  oficiales; si la especie no se ha identificado, el texto escrito.
- **Rationale**: una venta sin receta puede llevar todas las especies autorizadas. Añadir una columna no dispara el trigger
  de solo inserción.

## R7. Salidas anteriores e importadas

- **Decision**: conciliar al leer. `RegistrosService` calcula los códigos con `especie_ids` o, si es nulo, con el texto.
  Las asignaciones van en `especie_conciliacion`, de solo inserción; vale la última de cada texto. Se documenta en el
  ADR-26.
- **Rationale**: las tablas de registro no admiten cambios (FR-014) y una corrección se aplica a todo el histórico.
- **Alternatives considered**: rellenar `especie_ids` con una migración: prohibido por el trigger y por la constitución.

## R8. Textos con varias especies

- **Decision**: se prueba el texto entero; si no, se parte por comas uniendo primero los tramos más largos, porque dos
  nombres oficiales llevan coma («Aves de corral, excepto pavos», «Bovino, incluídos los búfalos»). Si algún tramo no se
  identifica, ESPECIE muestra el texto original entero y solo ese tramo queda pendiente.
- **Rationale**: no se mezcla lo oficial con lo no identificado en una misma celda.
- **Análisis**: una receta con cero o con varias especies cuenta como «Sin identificar».

## R9. Autorización mostrada

- **Decision**: `resumen`, `buscar` y `opcionesSoloPA` usan `autorizadoParaEspecie` o `especiesEquivalentes`, como el
  motor.
- **Rationale**: hoy comparan el código exacto. Con «Perras gestantes» dirían «no autorizado» y marcarían cascada, mientras
  el motor la da por autorizada (FR-011).

## R10. Productora de alimentos sin clasificar

- **Decision**: campo `especieProduccionRespondida` en la confirmación. La API rechaza confirmar
  (`ESPECIE_PRODUCCION_SIN_RESPONDER`) si la especie no tiene valor en las reglas y el campo no es `true`. Los borradores
  se guardan sin él.
- **Rationale**: evita convertir `especieProduccion` en nulo en todo el motor. Se valida en la API, no solo en pantalla.

## R11. Selector

- **Decision**: `<select>` nativo con grupos «Habituales» y «Todas», y un campo de búsqueda que filtra sus opciones.
- **Rationale**: accesible en ratón, teclado y móvil sin escribir un combobox; las pruebas e2e siguen usando
  `selectOption`.

## R12. Columna del texto original

- **Decision**: `ESPECIE (TEXTO ORIGINAL)` al final de `COLUMNAS_INTERNAS` y de `COLUMNAS_TODAS_SALIDAS`, antes de las
  columnas opcionales del propietario. Muestra siempre lo guardado.
- **Rationale**: la importación busca la cabecera exacta «especie», así que volver a importar un fichero exportado no la
  confunde.
