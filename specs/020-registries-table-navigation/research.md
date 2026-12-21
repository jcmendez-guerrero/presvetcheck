# Research: Tabla de registros navegable

Todas las dudas técnicas quedan resueltas; no hay ningún NEEDS CLARIFICATION.

## R1. Dónde se filtra y se ordena

- **Decision**: en el navegador, sobre las filas ya cargadas.
- **Rationale**: los `GET /api/registros/*` ya devuelven el periodo completo. Filtrar en la API obligaría a cambiar seis
  endpoints con columnas distintas sin ahorrar nada, y pondría en riesgo las exportaciones (FR-008).
- **Alternatives considered**: filtrar en la API como en specs/014. Allí tenía sentido porque solo se cargaban 50 filas.

## R2. Rendimiento con 5.000 filas

- **Decision**: se filtran y ordenan todas las filas, pero se pintan de 100 en 100, con «Anterior» y «Siguiente» como en
  Recepciones. El texto normalizado de las celdas se calcula una vez por tabla, y la escritura usa `useDeferredValue`.
- **Rationale**: 5.000 filas × 36 columnas son 180.000 celdas en pantalla; ese es el coste, no el filtro.
- **Alternatives considered**: lista virtual (dependencia nueva y peor para lectores de pantalla); pintar todo (lo actual).

## R3. Búsqueda

- **Decision**: `normalizeText` de `@mmx/shared` en la celda y en lo escrito, y «contiene».
- **Rationale**: ya quita tildes, mayúsculas y espacios de más (FR-003).
- **Nota**: una celda vacía no coincide con ningún texto. Si lo escrito queda vacío al normalizar, no filtra.

## R4. Orden

- **Decision**: el tipo se decide por columna, mirando sus celdas no vacías: todas dd/mm/aaaa → fecha; todas numéricas
  → número; si no, texto con `Intl.Collator('es', { numeric: true })`. Las vacías van siempre al final.
- **Rationale**: la API devuelve celdas sin tipo. Decidir por columna evita comparar un número con un texto, que daría un
  orden incoherente en columnas mixtas como «LOTE».
- **Nota**: «UNIDADES DISPENSADAS» puede ser texto («1 caja 20 comprimidos»). Se ordena por el número inicial; no se
  comparan cajas con comprimidos sueltos.
- **Alternatives considered**: que la API mande el tipo de cada columna; más cambio para el mismo resultado.

## R5. Formatos de copia

- **Decision**: texto separado por tabuladores. Una celda con tabulador, salto de línea o comillas va entre comillas, con
  las internas duplicadas. Se copia con `copiarAlPortapapeles`.
- **Fórmulas**: los valores pueden venir de ficheros importados o de lecturas automáticas. Si uno empieza por `=` o `@`,
  o por `+` o `-` sin ser un número, se antepone un apóstrofo para que la hoja no lo ejecute. Es la única alteración.
- **Límite conocido**: al pegar, la hoja de cálculo puede convertir valores: un lote «00123» puede quedar en «123». El CSV
  actual tiene el mismo límite. Para conservarlos, la columna de destino debe tener formato de texto, o se usa la
  exportación XLSX. El diálogo de copia lo avisa.
- **Alternatives considered**: copiar también HTML con formato de texto por celda. Depende de cada programa y obligaría a
  duplicar el ayudante de copia; se puede añadir si el aviso no basta.

## R6. Cómo se elige el formato

- **Decision**: un botón por fila abre un diálogo pequeño con las tres opciones. Si la copia falla, el mismo diálogo
  enseña el texto seleccionado.
- **Rationale**: son dos acciones (SC-004). Un menú desplegable quedaría recortado por el desplazamiento de la tabla.
- **Nota**: el método alternativo de `copiarAlPortapapeles` quita el foco al botón; el diálogo debe devolverlo.

## R7. Datos de la ficha

- **Decision**: `GET /api/registros/medicamento/:cn` llama a `reg.entradas`, `reg.salidas` y `reg.bajas`, filtra por
  código nacional y agrupa con una función pura. Los datos de catálogo salen de la caché local.
- **Rationale**: con las mismas consultas, la ficha y los registros no pueden discrepar (SC-005).
- **Coste**: carga el periodo entero para un medicamento, igual que abrir «Ver entradas y salidas». Si un día es lento, se
  filtra por código en SQL.
- **Alternatives considered**: calcular la ficha en el navegador (la tabla abierta no tiene todos los movimientos);
  consultas SQL nuevas (duplican reglas de fecha e importaciones anuladas).

## R8. Anulaciones, fracciones y altas

- **Salida anulada**: se ve marcada como «Anulada» y no suma. `reg.salidas` ya la devuelve así.
- **Baja anulada**: `reg.bajas` devuelve la baja y su anulación. Se ven las dos y la anulación resta.
- **Fracciones**: los totales son de envases completos, como el registro de psicótropos. Una fracción muestra su texto y
  el total avisa de que hay fracciones aparte.
- **Altas justificadas**: solo constan en el registro de psicótropos (DUDA-30). Si el medicamento es psicótropo, se
  añaden desde `reg.psicotropos`, en una columna propia y sin mezclarlas con las entradas.
- **Consecuencia**: SC-005 se precisa en la especificación: la suma excluye lo anulado.

## R9. Agrupación por lote

- **Decision**: por el texto exacto del lote, sin espacios en los extremos. Si un lote tiene varias caducidades, se
  enseñan todas. Sin lote → «Sin lote», al final.
- **Rationale**: unir lotes parecidos o elegir una caducidad escondería una discrepancia que hay que ver.

## R10. Periodo y estado

- **Decision**: la tabla guarda el periodo con el que se cargó y la ficha usa ese, no el del formulario, que puede haber
  cambiado después. Cada carga monta la tabla de nuevo, lo que reinicia filtros y orden (FR-007).
- «Filtrar la tabla por este medicamento» sustituye los demás filtros; si no, podría no verse ninguna fila.

## R11. Hallazgo fuera de alcance: recepciones descartadas en psicótropos

`RegistrosService.psicotropos` incluye las entradas con estado distinto de `ABIERTA`, y por tanto también las
`DESCARTADA`. `entradas` las excluye. Según el código, una recepción descartada con un psicótropo sumaría en su registro
y en su saldo. Falta confirmarlo con una prueba. No se corrige aquí porque cambia un registro legal; mientras siga así,
la ficha (que usa `entradas`) puede no coincidir con ese registro en ese caso.
