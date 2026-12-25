# Contract: pantalla «Informe anual»

**Ruta**: `/informe-anual?anio=AAAA&version=N`. **Menú**: «Registros y Consultas» → «Informe anual», y enlace en la página «Libros y Registros». Solo para la veterinaria responsable y administración. Sin `anio`, el año anterior si está empezado y no es definitivo; si
no, el actual.

## Pantalla

1. **Año y estado**: selector de año y «Borrador», «Listo para dar por definitivo» o «Definitivo, versión N».
2. **Avisos**: uno por línea, con lo que significa y un enlace para resolverlo si lo hay.
3. **Paso 1. Datos y balance**: datos del establecimiento, existencias iniciales con su origen, entradas, salidas, total, no conformes
   y salidas fraccionadas. Solo en pantalla: robo o pérdida, otros motivos y revisiones.
4. **Paso 2. Confirmar existencias**.
5. **Paso 3. Diferencias y documento**: resultado, explicación, vista del documento, «Imprimir o guardar en PDF» y «Dar por
   definitivo».

### Confirmar existencias

- «Traer la lista de Siweb360» o «Actualizar la lista». Mientras lee: «Leyendo Siweb360. Puede tardar unos minutos; puedes seguir en
  otra pantalla».
- Antes de la tabla, siempre visible: «Cuenta solo cajas enteras. No cuentes las cajas empezadas ni los envases devueltos por
  clientes: ya constan como salidas». Si Siweb360 incluye un envase devuelto, se escriben las unidades sin él y se elige el motivo
  «Devolución de cliente».
- Si se han dejado fuera productos ilimitados: «12 productos con stock ilimitado no están relacionados con ningún medicamento y no
  aparecen. Si alguno lo es, añade su lote».
- Tabla con medicamento, «Código nacional», lote, caducidad, unidades en Siweb360, saldo según los registros, unidades que hay y
  estado. Filtros: «Sin confirmar», «Por revisar», «Con diferencias», «Todas», y búsqueda por medicamento o lote.
- Cada línea: «Coincide» confirma las unidades leídas; «Hay otra cantidad» abre unidades, lote, caducidad, motivo y nota. No hay ningún
  botón para confirmar todas (FR-017).
- «Añadir un lote que falta».
- Si hay ajuste: «Hoy hay 8. Como desde el 1 de enero han salido 2, a 31 de diciembre había 10». Si sale negativo, se avisa de que puede
  faltar por registrar una salida posterior, o de que el resto está en otra línea del mismo lote.
- Con motivo caducado, rotura, alerta sanitaria o devolución a proveedor: «Esto no cuenta como no conforme hasta que se registre». Si el
  año no ha acabado, enlaza a «Nueva retirada»; si ha acabado, explica que una retirada nueva contará en el año en curso y enlaza a la
  importación de retiradas anteriores.
- Los movimientos de Siweb360 sin confirmar salen junto a su lote, con un enlace al apartado para confirmarlos, que está en la misma
  página y es el de «Pendientes». Los dos roles pueden hacerlo.
- «Terminar la confirmación» indica cuántas líneas faltan y lleva a ellas.

### Dar por definitivo

Diálogo con las cifras, el resultado y «Después no se puede cambiar. Para corregirlo se crea otra versión». Una corrección pide el
motivo y, si el año siguiente es definitivo, avisa de que puede afectar a sus existencias iniciales.

## Documento

Orden y textos del modelo del garante, con el año y los datos:

1. Título y referencia legal del modelo.
2. Identificación del establecimiento.
3. Balance anual, en unidades: existencias a 1 de enero, entradas, salidas (\*), total a 31 de diciembre.
4. (\*) No conformes: caducados, rotos/deteriorados, retirados del mercado, **devoluciones a proveedor**, **error de dispensación** y
   total. «Incluidos en las salidas».
5. **Salidas fraccionadas**: número de entregas y de cajas. «Estas cajas ya están incluidas en las salidas».
6. Destino de los no conformes: texto fijo del modelo.
7. «EXISTEN DIFERENCIAS» o «NO EXISTEN DIFERENCIAS», con las unidades que faltan o sobran y la explicación.
8. Lugar, fecha y firma del representante legal, en blanco.

En negrita, lo añadido al modelo.

### Textos fijos

Copiados del modelo del garante; `AAAA` es el año del informe. Los marcados con (+) son añadidos.

```text
REAL DECRETO 666/2023 (ART. 23.7) — REGLAMENTO (UE) 2019/6
INSPECCIÓN ANUAL DE MEDICAMENTOS VETERINARIOS AAAA

IDENTIFICACIÓN DEL ESTABLECIMIENTO
Nombre establecimiento: | NIF: | Dirección - Población:

BALANCE ANUAL DE EXISTENCIAS
CONCEPTO | UNIDADES
EXISTENCIAS INICIALES A 1.01.AAAA
ENTRADAS AAAA
SALIDAS AAAA (*)
TOTAL EXISTENCIAS A 31.12.AAAA

(*) En las salidas están incluidas, a su vez, las correspondientes a los medicamentos veterinarios no conformes, que
corresponden a:

MV NO CONFORMES | UNIDADES
CADUCADOS AAAA
ROTOS/DETERIORADOS AAAA
RETIRADOS DEL MERCADO AAAA
DEVOLUCIONES A PROVEEDOR AAAA (+)
ERROR DE DISPENSACIÓN AAAA (+)
TOTAL MV NO CONFORMES

SALIDAS FRACCIONADAS AAAA (+)
ENTREGAS FRACCIONADAS | CAJAS (+)
Estas cajas ya están incluidas en las salidas. (+)

Destino de los productos no conformes: entrega a gestor de residuos autorizado o devolución a proveedores autorizados.

RESULTADO Y FIRMA
EXISTEN DIFERENCIAS | NO EXISTEN DIFERENCIAS
en las existencias de medicamentos a final de AAAA.
En ............................., a ...... de ............................ de ........
Por el ESTABLECIMIENTO DISPENSADOR
Fdo.: _______________________________ Representante Legal
```

El modelo pone el año del informe en la fecha de la firma. Aquí queda en blanco, porque se firma cuando el año ya ha acabado.

- **Borrador**: marca «BORRADOR» visible en cada página impresa, y «Existencias sin confirmar» en lugar del resultado si falta la
  confirmación.
- **Definitivo**: versión, fecha en que se dio por definitivo y, si es una corrección, «Sustituye a la versión N».
- Al imprimir solo sale el documento, en A4.

## Pantallas actuales

- **Pendientes**, motivo «Devolución de cliente»: casilla «Confirmo que fue un error de dispensación» y elección de la dispensación, o
  «Se dispensó antes de usar la app» con su fecha.
- **Nueva retirada**, en cada línea: «Lo devolvió un cliente», con la ayuda «Márcalo si ya registraste su devolución, para que no
  cuente dos veces en el informe anual».

## Accesibilidad y textos

- Tablas con encabezados, campos con etiqueta y errores junto a su campo. El estado se indica con texto, no solo con color.
- El fin de la lectura se anuncia con `aria-live`. Los diálogos usan `useFocusTrap`.
- Junto a la explicación y las notas: «No escribas nombres ni datos de clientes».
- Glosario: informe anual, existencias iniciales, existencias confirmadas, medicamento no conforme, salida fraccionada, error de
  dispensación, ajuste al 31 de diciembre.
