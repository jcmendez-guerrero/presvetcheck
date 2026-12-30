/**
 * Ayudas (tooltips) de los campos de la revisión de la receta. Solo explican qué se pide y dónde suele estar
 * en la receta; las reglas que se aplican viven en el dominio (packages/domain y config/rules).
 */
export const AYUDA = {
  tipo: 'Papel: receta impresa o manuscrita con firma. Electrónica: emitida en una plataforma de receta veterinaria (suele llevar código QR).',
  antimicrobianos:
    'Márcalo si la receta es de antibióticos u otros antimicrobianos (o pone «Contiene antibiótico»). Su validez es de 5 días y cada medicamento debe llevar la declaración del art. 107.3 y 4.',
  plataforma:
    'Plataforma donde se emitió la receta electrónica. Si no está en la lista, elige «No figura» y se revisará.',
  numero:
    'Número de la receta tal como figura impreso (en talonarios colegiales incluye el nº de colegiado).',
  fechaEmision: 'Fecha en que el veterinario firmó la receta. Con ella se calcula hasta cuándo es válida.',
  tipoDispensacion:
    'Casilla de la receta: de dispensación (la farmacia entrega el medicamento), de botiquín (para el veterinario) o de no dispensación.',
  clasePrescripcion:
    'Excepcional: uso en cascada (medicamento no autorizado para esa especie o indicación). Se marca solo si la receta lo indica o el medicamento no está autorizado para la especie; compruébalo.',
  tipoTratamiento:
    'Agudo, crónico o preventivo. Cambia la validez máxima de la receta. Si no consta, se toma agudo.',
  indicacion: 'Diagnóstico o afección para la que se prescribe (p. ej. «Hipertensión sistémica»).',
  vetNombre: 'Nombre y apellidos del veterinario que prescribe.',
  vetColegiado: 'Número de colegiado del veterinario (obligatorio en la receta).',
  vetColegio: 'Colegio de veterinarios (provincia) al que pertenece.',
  vetTelefono: 'Teléfono de contacto del veterinario o de la clínica.',
  vetCorreo: 'Correo electrónico del veterinario o de la clínica, si figura.',
  vetClinica: 'Nombre de la clínica u hospital veterinario.',
  vetDireccion:
    'Dirección profesional del veterinario prescriptor (la de la clínica que figura en la receta). Va en el registro de salidas.',
  deFicha:
    'Este dato viene de la ficha del veterinario, no de la receta: sigue contando como que falta y no sale en el registro de salidas. Si lo ves en la receta, marca «Consta en la receta».',
  talonario:
    'Márcalo si la receta es de un talonario oficial del colegio con numeración que incluye el nº de colegiado.',
  firma:
    'Comprueba que la firma es manuscrita en el original. Una fotocopia o una impresión de la firma no vale.',
  titularNombre: 'Nombre y apellidos del propietario o responsable del animal.',
  titularTelefono: 'Teléfono del propietario, para avisarle si hay que pedir el medicamento o sustituirlo.',
  titularDireccion: 'Dirección del propietario. Opcional.',
  titularDni:
    'DNI, NIE, pasaporte u otro documento del propietario. Opcional; en el DNI y el NIE se comprueba la letra.',
  especie:
    'Especie del animal, según la lista de CIMAVet. Se compara con las especies para las que está autorizado el medicamento.',
  produccion:
    'Márcalo si el animal es productor de alimentos (vacuno, porcino, aves, caballos…). Exige REGA y tiempos de espera.',
  animalIdentificacion: 'Microchip, crotal o identificación del lote de animales.',
  numAnimales: 'Número de animales a tratar, si la receta lo indica.',
  cronicoPlan:
    'Solo en animales de producción: el crónico debe estar en el plan sanitario o pautarlo el veterinario de la ADS.',
  rega: 'Código REGA de la explotación (animales productores de alimentos).',
  medicamento: 'Nombre del medicamento tal como lo escribe la receta.',
  principioActivo: 'Principio(s) activo(s). Al identificar el medicamento se toman de CIMAVet.',
  forma:
    'Forma farmacéutica (comprimido, suspensión oral, pipeta…). Al identificar el medicamento se toma de CIMAVet.',
  concentracion:
    'Dosis por unidad (p. ej. 1,25 mg por comprimido o 50 mg/ml). Al identificar el medicamento se toma del nombre autorizado en CIMAVet.',
  envasesReceta:
    'Número de envases que pone la receta. Es el máximo que se puede dispensar; en la dispensación se compara con los que entregas.',
  unidades:
    'Solo si la receta indica unidades sueltas (p. ej. 14 comprimidos) en lugar de envases. Si se entrega una fracción, la app comprueba que no supere esta cantidad.',
  formato: 'Tamaño del envase que indica la receta (p. ej. «30 comprimidos»).',
  via: 'Vía de administración (oral, tópica, inyectable…).',
  dosis: 'Dosis y frecuencia (p. ej. «1 comprimido cada 24 h»).',
  duracion: 'Duración del tratamiento en días.',
  tiempoEspera:
    'Días que deben pasar desde el último tratamiento hasta sacrificar o aprovechar leche/huevos. En animales de compañía es 0.',
  declaracion:
    'En antimicrobianos, la receta debe incluir la declaración del art. 107.3 y 4 del Reglamento (UE) 2019/6 (uso preventivo o metafiláctico justificado).',
  cimavet:
    'Medicamento y presentación exactos en CIMAVet. Comprueba que el nombre coincide con la receta: así se evita elegir otro por error.',
  comprobado:
    'Confirma que has revisado con la receta original los datos para dispensar y que la receta trae el resto de datos obligatorios (titular, veterinario, indicación, posología). Esos datos se anotan después de dispensar; en animales de producción, antes.',
} as const;

