/**
 * Contenido de la Ayuda como datos: lo pinta la web (apps/web/src/paginas/ayuda.tsx) y lo indexa el asistente de
 * consultas para citarlo. Describe el comportamiento de la app; las reglas legales están en el motor de reglas,
 * no aquí.
 */
export type Inline = string | { b: string };
export type Bloque = { p: Inline[] } | { lista: Inline[][] };
export interface SeccionAyuda {
  id: string;
  titulo: string;
  bloques: Bloque[];
}

export const SECCIONES_AYUDA: SeccionAyuda[] = [
  {
    id: 'empezar',
    titulo: 'Empezar: sesión, perfiles y móvil',
    bloques: [
      {
        p: [
          'Se entra con la cuenta de Microsoft de la farmacia. Arriba a la derecha está tu nombre y ',
          { b: 'Cerrar sesión' },
          ' (también desconecta el móvil emparejado).',
        ],
      },
      {
        lista: [
          [{ b: 'Empleado/a' }, ': recetas, ventas, recepciones, pendientes y registros.'],
          [{ b: 'Veterinaria responsable' }, ': lo mismo y, además, importar datos anteriores.'],
          [
            { b: 'Administración' },
            ': configuración (distribuidores, mapeo con Siweb360, reglas…). No participa en la operativa.',
          ],
        ],
      },
      {
        p: [
          { b: 'Móvil' },
          ' (barra de arriba): enseña un código QR. Léelo con la cámara del móvil y desde él podrás fotografiar recetas y albaranes o facturas, y leer los códigos de los envases; todo llega a la pantalla del ordenador. El emparejamiento caduca solo y no debe compartirse.',
        ],
      },
      {
        p: [
          { b: 'Plegar menú' },
          ' (arriba, junto al logotipo): deja el menú lateral solo con iconos y da más sitio a la pantalla. Al pasar el ratón por un icono, o al llegar con el tabulador, sale su nombre. El navegador recuerda cómo lo dejaste; en pantallas estrechas el menú se abre completo con el botón de menú.',
        ],
      },
    ],
  },
  {
    id: 'inicio',
    titulo: 'Inicio',
    bloques: [
      { p: ['Accesos directos a las tareas del día:'] },
      {
        lista: [
          [{ b: 'Receta' }, ': dispensar con receta veterinaria.'],
          [
            { b: 'Venta sin receta' },
            ' y ',
            { b: 'Pedido online' },
            ': medicamentos que no necesitan receta (se registran como salida sin receta, presencial u online). En la tienda puedes ofrecer al cliente dejar su nombre y su teléfono: es voluntario y solo sirve para avisarle si se retira el lote.',
          ],
          [{ b: 'Recepción de mercancía' }, ': dar entrada a lo que llega de los distribuidores.'],
        ],
      },
      {
        p: [
          'Debajo, los contadores: sustituciones pendientes, discrepancias con el TPV, recetas no conformes e incidencias de sincronización. Si hay recetas dispensadas con el registro por completar, sale un aviso con el enlace.',
        ],
      },
    ],
  },
  {
    id: 'receta',
    titulo: 'Receta: foto y lectura automática',
    bloques: [
      {
        p: [
          'Haz una foto de la receta entera (o sube un PDF), sobre fondo liso y con buena luz; si tiene varias páginas, añádelas todas. También puede hacerse desde el móvil emparejado. Mientras se prepara la foto verás «Procesando la foto…»: espera a que termine antes de hacer otra.',
        ],
      },
      {
        p: [
          'La app lee la receta con Document Intelligence y rellena los datos. Los campos marcados ',
          { b: 'Revisar' },
          ' se han leído con poca seguridad o no se han encontrado. Si la lectura falla, se pueden escribir a mano.',
        ],
      },
    ],
  },
  {
    id: 'revision',
    titulo: 'Revisión de la receta',
    bloques: [
      { p: ['Se comprueba cada dato con la receta original, que se ve a la izquierda (con zoom).'] },
      {
        lista: [
          [
            { b: 'Varios medicamentos detectados' },
            ': si la app lee más de uno, indica para cada uno si «Está en la receta» o «No está en la receta». Usa «No está en la receta» solo cuando la app se ha equivocado al leer. Si está recetado pero el propietario no lo quiere, marca «Está en la receta» e indícalo después en el resultado.',
          ],
          [
            { b: 'Medicamento' },
            ': el buscador de CIMAVet está arriba de cada medicamento. Lo que escribes ahí rellena también el nombre «como pone la receta». Elige siempre la presentación exacta: la app nunca elige sola. Mientras busca verás «Buscando en CIMAVet…». Si el medicamento no aparece en CIMAVet (no figura entre los veterinarios) puede ser de uso humano: la app no deja dispensarlo y hay que revisarlo con el farmacéutico garante.',
          ],
          [
            { b: 'Stock' },
            ': al elegir el medicamento se ve cuánto hay en la farmacia (Siweb360) y el lote a usar. Si no se puede validar el stock (el código nacional no está relacionado con ningún producto de Siweb360), indica el producto: elige uno de los parecidos o escribe su SKU. La relación queda guardada para las próximas veces. Si el SKU o el nombre en Siweb360 no llevan el código nacional, puedes crear una tarea para renombrarlo (Siweb360 no permite cambiarlo desde la app).',
          ],
          [
            { b: 'Veterinario' },
            ': nº de colegiado, nombre, colegio, teléfono, correo, clínica y dirección (la dirección va en el registro de salidas). Si la app ya lo conoce, ofrece rellenar lo que falte; también puedes buscarlo en Siweb360. Lo rellenado así lleva la marca «No consta en la receta»: sigue contando como dato que falta y sale vacío en el registro de salidas. Si lo ves en la receta, pulsa «Consta en la receta».',
          ],
          [
            { b: 'Especie' },
            ': se elige de la lista de CIMAVet; escribe parte del nombre en «Buscar especie» para encontrarla. Si la app reconoce lo que pone la receta, la deja propuesta, y lo leído se ve al lado. Con algunas especies hay que indicar si el animal es productor de alimentos.',
          ],
          [
            { b: 'Especies productoras' },
            ' (bovino, porcino, aves…): los datos del registro (REGA, identificación, nº de animales, tiempo de espera, posología) se piden antes de dispensar.',
          ],
        ],
      },
      {
        p: [
          'Marca ',
          { b: 'He comprobado con la receta original…' },
          ' y pulsa ',
          { b: 'Ver qué dispensar' },
          '. Antes de seguir, la app comprueba los datos obligatorios (firma, fechas, colegiado, validez…). Si falta algo, lo enseña con «Dónde mirar» y «Qué hacer»: corrígelo y vuelve a pulsar. Si de verdad no consta en la receta, puedes «Continuar igualmente» y el resultado lo indicará.',
        ],
      },
    ],
  },
  {
    id: 'resultado',
    titulo: 'Resultado: qué dispensar',
    bloques: [
      { p: ['Para cada medicamento, la app propone qué hacer:'] },
      {
        lista: [
          [
            { b: 'Dispensar' },
            ' (o dispensar con aviso): hay stock y la receta es correcta. Se indica el lote recomendado (el que caduca antes).',
          ],
          [
            { b: 'Dispensar en fracción' },
            ': no queda la caja, pero sí blísteres o unidades sueltas, y CIMAVet autoriza fraccionar el medicamento. Cada formato se muestra por separado. Si el propietario no la quiere, púlsalo y la app propone la siguiente opción.',
          ],
          [
            { b: 'Productos por clasificar' },
            ': la app no sabe si un producto de Siweb360 es la caja o una fracción y no usa sus existencias. Pulsa «Clasificar productos» e indícalo; si es una fracción, escribe también su formato.',
          ],
          [
            { b: 'Sustituir' },
            ': no hay el prescrito, pero sí un equivalente según las reglas (misma composición, forma compatible, vía, especie e indicación, sin exclusiones).',
          ],
          [{ b: 'Pedir' }, ': no hay ni equivalente. Puedes añadirlo a la lista de pedido.'],
          [
            { b: 'Stock sin confirmar' },
            ': Siweb360 no ha respondido o el producto no está relacionado. Puedes relacionarlo con su SKU desde la misma tarjeta.',
          ],
          [
            { b: 'No conforme' },
            ': la receta tiene un defecto. Algunos defectos de forma se pueden forzar («Dispensar igualmente») con justificación; los graves no.',
          ],
        ],
      },
      { p: ['Si CIMAVet indica problemas de suministro, se avisa en el medicamento y en sus equivalentes.'] },
      {
        p: [
          { b: 'El propietario no lo quiere' },
          ': para un medicamento recetado que no se va a llevar, o para lo que falta por entregar. Consta como recetado y no entregado, se cancela su pedido y la receta se cierra al entregar el resto. La receta en papel se queda en la farmacia. Se puede deshacer hasta que la receta se cierra.',
        ],
      },
    ],
  },
  {
    id: 'dispensar',
    titulo: 'Dispensación y registro de salidas',
    bloques: [
      {
        lista: [
          [
            { b: 'Escanea el envase' },
            ' (DataMatrix, código QR o código de barras), con el lector o con el móvil, o escribe el código a mano. La app comprueba que es el medicamento correcto y toma lote y caducidad.',
          ],
          [
            'En ',
            { b: 'modo formación' },
            ', con la fecha original, la app propone el lote que consta en las ventas de ese día. Compruébalo y pulsa «Confirmar este lote»; si hubo varios, elige el que se entregó. Si fue otro, escanéalo o escríbelo. En ventas antiguas puede no constar el lote.',
          ],
          [
            'Según el caso aparecen: dispensación parcial, cambio de formato, nota de administración para el tutor, identidad de quien retira un psicótropo y la etiqueta para el dorso de la receta.',
          ],
          [
            'Para entregar una ',
            { b: 'fracción' },
            ', marca «Dispensación fraccionada» e indica formato, cantidad, lote, motivo y que el propietario está de acuerdo. Al registrarla, ese medicamento queda cerrado: no se puede entregar el resto con la misma receta. Cobra el producto de fracción que indica la app, no la caja.',
          ],
          [
            'Al terminar, rellena los ',
            { b: 'datos del registro' },
            ' (titular, veterinario, indicación, posología…) y pulsa «Guardar el registro», o «Dejar pendiente» para completarlo después desde Pendientes.',
          ],
          ['Recuerda cobrar en el TPV: cada salida se concilia con los tickets de Siweb360.'],
        ],
      },
    ],
  },
  {
    id: 'sustitucion',
    titulo: 'Sustitución de un medicamento',
    bloques: [
      { p: ['Sigue el procedimiento de sustitución cargado en la app:'] },
      {
        lista: [
          [{ b: 'Consentimiento del tutor' }, ' (obligatorio).'],
          [
            { b: 'Aviso al veterinario prescriptor' },
            ' (obligatorio salvo urgencia justificada). La app prepara el texto para correo o WhatsApp.',
          ],
          [
            { b: 'Separa la receta' },
            ' en la bandeja de sustituciones con la etiqueta al dorso (medicamento, código nacional, lote y fecha).',
          ],
          [
            { b: 'Firma del farmacéutico garante' },
            ': firma las recetas apartadas en su visita mensual y el empleado lo registra en la app. Si pasan más de 35 días sin firma, sale como alerta.',
          ],
        ],
      },
    ],
  },
  {
    id: 'pendientes',
    titulo: 'Pendientes',
    bloques: [
      {
        lista: [
          [
            { b: 'Recetas a la espera de pedido' },
            ': recetas a las que les falta algún medicamento. Búscalas por número de receta, medicamento o código nacional y ábrelas para completar la entrega. «Ha llegado» indica que se ha recibido, pero no reserva existencias. Si aún no se ha entregado nada y ya no hace falta esperar, pulsa «Ya no se espera». Si ya se entregó una parte, pulsa «El propietario no lo quiere»: la receta se cierra cuando no falta nada más.',
          ],
          [
            { b: 'Datos del registro por completar' },
            ': recetas dispensadas cuyo registro de salidas quedó pendiente.',
          ],
          [
            { b: 'Salidas pendientes de conciliar con el TPV' },
            ': aún no se ha encontrado su ticket. «Conciliar ahora» lo vuelve a intentar (también se hace cada día).',
          ],
          [
            { b: 'Discrepancias con el TPV' },
            ': la salida y el ticket no cuadran (por ejemplo, otras unidades).',
          ],
          [{ b: 'Sustituciones en curso' }, ': las que esperan algún paso, como la firma del garante.'],
          [
            { b: 'Veterinarios y clínicas' },
            ': cuántos hay por revisar. Se resuelven en su propia pantalla.',
          ],
          [
            { b: 'Especies sin identificar' },
            ' (solo la veterinaria responsable): especies escritas en salidas ya registradas que no coinciden con ninguna de CIMAVet. Al asignar una, cambia en los registros, en las exportaciones y en Análisis. El texto original no se modifica: sigue en la columna «ESPECIE (TEXTO ORIGINAL)». La asignación se puede cambiar o quitar.',
          ],
        ],
      },
    ],
  },
  {
    id: 'contactos',
    titulo: 'Veterinarios y clínicas',
    bloques: [
      {
        p: [
          'Al guardar una receta comprobada, la app registra al veterinario y a su clínica como proveedores en Siweb360. No hay que hacer nada y la dispensación nunca espera. En esta pantalla queda solo lo que necesita una decisión. Los empleados la pueden consultar; resuelven administración o la veterinaria responsable.',
        ],
      },
      {
        lista: [
          [
            { b: 'Por revisar' },
            ': falta un dato (por ejemplo, el colegio), hay un contacto parecido en Siweb360 o Siweb360 no lo ha aceptado. Mira los parecidos y elige «Es este» o «No es ninguno: crear nuevo». Si es una clínica que la app ya conoce, elige «Es la misma» y las dos fichas quedan en una; no se puede deshacer. Los contactos no se pueden borrar desde la app.',
          ],
          [
            { b: 'Diferencias' },
            ': un dato no coincide con la receta o con Siweb360. Si el veterinario aparece en otra clínica, indica si ha cambiado, si trabaja en las dos o si es un error. En los demás datos, elige qué valor vale.',
          ],
          [
            { b: 'Conciliaciones' },
            ': cada lunes la app compara sus datos con Siweb360. Administración puede lanzarla con «Conciliar ahora».',
          ],
        ],
      },
    ],
  },
  {
    id: 'recepciones',
    titulo: 'Recepción de mercancía',
    bloques: [
      { p: ['Al empezar una recepción hay dos caminos:'] },
      {
        lista: [
          [
            { b: 'Leer el albarán o la factura' },
            ' (foto o PDF, de hasta 10 páginas): la app lee el número, el proveedor, la fecha y las líneas con su lote y caducidad, y rellena la cabecera. Guarda las fotos y lo leído (se pueden ver dentro de la recepción). También puedes fotografiarlo con el móvil emparejado («Albarán o factura»): llega a esta pantalla para que lo revises.',
          ],
          [{ b: 'Registrar a mano' }, ': distribuidor, nº de albarán, fecha de compra y fecha de recepción.'],
        ],
      },
      {
        p: [
          { b: 'Duplicados' },
          ': si ya hay una recepción del mismo albarán y distribuidor, o si ese mismo fichero ya se registró, la app lo avisa con el enlace y no deja continuar salvo que confirmes que es otro albarán.',
        ],
      },
      {
        p: [
          'Dentro de la recepción, cada línea leída se revisa con el envase: «Revisar y añadir» la copia al formulario (con lote, caducidad, unidades y precio) y la confirmas escaneando el envase. Reglas:',
        ],
      },
      {
        lista: [
          ['No se puede dar entrada a un producto caducado.'],
          ['El precio neto es sin IVA ni recargo de equivalencia.'],
          ['Principio activo y forma salen siempre de CIMAVet.'],
          [
            { b: 'Otro producto (sin CIMAVet)' },
            ': lo que no es medicamento (collares, piensos…). Da entrada de stock y actualiza costes en Siweb360 como un medicamento, pero no va al registro de entradas, que solo es obligatorio para medicamentos.',
          ],
          [
            'Para finalizar, ninguna línea puede tener datos obligatorios sin completar (lápiz para modificarla).',
          ],
        ],
      },
      {
        p: [
          { b: 'Como la factura' },
          ': el documento se ve a la izquierda (con zoom) y los datos a la derecha. Cada línea lleva precio, descuento, IVA y recargo de equivalencia, y abajo están la base, el IVA, el recargo y el total, comparados con el total del documento. El ',
          { b: 'régimen' },
          ' de la cabecera indica si el documento lleva recargo de equivalencia (lo normal en farmacia) o solo IVA.',
        ],
      },
      {
        lista: [
          [
            { b: 'SKU de Siweb360' },
            ': en cada medicamento se ve el producto de Siweb360 relacionado; con «Elegir SKU» o «Cambiar» se indica otro, y queda relacionado para las próximas veces. Los otros productos se buscan por su código de barras; si no aparece, escribe el SKU y, si a ese producto le falta el código de barras en Siweb360, se le añade al finalizar.',
          ],
          [
            { b: 'IVA de otros productos' },
            ': manda el del documento; si no lo trae, se usa el de Siweb360 y, si no, el 21 %. Si el del documento es distinto del de Siweb360, queda una tarea para cambiarlo allí.',
          ],
          [
            { b: 'Actualizar stock' },
            ': al finalizar, da entrada de esas unidades (con lote y caducidad) en Siweb360, si la escritura de stock está activada. Desmárcala si la línea no debe sumar stock.',
          ],
          [
            { b: 'Actualizar coste de la variante' },
            ': ese precio pasa a ser el coste de la variante en Siweb360 y el precio de coste de referencia en la app (informe de precios de coste). El coste del proveedor en Siweb360 se actualiza siempre, esté marcada o no.',
          ],
          [
            { b: 'Modificar o descartar' },
            ': mientras la recepción está abierta se puede cambiar la cabecera o descartarla con un motivo (no se borra). Una recepción finalizada ya no se modifica.',
          ],
        ],
      },
      {
        p: [
          { b: 'Buscar una recepción' },
          ': la tabla de recepciones se puede filtrar por nº de albarán o factura, proveedor, estado y fechas (recepción, compra y registro), y ordenar pulsando la cabecera de cada columna. Las descartadas solo salen si se marcan en «Estado». Al volver de una recepción, la tabla conserva los filtros.',
        ],
      },
    ],
  },
  {
    id: 'retiradas',
    titulo: 'Retiradas de medicamentos',
    bloques: [
      {
        p: [
          'Para sacar del stock medicamentos caducados, devueltos al proveedor, retirados por una alerta sanitaria, rotos o perdidos. Cada retirada es un albarán numerado (RET-año-número) que se puede imprimir y entregar con la mercancía.',
        ],
      },
      {
        lista: [
          [
            { b: 'Código nacional' },
            ': escanéalo o escríbelo. La app propone el lote, la caducidad y el proveedor que constan en el registro de entradas; si el lote no está, los escribes tú.',
          ],
          [
            { b: 'Motivo' },
            ': en «Alerta sanitaria» hay que poner la referencia de la alerta; en «Otro», una nota. Una devolución a proveedor necesita el proveedor y todas sus líneas deben ser del mismo.',
          ],
          [
            { b: 'Actualizar stock en Siweb360' },
            ' (marcada por defecto): la app da la salida de esas unidades en Siweb360 cuando la escritura de retiradas está activada. Si la desmarcas, o no está activada, la app te recuerda que la des a mano.',
          ],
        ],
      },
      {
        p: [
          'Al confirmar se abre el albarán original para imprimir; si lo vuelves a abrir después, sale marcado como «COPIA». Una retirada equivocada se anula con un motivo (no se borra). Anular no devuelve el stock a Siweb360: la app te dice qué unidades pudieron salir. Comprueba en Siweb360 si se dieron de baja y, si es así y vuelven al stock, da la entrada a mano.',
        ],
      },
      {
        p: [
          { b: 'Buscar una retirada' },
          ': filtra la lista por fechas, motivo, proveedor, código nacional o lote; «Quitar filtros» vuelve a enseñarlas todas. Pulsa una cabecera para ordenar. Se muestran como mucho las 500 más recientes.',
        ],
      },
      {
        p: [
          'Las retiradas aparecen en el registro de bajas (con caducidad y proveedor) y, si son psicótropos, en su registro. Si pasados unos días Siweb360 no tiene la salida, la retirada aparece en Pendientes y en el reporte semanal. Si diste la salida de otra forma (en varias veces, varias retiradas juntas o sin lote), vincúlala a su retirada en Pendientes, «Movimientos de Siweb360 sin justificar»: si la explicas con un motivo, la baja se cuenta dos veces. Las retiradas anteriores a la app se pueden importar desde Registros (Importar datos anteriores → Retiradas); las importadas nunca cambian el stock.',
        ],
      },
    ],
  },
  {
    id: 'registros',
    titulo: 'Registros y reportes',
    bloques: [
      {
        lista: [
          [
            { b: 'Salidas' },
            ' por plantilla: A con receta, B sin receta presencial, C sin receta online. En Excel o CSV.',
          ],
          [
            { b: 'Entradas y salidas' },
            ': un mismo Excel con las entradas y las salidas en hojas distintas.',
          ],
          [
            { b: 'Todas las salidas' },
            ': con el tipo de salida, el estado del registro y la conciliación con el TPV.',
          ],
        ],
      },
      {
        p: [
          'Los informes se descargan y se envían después (por ahora la app no los manda por correo). Solo incluyen medicamentos. Los datos del propietario (nombre, móvil, DNI enmascarado y dirección) solo salen si marcas «Incluir datos del propietario»; vale para todas las exportaciones de salidas.',
        ],
      },
      {
        p: [
          { b: 'Buscar en un registro' },
          ': al verlo en pantalla, escribe en «Buscar en toda la tabla» o en el filtro de una columna; no importan las mayúsculas ni las tildes. Pulsa una cabecera para ordenar. Los filtros puestos se leen encima de la tabla: pulsa uno para quitarlo o «Quitar filtros» para quitarlos todos. Los filtros no cambian los ficheros que se descargan, que salen completos.',
        ],
      },
      {
        p: [
          { b: 'Moverse por la tabla' },
          ': el medicamento y sus botones se quedan fijos a la izquierda al desplazarla. Si hay varias páginas, puedes ir a la primera, a la última o escribir un número en «Ir a la página».',
        ],
      },
      {
        p: [
          { b: 'Columnas' },
          ': elige las que quieres ver, o pulsa «Solo lo esencial». Es solo para la pantalla: la búsqueda, la copia de una fila y los ficheros usan siempre todas. Al salir de Registros vuelven a verse todas.',
        ],
      },
      {
        p: [
          { b: 'Copiar una fila' },
          ': el botón «Copiar fila», junto al nombre del medicamento, la copia para una hoja de cálculo (con cabecera o sin ella) o como texto.',
        ],
      },
      {
        p: [
          { b: 'Ver un medicamento' },
          ': el botón de la pastilla, junto al nombre, abre su ficha, con sus datos y sus entradas, salidas y bajas del periodo agrupadas por lote. Son los movimientos registrados en esas fechas, no el stock actual.',
        ],
      },
      {
        p: [
          { b: 'Ver un DNI completo' },
          ': el DNI sale siempre enmascarado. Solo si una ley lo exige (una inspección, un juzgado, la propia persona titular…), administración, con doble factor, puede verlo con el botón «Ver DNI completo» de la fila. Hay que indicar el motivo legal, la referencia del requerimiento y quién lo pide, sin escribir nombres ni DNI. El dato se oculta a los 2 minutos.',
        ],
      },
      {
        p: [
          { b: 'Exportar con el DNI completo' },
          ': en «DNI completo por obligación legal», elige el periodo y, si puedes, un código nacional o un lote, para entregar solo lo que se pide. «Comprobar» dice cuántas salidas y DNI llevará el fichero antes de descargarlo. Guárdalo en un lugar seguro y bórralo cuando lo hayas entregado.',
        ],
      },
      {
        p: [
          { b: 'Consultas de DNI' },
          ': cada consulta, exportación o intento sin permiso queda registrado. Administración y la veterinaria responsable ven la lista en la misma tarjeta, y el reporte semanal lleva su número en la hoja «9 Consultas de DNI».',
        ],
      },
    ],
  },
  {
    id: 'trazabilidad',
    titulo: 'Trazabilidad',
    bloques: [
      {
        p: [
          'Para saber de dónde vino un medicamento o un lote y a dónde ha ido, por ejemplo ante una alerta sanitaria o una inspección. Busca en todos los registros conservados, sin elegir periodo.',
        ],
      },
      {
        lista: [
          [
            { b: 'Buscar' },
            ': escanea el envase o escribe el lote, el código nacional, el medicamento, el proveedor, el albarán, el número de receta o el de retirada. Si el código escaneado lleva el lote, se abre directamente. No se puede buscar por datos del propietario.',
          ],
          [
            { b: 'Recorrido' },
            ': proveedores y albaranes de entrada, salidas, bajas y todos los movimientos por fecha. El saldo sale de los registros: no es el stock actual.',
          ],
          [
            { b: 'Si no sabes el lote' },
            ': «Ver el medicamento completo» reúne todos sus lotes y también los movimientos que no lo tienen, con un resumen por lote para abrir cada uno. Si el envase escaneado no lleva lote, se abre directamente.',
          ],
          [
            { b: 'Avisos' },
            ': la app avisa si no consta la entrada, si ha salido más de lo que entró, si el lote aparece con varias caducidades o si hay movimientos de ese medicamento sin lote. No supone ningún proveedor.',
          ],
          [
            { b: 'Si se retira un lote' },
            ': abre su recorrido. Cada entrega muestra a la persona destinataria con su teléfono o, si no consta, su dirección. «Personas a avisar» cuenta las entregas que se pueden localizar y las que no, y «Descargar lista de personas a avisar» las reúne en un Excel. El documento de identidad no sale nunca, y en el medicamento completo no se ven personas.',
          ],
          [
            { b: 'Informe' },
            ': «Imprimir» o «Descargar Excel». No lleva personas destinatarias salvo que marques «Incluir destinatarios en el informe», cada vez.',
          ],
          [
            { b: 'Consultas de destinatarios' },
            ': cada vez que alguien ve, descarga o imprime a las personas destinatarias queda registrado. Administración y la veterinaria responsable ven la lista en «Registros».',
          ],
          [
            { b: 'Borrar un contacto' },
            ': si un cliente de la tienda pide retirar el nombre y el teléfono que dejó, administración o la veterinaria responsable lo borran con «Borrar contacto», en su entrega. La venta no cambia y no se puede deshacer.',
          ],
        ],
      },
    ],
  },
  {
    id: 'analisis',
    titulo: 'Análisis',
    bloques: [
      {
        p: [
          'Resumen de las entradas y salidas de medicamentos: qué se receta, qué se entrega y de dónde viene. Lo ven la veterinaria responsable y administración, si está activado. Solo muestra totales, nunca datos del propietario ni qué veterinario o centro receta.',
        ],
      },
      {
        lista: [
          [
            { b: 'Más recetados y Más dispensados' },
            ': «Más recetados» es lo que indicó el veterinario, contado por recetas. «Más dispensados» es lo que se entregó, contado por envases. Si se sustituyó un medicamento, el recetado sale en la primera lista y el entregado en la segunda.',
          ],
          [
            { b: 'Periodo' },
            ': elige uno de los botones o escribe las fechas. La variación compara con el mismo número de días justo antes. Si el periodo termina hoy, sale «Periodo en curso»: todavía puede cambiar.',
          ],
          [
            { b: 'Filtros' },
            ': usa las listas o pulsa el nombre de un medicamento o especie. Cada bloque avisa si un filtro no se le aplica.',
          ],
          [
            { b: 'Localidades' },
            ': la del cliente y la del centro veterinario. Solo cuentan meses completos y solo se nombran las que reúnen al menos cinco clientes, cinco veterinarios y cinco centros en cada mes con datos, para que nadie pueda ser reconocido. Alguna que los tiene puede faltar para proteger a otra más pequeña. Puedes filtrar por ellas; ese filtro se usa solo, sin combinar con otros.',
          ],
          [
            { b: 'Entradas, salidas y retiradas' },
            ': la diferencia entre lo recibido y lo entregado en el periodo no es el stock actual.',
          ],
          [
            { b: 'Descargar' },
            ': cada bloque se guarda en Excel con las mismas cifras. Queda registrado quién lo descarga.',
          ],
          [
            { b: 'Clientes que no quieren estar en las estadísticas' },
            ': si un cliente lo pide, escribe su nombre y teléfono, y su DNI si lo tienes, y pulsa «Registrar oposición». Sus entregas dejan de contar en esta página, también las futuras. Sus recetas y los registros no cambian. Con los mismos datos puedes retirarla.',
          ],
        ],
      },
    ],
  },
  {
    id: 'informe-anual',
    titulo: 'Informe anual',
    bloques: [
      {
        p: [
          'Documento de la inspección anual de medicamentos veterinarios, con el modelo del garante. Lo preparan la veterinaria responsable y administración. Las cifras salen de los registros de la app: un movimiento de Siweb360 solo cuenta cuando se confirma aquí.',
        ],
      },
      {
        lista: [
          [
            { b: 'Datos y balance' },
            ': rellena los datos del establecimiento y revisa las existencias a 1 de enero. Salen del informe definitivo del año anterior; en el primero se parte de 0. Si las cambias, escribe el motivo.',
          ],
          [
            { b: 'Confirmar existencias' },
            ': trae la lista de Siweb360, solo para comparar, y confirma cada lote con «Coincide» o «Hay otra cantidad», con su motivo. Cuenta solo cajas enteras: las empezadas y los envases devueltos por clientes ya constan como salidas. Puedes dejarlo y seguir otro día.',
          ],
          [
            { b: 'Por revisar' },
            ': las unidades de Siweb360 han cambiado desde que confirmaste el lote y ningún registro lo explica. Vuelve a contarlo.',
          ],
          [
            { b: 'No conformes' },
            ': caducados, rotos, retirados del mercado, devoluciones a proveedor y errores de dispensación. Elegir uno de esos motivos en un lote no los suma: regístralos como retirada.',
          ],
          [
            { b: 'Salidas fraccionadas' },
            ': cuántas veces se entregó parte de una caja y cuántas cajas fueron. Cada caja cuenta entera, una sola vez, en las salidas.',
          ],
          [
            { b: 'Dar por definitivo' },
            ': cuando el año ha acabado y está todo confirmado. Después no se puede cambiar: una corrección crea otra versión, con su motivo, y la anterior se conserva. Los informes se borran cuando pasan 5 años desde el final de su año.',
          ],
        ],
      },
    ],
  },
  {
    id: 'importar',
    titulo: 'Importar datos anteriores',
    bloques: [
      {
        p: [
          'Para incorporar las entradas y salidas que llevabais antes de la app (perfil veterinaria responsable o administración). Descarga la plantilla de entradas o de salidas y rellénala, o usa un informe exportado por la app: se aceptan las mismas columnas, en cualquier orden. Excel (.xlsx) o CSV separado por punto y coma; fechas como 14/03/2025 e importes como 12,50.',
        ],
      },
      {
        p: [
          { b: 'TIPO DE SALIDA' },
          ' (salidas): «Con receta» o A, «Sin receta presencial» o B, «Sin receta online» o C. Si el fichero no tiene esa columna, elige la plantilla en la pantalla.',
        ],
      },
      { p: ['Primero se analiza el fichero y cada fila se valida contra CIMAVet:'] },
      {
        lista: [
          [
            'Con código nacional: tiene que existir en CIMAVet; el principio activo y la forma vacíos se completan.',
          ],
          ['Sin código nacional: si el nombre es un medicamento de CIMAVet, se importa con aviso.'],
          ['Lo que no es medicamento se omite (se enseña la lista).'],
          ['Solo se importa si no hay errores. El mismo fichero no se importa dos veces.'],
        ],
      },
      {
        p: [
          'Lo importado aparece en los registros marcado como «importado». Una importación se puede ',
          { b: 'anular' },
          ' con un motivo: sus filas dejan de contar, pero no se borran.',
        ],
      },
      {
        p: [
          'Si Siweb360 tiene la salida de un medicamento que ya has importado, vincúlala en Pendientes, «Movimientos de Siweb360 sin justificar»: elige «Vincular a una venta del mismo día» y la salida marcada como «importado». No la expliques con un motivo: la baja se contaría dos veces. Si anulas la importación, sus movimientos vuelven a Pendientes.',
        ],
      },
    ],
  },
  {
    id: 'alta-manual',
    titulo: 'Alta manual de recetas (sin imagen)',
    bloques: [
      {
        p: [
          'Para recetas que ya se entregaron fuera de la app (con la app caída, antes de usarla…) y no se pudieron fotografiar. Solo la ',
          { b: 'veterinaria responsable' },
          ', y solo si está activado. Botón «Alta manual de receta» en Inicio.',
        ],
      },
      {
        lista: [
          [
            'Indica el motivo y dónde está guardada la receta en papel (o la plataforma y el identificador si es electrónica). Sin nombres ni teléfonos.',
          ],
          [
            'En la revisión, el medicamento y la especie se eligen de la lista de CIMAVet; la forma, el principio activo y la concentración se rellenan solos y no se escriben a mano.',
          ],
          ['Indica la «Fecha en que se entregó»: la validez de la receta se comprueba en esa fecha, no hoy.'],
          [
            'Al registrar la entrega, anota el lote y la caducidad del envase entregado. No se descuenta stock: ya lo hizo el ticket del TPV.',
          ],
        ],
      },
      {
        p: [
          'Como la entrega ya se hizo, no se mira el stock y los defectos no impiden registrarla: quedan como avisos y la receta sale en el reporte semanal para revisarla con el papel. Solo una receta ya registrada impide darla de alta. En Registros aparece en su fecha de entrega con «ALTA MANUAL = S»; un error se corrige ',
          { b: 'anulando' },
          ' la entrega y registrándola de nuevo. Guarda siempre el papel original; si lo tienes, puedes adjuntar su imagen después.',
        ],
      },
    ],
  },
  {
    id: 'admin',
    titulo: 'Administración',
    bloques: [
      {
        lista: [
          [
            { b: 'Mapeo código nacional ↔ Siweb360' },
            ' y ',
            { b: 'Pendiente en Siweb360' },
            ': relaciones entre medicamentos y productos de Siweb360, y tareas de alta o renombrado que hay que hacer a mano en Siweb360.',
          ],
          [{ b: 'Distribuidores' }, ' y ', { b: 'plataformas de receta electrónica' }, '.'],
          [
            { b: 'No sustituibles' },
            ', ',
            { b: 'reglas activas' },
            ' (solo lectura) y ',
            { b: 'sincronización con CIMAVet' },
            '.',
          ],
          [
            { b: 'Outbox y reconciliación' },
            ': envíos de entradas de stock a Siweb360 (las salidas nunca se escriben en Siweb360: salen por el TPV).',
          ],
        ],
      },
    ],
  },
  {
    id: 'asistente',
    titulo: 'Asistente de consultas',
    bloques: [
      {
        p: [
          'El botón ',
          { b: 'Preguntar' },
          ' (abajo a la derecha) abre un chat que explica, en lenguaje claro, las reglas de prescripción, validez de la receta, sustitución, cambio de formato y psicótropos. También puedes preguntar por una línea concreta con ',
          { b: 'Preguntar sobre esta línea' },
          ' en Resultado y en Dispensación: te explica lo que la app ya ha calculado y qué hacer.',
        ],
      },
      {
        lista: [
          [
            { b: 'Solo informa' },
            ': no decide, no autoriza, no fuerza nada ni cambia ninguna receta. La decisión sigue siendo de la app y de ti.',
          ],
          [
            { b: 'Cita sus fuentes' },
            ': debajo de cada respuesta salen las reglas, la guía o la Ayuda en las que se apoya, con su versión. Púlsalas para ver el texto.',
          ],
          [
            { b: 'Simulación' },
            ': si preguntas por un caso inventado («receta del 3 de octubre con antibiótico, ¿hasta cuándo vale?»), el cálculo lo hace la app y se marca como «Simulación»; no se guarda ninguna receta.',
          ],
          [
            { b: 'No escribas datos del cliente' },
            ' (nombre, teléfono, DNI ni dirección). Si se cuelan, la app los elimina de tu pregunta y te avisa.',
          ],
          [
            { b: 'Valora las respuestas' },
            ' con «Útil» o «Incorrecta» (y un comentario): ayuda a corregir la documentación. En «Historial» ves tus consultas; la veterinaria responsable y administración ven las de todo el equipo. Se eliminan al año.',
          ],
          [
            { b: 'Si no tiene información' },
            ' lo dice y te remite al farmacéutico garante o al veterinario; no inventa reglas ni datos.',
          ],
          [
            { b: 'Si sale «El asistente no está disponible»' },
            ' o «ha alcanzado el límite de uso de este mes», consulta esta Ayuda: el resto de la app funciona igual. Administración puede ampliar el límite en Administración → Asistente.',
          ],
        ],
      },
    ],
  },
  {
    id: 'datos',
    titulo: 'Datos personales y conservación',
    bloques: [
      {
        lista: [
          [
            'Los datos del titular (nombre, teléfono, DNI, dirección) se guardan cifrados y no aparecen en los registros técnicos.',
          ],
          [
            'El DNI del titular se ve entero mientras se introducen los datos. Cuando la receta ya se ha dispensado y su registro está completado, se ve oculto salvo los últimos caracteres. Para cambiarlo, escríbelo entero; si no lo tocas, se conserva.',
          ],
          [
            'Las fotos de las recetas y de los albaranes se guardan en contenedores separados; las de las recetas, protegidas contra cambios durante el plazo de conservación.',
          ],
          [
            'Los registros no se modifican ni se borran: las correcciones quedan como anulaciones o ajustes, con quién y cuándo.',
          ],
        ],
      },
    ],
  },
];

const aTexto = (i: Inline) => (typeof i === 'string' ? i : i.b);

/** Texto plano de una sección (para buscar en ella y para el índice del asistente). */
export function textoPlanoAyuda(s: SeccionAyuda): string {
  return s.bloques
    .map((b) =>
      'p' in b ? b.p.map(aTexto).join('') : b.lista.map((it) => '- ' + it.map(aTexto).join('')).join('\n'),
    )
    .join('\n\n');
}
