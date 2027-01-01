import { z } from 'zod';
import { formatFechaEs } from '../text';
import { IsoDate } from './receta';
import { Autor, TextoLibre, TextoPublico } from './respuestas/comun';
import { CnRetirada } from './retirada';
import { MOTIVOS_JUSTIFICACION } from './stock-siweb';
import { FechaReal } from './trazabilidad';

/** Informe anual de existencias (specs/030). Ningún campo del titular, del veterinario ni de la receta. */

const envases = z.number().int();

export const AnioInforme = z
  .string()
  .regex(/^[1-9]\d{3}$/, 'El año tiene 4 cifras')
  .transform(Number);

// ── Cálculo ──────────────────────────────────────────────────────────────────
export const CODIGOS_AVISO_INFORME = [
  'REGISTROS_INCOMPLETOS',
  'FRACCIONES_SIN_SERIE',
  'FRACCIONES_CON_RETIRADA',
  'CANTIDADES_EN_TEXTO',
  'MOVIMIENTOS_SIN_CONFIRMAR',
  'MOVIMIENTOS_NO_LEIDOS',
  'DEVOLUCIONES_SIN_DISPENSACION',
  'CIFRA_NEGATIVA',
  'ANIO_ANTERIOR_SIN_CERRAR',
] as const;
export const AvisoInforme = z.object({
  codigo: z.enum(CODIGOS_AVISO_INFORME),
  cantidad: z.number().int().optional(),
  fecha: IsoDate.optional(),
});
export type AvisoInforme = z.infer<typeof AvisoInforme>;

/** Lo que significa cada aviso y qué hacer (FR-025). Informan: ninguno impide continuar. */
export function textoAvisoInforme({ codigo, cantidad = 0, fecha }: AvisoInforme): string {
  const n = (uno: string, varios: string) => `${cantidad} ${cantidad === 1 ? uno : varios}`;
  switch (codigo) {
    case 'REGISTROS_INCOMPLETOS':
      return fecha
        ? `Los registros de la app empiezan el ${formatFechaEs(fecha)}: lo anterior no está en las cifras. Si falta algo, impórtalo.`
        : 'La app no tiene ningún registro: las cifras están vacías.';
    case 'FRACCIONES_SIN_SERIE':
      return `${n('entrega fraccionada no tiene', 'entregas fraccionadas no tienen')} número de serie. Cada una cuenta como una caja y podría haber cajas de más.`;
    case 'FRACCIONES_CON_RETIRADA':
      return `${n('lote', 'lotes')} con entregas fraccionadas y también con retiradas. Si se retiró una caja ya empezada, cuenta dos veces.`;
    case 'CANTIDADES_EN_TEXTO':
      return `${n('salida importada tiene', 'salidas importadas tienen')} la cantidad escrita con texto. Se cuentan las cajas o envases que indica o, si no los indica, 1.`;
    case 'MOVIMIENTOS_SIN_CONFIRMAR':
      return `${n('movimiento de Siweb360 está', 'movimientos de Siweb360 están')} sin confirmar y no ${cantidad === 1 ? 'cuenta' : 'cuentan'} en ninguna cifra.`;
    case 'MOVIMIENTOS_NO_LEIDOS':
      return fecha
        ? `La app solo lee los movimientos de Siweb360 desde el ${formatFechaEs(fecha)}. Los anteriores no se han revisado.`
        : 'La app no está leyendo los movimientos de Siweb360: puede haber cambios de stock sin revisar.';
    case 'DEVOLUCIONES_SIN_DISPENSACION':
      return `${n('devolución de cliente no indica', 'devoluciones de cliente no indican')} de qué dispensación era. Se cuenta como si fuera del mismo año.`;
    case 'CIFRA_NEGATIVA':
      return 'Alguna cifra es negativa. Suele faltar una entrada o haber una retirada anulada en otro año.';
    case 'ANIO_ANTERIOR_SIN_CERRAR':
      return 'El informe del año anterior está empezado y no es definitivo. Termínalo antes, porque de él salen las existencias iniciales.';
  }
}

export const CalculoInformeAnual = z.object({
  /** Versión de los criterios con los que se ha calculado. */
  criterios: z.number().int(),
  /** `iniciales` y `total` son nulos si no se conocen las existencias iniciales. */
  balance: z.object({
    iniciales: envases.nullable(),
    entradas: envases,
    salidas: envases,
    total: envases.nullable(),
  }),
  /** Incluidos en las salidas. */
  noConformes: z.object({
    caducados: envases,
    rotos: envases,
    retiradosMercado: envases,
    devolucionesProveedor: envases,
    errorDispensacion: envases,
    total: envases,
  }),
  otrasSalidas: z.object({ roboPerdida: envases, otros: envases }),
  revisiones: z.object({ entradas: envases, salidas: envases }),
  fraccionadas: z.object({ entregas: z.number().int(), cajas: envases }),
  avisos: z.array(AvisoInforme),
});
export type CalculoInformeAnual = z.infer<typeof CalculoInformeAnual>;