/** Ayudas de la recepción de mercancía (registro de entradas). */
export const AYUDA_RECEPCION = {
  distribuidor:
    'Proveedor que envía la mercancía, tal como figura en el albarán o la factura. Se proponen los ya usados y los proveedores de Siweb360; si es nuevo, se da de alta solo.',
  albaran: 'Número del albarán o de la factura del proveedor: permite localizar la compra en una inspección.',
  fechaCompra: 'Fecha del albarán o de la factura (fecha de compra). Figura en el registro de entradas.',
  fechaRecepcion: 'Día en que llega la mercancía a la farmacia. Puede ser posterior a la fecha de compra.',
  documento:
    'Fotografía o PDF del albarán o la factura: se leen el proveedor, el número, la fecha y las líneas para proponerlas. Revisa cada línea antes de añadirla.',
  medicamento:
    'Busca por nombre o escanea el código del envase. Los datos (principio activo, forma) se toman de CIMAVet.',
  producto:
    'Productos que no son medicamentos (collares, piensos…): no se buscan en CIMAVet. Escanea su código de barras para encontrar su SKU en Siweb360, o elígelo a mano en la línea.',
  codigoBarras:
    'Código de barras (EAN) del envase. Si lo cambias, se vuelve a buscar el producto en Siweb360. Si al producto le falta en Siweb360, se le añade al finalizar.',
  lote: 'Lote impreso en el envase (o leído del código DataMatrix).',
  caducidad:
    'Fecha de caducidad del envase. No se puede dar entrada a un producto caducado; si caduca pronto se avisa.',
  unidades: 'Número de envases recibidos de ese lote.',
  precioNeto:
    'Precio unitario del documento, SIN IVA y SIN recargo de equivalencia y antes del descuento (el descuento va en su casilla). Usa coma para los decimales: 12,50.',
  descuento:
    'Descuento de la línea en % (columna «DTO.» del albarán o factura). El precio neto es el precio menos el descuento.',
  regimen:
    'Régimen de IVA del documento. La farmacia está en recargo de equivalencia: el distribuidor añade el RE al IVA (1,4 % con IVA 10 %, 5,2 % con IVA 21 %, 0,5 % con IVA 4 %). «Solo IVA» si el documento no lo lleva.',
  actualizarStock:
    'Al finalizar, da entrada de estas unidades con su lote y caducidad en el stock de Siweb360 (si la escritura de stock está activada). Desmárcala si esta línea no debe sumar stock.',
  actualizarPrecio:
    'Marcada: este precio pasa a ser el coste de la variante en Siweb360 y el coste de referencia en la app. El coste del proveedor en Siweb360 se actualiza siempre, esté marcada o no.',
  iva: 'Tipo de IVA del producto. En «Otro producto», «Automático» usa el de Siweb360 o, si no lo tiene, el 21 %; el del documento manda siempre. El recargo de equivalencia correspondiente se añade al calcular el coste.',
  escaneo: 'Escanea el DataMatrix del envase para rellenar el código nacional, el lote y la caducidad.',
} as const;

/** Ayudas de la retirada de medicamentos con albarán (specs/018). */
export const AYUDA_RETIRADA = {
  cn: 'Código nacional del envase (6 o 7 cifras). El nombre se toma de CIMAVet; también vale si el medicamento ya está dado de baja.',
  lote: 'Lote impreso en el envase. Si ese lote entró en la farmacia, se proponen su caducidad y su proveedor.',
  caducidad: 'Caducidad del envase. Si solo figura mes y año, se toma el último día del mes.',
  unidades: 'Número de envases que se retiran de ese lote.',
  motivo:
    'Por qué se retira: caducado, roto o en mal estado, robo o pérdida, devolución al proveedor, alerta sanitaria u otro motivo.',
  referenciaAlerta: 'Número o referencia de la alerta sanitaria (p. ej. el de la nota de la AEMPS).',
  nota: 'Explica el motivo de la retirada. Es obligatoria cuando el motivo es «Otro».',
  proveedor:
    'Proveedor del que vino el lote. Se proponen los del registro de entradas; si no figura, escríbelo. Obligatorio en una devolución al proveedor.',
  devueltoPorCliente:
    'Márcalo si ya registraste su devolución, para que no cuente dos veces en el informe anual.',
  actualizarStock:
    'Al confirmar, da de baja estas unidades en el stock de Siweb360 (si la escritura de retiradas está activada). Desmárcala si ya las has dado de baja a mano.',
} as const;
