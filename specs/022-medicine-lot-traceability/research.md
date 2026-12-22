# Research: Trazabilidad de medicamentos por lote (022)

Sin incógnitas abiertas. Cada decisión se ha comprobado contra el código de `main` y de la rama de specs/020.

## R1. Los movimientos salen de las consultas de los registros, con un filtro por medicamento

**Decisión**: `RegistrosService.entradas`, `salidas` y `bajas` (`packages/reports/src/datos.ts`) reciben un filtro
opcional `cns?: string[]` que se aplica en SQL. La trazabilidad las llama con todo el intervalo conservado
(`1900-01-01` a `2999-12-31`). Sin filtro se comportan igual que hoy.

**Por qué**: SC-004 exige totales iguales a los de los registros. Con la misma consulta no pueden discrepar: estados de
recepción, importaciones anuladas, anulaciones, retiradas vinculadas y fecha de registro se deciden en un solo sitio.

**Alternativas**: consultas propias (duplican criterios legales y acabarían divergiendo); una tabla o vista de
movimientos (otra copia que mantener y purgar, contra FR-025).

## R2. Se filtra por código nacional en SQL y por lote en memoria

**Decisión**: se leen todos los movimientos del medicamento y se separan por lote al calcular. El código se compara por
sus seis primeros dígitos (el séptimo es de control, como en 020) y el lote con `claveLote` (sin espacios alrededor ni
mayúsculas).

**Por qué**: los movimientos sin lote y las distintas escrituras del mismo lote hacen falta para los avisos (FR-012). Un
medicamento tiene como mucho unos miles de movimientos en 5 años.

`claveLote` está hoy repetida en `packages/domain/src/conciliacion-movimientos.ts` y
`apps/api/src/servicios/retiradas.ts`: pasa a `packages/shared/src/text.ts` y los tres usos la importan.

**Diferencia con 020**: su ficha agrupa por el texto exacto del lote. Aquí «ab12» y «AB12» son el mismo lote (criterio
del spec, igual que retiradas y conciliación), y el recorrido enseña las escrituras encontradas.

## R3. Se construye sobre specs/020

**Decisión**: implementar después de fusionar 020. Se reutilizan sus `TIPOS_MOVIMIENTO_FICHA`, `MovimientoFicha`,
`TotalesFicha` y la función `totalesDe` de `packages/reports/src/ficha.ts` (hoy privada; se exporta).

**Por qué**: ya define los tipos de movimiento, qué anulaciones restan y cómo se tratan las fracciones. Ambas ramas
tocan además `registros.ts`, la Ayuda y el glosario.

**Alternativa**: partir de `main` y unificar después: dos cálculos del mismo total durante un tiempo.

## R4. Cálculo del recorrido: función pura en `packages/reports`

**Decisión**: `trazarRecorrido()` en `packages/reports/src/trazabilidad.ts`, sin E/S ni reloj. Recibe entradas, salidas,
bajas y altas de un medicamento y devuelve movimientos, orígenes, destinos, totales, saldo y avisos.

**Por qué**: agrega registros con los tipos de ese paquete, como `agruparPorLote`. No decide nada legal, así que no es
una regla de `packages/domain` ni devuelve `reglaVersion`.

## R5. Saldo, altas y fracciones

**Decisión**: saldo = entradas + altas − salidas − bajas, en envases completos. Las **altas justificadas** (entradas de
stock explicadas con un motivo en la conciliación) se muestran aparte para cualquier medicamento, no solo psicótropos.

**Por qué**: hoy solo salen en el registro de psicótropos (DUDA-30). Si aquí se ocultaran, el saldo daría negativo sin
explicación. Como van en su propia línea, los totales de entradas, salidas y bajas siguen coincidiendo con esos registros. El saldo
puede no coincidir con el del registro de psicótropos, que hoy no incluye las entradas y salidas importadas y cuenta las
recepciones descartadas. No son un origen: no dicen de qué proveedor vino el envase.

## R6. Ajustes de entrada

**Decisión**: no se lee `recepcion_ajuste`. La tabla existe, pero ninguna parte de la app escribe en ella y los
registros oficiales tampoco la cuentan. Las correcciones que sí existen (cabecera de la recepción) ya vienen aplicadas y
su historial se ve al abrir la recepción.

**Por qué**: leerla solo aquí haría que el recorrido no coincidiera con los registros el día en que se use. Cuando se
implementen los ajustes, deben sumarse en `RegistrosService.entradas()` y llegarán solos al recorrido.

## R7. Búsqueda: claves en SQL y totales con R1