/** Cifras que se comparan con las del informe definitivo (FR-028). */
export const CIFRAS_INFORME = {
  'balance.iniciales': 'Existencias a 1 de enero',
  'balance.entradas': 'Entradas',
  'balance.salidas': 'Salidas',
  'balance.total': 'Total de existencias',
  'noConformes.caducados': 'Caducados',
  'noConformes.rotos': 'Rotos o deteriorados',
  'noConformes.retiradosMercado': 'Retirados del mercado',
  'noConformes.devolucionesProveedor': 'Devoluciones a proveedor',
  'noConformes.errorDispensacion': 'Error de dispensación',
  'fraccionadas.entregas': 'Entregas fraccionadas',
  'fraccionadas.cajas': 'Cajas fraccionadas',
} as const;
export type CifraInforme = keyof typeof CIFRAS_INFORME;
const claves = Object.keys(CIFRAS_INFORME) as [CifraInforme, ...CifraInforme[]];

// ── Cuerpos ──────────────────────────────────────────────────────────────────
const dato = (max: number) => z.string().trim().min(1, 'Este dato es obligatorio').max(max);

export const Establecimiento = z.object({
  nombre: dato(200).meta({ personal: false }),
  /** El de un autónomo es su DNI. */
  nif: dato(20).meta({ personal: 'profesional' }),
  direccion: dato(200).meta({ personal: false }),
  poblacion: dato(200).meta({ personal: false }),
});
export type Establecimiento = z.infer<typeof Establecimiento>;

/** Un código de barras leído en un campo de unidades lo supera siempre. */
export const MAX_UNIDADES_INFORME = 1_000_000;

export const PrepararInformeBody = z
  .strictObject({
    iniciales: z.number().int().min(0).max(MAX_UNIDADES_INFORME).nullable(),
    inicialesMotivo: z
      .string()
      .trim()
      .min(5, 'Escribe un motivo de al menos 5 caracteres')
      .max(500)
      .nullable(),
    explicacion: z
      .string()
      .trim()
      .max(2000)
      .nullable()
      .transform((v) => v || null),
    /** La que veía la persona al escribir la explicación. */
    explicacionDiferencia: z.number().int().min(-2_147_483_648).max(2_147_483_647),
  })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'No hay ningún cambio')
  .refine((b) => Boolean(b.explicacion) === (b.explicacionDiferencia !== undefined), {
    path: ['explicacionDiferencia'],
    message: 'La explicación va con la diferencia que explica',
  })
  .refine(
    (b) =>
      b.iniciales === undefined
        ? b.inicialesMotivo === undefined
        : b.inicialesMotivo !== undefined && (b.iniciales === null) === (b.inicialesMotivo === null),
    { path: ['inicialesMotivo'], message: 'Escribe el motivo del cambio' },
  );
export type PrepararInformeBody = z.infer<typeof PrepararInformeBody>;

const loteConfirmado = {
  lote: z.string().trim().min(1).max(60),
  caducidad: FechaReal,
  unidades: z.number().int().min(0).max(MAX_UNIDADES_INFORME),
};
const notaLinea = z.string().trim().max(500).optional();
export const AnadirLineaInformeBody = z.strictObject({
  cn: CnRetirada,
  ...loteConfirmado,
  motivo: z.enum(MOTIVOS_JUSTIFICACION),
  nota: notaLinea,
});
export type AnadirLineaInformeBody = z.infer<typeof AnadirLineaInformeBody>;

export const ConfirmarLineaInformeBody = z.union([
  z.strictObject({ noEsMedicamento: z.literal(true) }),
  z.strictObject({
    cn: CnRetirada.optional(),
    ...loteConfirmado,
    motivo: z.enum(MOTIVOS_JUSTIFICACION).optional(),
    nota: notaLinea,
  }),
]);
export type ConfirmarLineaInformeBody = z.infer<typeof ConfirmarLineaInformeBody>;

const motivoObligatorio = z.string().trim().min(5, 'Escribe un motivo de al menos 5 caracteres').max(500);
export const ReabrirInformeBody = z.strictObject({ motivo: motivoObligatorio });
export const DefinitivoInformeBody = z.strictObject({
  huella: z.string().regex(/^[0-9a-f]{64}$/),
  motivoCorreccion: motivoObligatorio.optional(),
});
export type DefinitivoInformeBody = z.infer<typeof DefinitivoInformeBody>;

// ── Respuestas ───────────────────────────────────────────────────────────────
export const LineaInforme = z.object({
  id: z.string().uuid().meta({ personal: false }),
  origen: z.enum(['siweb', 'registro', 'manual']),
  cn: TextoPublico.nullable(),
  nombre: TextoPublico,
  loteSiweb: TextoPublico.nullable(),
  caducidadSiweb: IsoDate.nullable(),
  unidadesSiweb: envases.nullable(),
  aviso: z.enum(['SIN_RELACIONAR', 'SIN_LOTE', 'SIN_CADUCIDAD', 'ILIMITADO', 'NEGATIVO']).nullable(),
  saldoRegistro: envases.nullable(),
  saldoIncompleto: z.boolean(),
  ajusteLista: envases,
  lote: TextoPublico.nullable(),
  caducidad: IsoDate.nullable(),
  unidades: envases.nullable(),
  noEsMedicamento: z.boolean(),
  ajuste: envases.nullable(),
  unidadesCierre: envases.nullable(),
  motivo: z.enum(MOTIVOS_JUSTIFICACION).nullable(),
  nota: TextoLibre.nullable(),
  confirmadaPor: Autor.nullable(),
  confirmadaAt: TextoPublico.nullable(),
  estado: z.enum(['sin_confirmar', 'por_revisar', 'confirmada']),
});
export type LineaInforme = z.infer<typeof LineaInforme>;

export const FALTA_PARA_DEFINITIVO = [
  'ANIO_SIN_TERMINAR',
  'ESTABLECIMIENTO',
  'INICIALES',
  'CONFIRMACION',
  'EXPLICACION',
] as const;

export const InformeAnual = z.object({
  anio: z.number().int(),
  anioTerminado: z.boolean(),
  establecimiento: Establecimiento.nullable(),
  calculo: CalculoInformeAnual,
  iniciales: z.object({
    valor: envases.nullable(),
    origen: z.enum(['primer_informe', 'anio_anterior', 'manual', 'falta']),
    motivo: TextoLibre.nullable(),
  }),
  confirmacion: z.object({
    listaEstado: z.enum(['sin_lista', 'leyendo', 'completa', 'error']),
    listaAt: TextoPublico.nullable(),
    listaOmitidos: z.number().int(),
    total: z.number().int(),
    confirmadas: z.number().int(),
    porRevisar: z.number().int(),
    terminadaAt: TextoPublico.nullable(),
    existencias: envases.nullable(),
  }),
  /** Nula si la confirmación no está terminada. */
  diferencia: envases.nullable(),
  explicacion: TextoLibre.nullable(),
  explicacionPropuesta: TextoPublico.nullable(),
  movimientosSinConfirmar: z.array(
    z.object({
      id: z.number().int(),
      fecha: IsoDate,
      nombre: TextoPublico.nullable(),
      cn: TextoPublico.nullable(),
      lote: TextoPublico.nullable(),
      unidades: envases,
    }),
  ),
  faltaParaDefinitivo: z.array(z.enum(FALTA_PARA_DEFINITIVO)),
  /** De todo lo que se copiaría en la versión definitiva. */
  huella: TextoPublico,
  versiones: z.array(
    z.object({
      version: z.number().int(),
      creadoAt: TextoPublico,
      creadoPor: Autor,
      motivoCorreccion: TextoLibre.nullable(),
    }),
  ),
  cambiosDesdeDefinitivo: z
    .array(z.object({ cifra: z.enum(claves), guardada: envases.nullable(), actual: envases.nullable() }))
    .nullable(),
  siguienteDefinitivo: z.boolean(),
});
export type InformeAnual = z.infer<typeof InformeAnual>;

/** Copia guardada de una versión definitiva: nada se recalcula. */
export const VersionInformeAnual = InformeAnual.pick({
  anio: true,
  calculo: true,
  diferencia: true,
  explicacion: true,
}).extend({
  version: z.number().int(),
  creadoAt: TextoPublico,
  creadoPor: Autor,
  motivoCorreccion: TextoLibre.nullable(),
  establecimiento: Establecimiento,
  existencias: envases,
  lineas: z.array(LineaInforme),
});
export type VersionInformeAnual = z.infer<typeof VersionInformeAnual>;