**Decisión**: `POST /api/trazabilidad/buscar`. Una consulta `UNION ALL` sobre las seis fuentes (recepciones, entradas
importadas, dispensaciones, salidas importadas, retiradas y movimientos justificados con motivo) localiza las parejas
medicamento + lote; después se calculan sus totales con R1 y R4. Máximo 50 resultados, con aviso de que hay más.

| Campo                             | Comparación                                    |
| --------------------------------- | ---------------------------------------------- |
| Código nacional                   | 6 o 7 dígitos: igualdad de los seis primeros   |
| Nº de serie                       | igualdad                                       |
| Lote, albarán, receta, retirada   | contiene, sin mayúsculas ni espacios alrededor |
| Nombre del medicamento, proveedor | contiene, además sin tildes                    |

El filtro de fechas se aplica al movimiento que coincide. Los caracteres `%`, `_` y `\` se escapan.

**Tildes**: con `translate(lower(x), 'áéíóúüñ', 'aeiouun')`. `unaccent` es opcional en las migraciones y no está en
PGlite, la base de datos de los tests.

**Dónde**: `RegistrosService.buscarLotes()`, junto a las demás consultas. `packages/reports` ya tiene tests de
integración con PostgreSQL 16; `apps/api` no.

**POST y no GET**: el texto es libre y alguien puede escribir un nombre; en la dirección acabaría en los logs (FR-023).

**Índices**: ninguno nuevo. Para una tienda (del orden de 50.000 movimientos en 5 años, estimación por confirmar) basta
recorrer las tablas. Se mide con ese volumen antes de dar por cumplido SC-003; si no llega, se añaden índices.

## R8. Escaneo

**Decisión**: un solo campo, el `CampoEscaneo` existente (lector, cámara, móvil emparejado y teclado). Lo leído pasa por
`POST /api/scan/parse`: con medicamento y lote abre el recorrido del lote; si es una lectura con solo el medicamento,
abre el del medicamento completo (FR-007b). Lo tecleado que no traiga ambos se busca tal cual, para que un lote numérico no se tome por un código
de barras.

## R9. Vista gráfica sin dependencias

**Decisión**: tres columnas en HTML y CSS (orígenes, lote, destinos) unidas por conectores, con las unidades escritas en
cada tarjeta. Los destinos son botones que filtran la lista de movimientos de debajo. En pantallas estrechas se apila.
Con más de 6 entradas, los orígenes se agrupan por proveedor.

**Por qué**: el recorrido siempre tiene tres niveles y como mucho seis tipos de destino. Con texto y botones reales
funciona con teclado y lector de pantalla, y se imprime.

**Alternativas**: librería de grafos o de Sankey (dependencia pesada sin necesidad, contra la constitución); imagen SVG
(habría que rehacer la accesibilidad).

## R10. Informe

**Decisión**: imprimir la propia página con la hoja de impresión del navegador, como el albarán de retirada, y Excel con
`aXlsx` (hojas Resumen, Entradas, Salidas y Bajas; sin lote, también Lotes). El informe no se guarda.

La lista de contactos no se imprime con el informe (`print:hidden`) y tiene su propio Excel.

**Fecha desde la que hay registros** (FR-018): la del movimiento más antiguo que se conserva. «Hoy menos 5 años» sería
engañoso mientras la app tenga menos de 5 años de datos.

**Alternativa**: generar PDF en el servidor (dependencia nueva para lo que ya hace «Guardar como PDF»).

## R11. Lista de contactos

**Decisión**: `POST /api/trazabilidad/contactos` con medicamento, lote y motivo. Roles: los que leen registros
(empleado, veterinaria responsable y administración). El servicio escribe la auditoría **antes** de devolver datos, en
pantalla y en cada descarga; si la auditoría falla, no hay datos.

El motivo se elige de una lista cerrada: alerta sanitaria, requerimiento de la autoridad, reclamación al proveedor o
problema de calidad. Con texto libre no se podría garantizar que la auditoría, que nunca se purga, no tenga datos
personales (FR-021).

Nombre y teléfono salen de `salidas({ incluirPropietario: true })`. El DNI y la dirección se descartan en el servicio,
antes de construir la respuesta. Las salidas anuladas no aparecen.

## R12. Enlaces a los documentos

**Decisión**: el enlace solo se muestra a quien puede abrir el documento. Recetas y recepciones admiten empleado y
veterinaria responsable; las retiradas, también administración. Los movimientos importados y las ventas sin receta no
tienen documento y muestran solo su referencia.

## R13. Número de serie

**Decisión**: una salida se atribuye a una entrada concreta solo si su serie está en los `seriales` de una única entrada
del mismo medicamento y lote. Si no, el recorrido solo dice los orígenes posibles del lote.
