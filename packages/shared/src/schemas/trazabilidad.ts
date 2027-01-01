import { z } from 'zod';
import { formatFechaEs } from '../text';
import { IsoDate } from './receta';
import { MovimientoFicha, TotalesFicha } from './registros';

/**
 * Trazabilidad de un medicamento por lote (specs/022). Sin notas libres. Los datos de la persona destinataria solo van
 * en `DestinatariosResponse` (specs/036).
 */
export const GRUPOS_TRAZA = [
  'entrada',
  'alta',
  'con_receta',
  'sin_receta_presencial',
  'sin_receta_online',
  'retirada',
  'otra_baja',
] as const;
export type GrupoTraza = (typeof GRUPOS_TRAZA)[number];

export const TEXTO_GRUPO_TRAZA: Record<GrupoTraza, string> = {
  entrada: 'Entradas',
  alta: 'Altas justificadas',
  con_receta: 'Con receta',
  sin_receta_presencial: 'Sin receta (presencial)',
  sin_receta_online: 'Sin receta (online)',
  retirada: 'Retiradas',
  otra_baja: 'Otras bajas',
};

export const MovimientoTraza = MovimientoFicha.extend({
  /** Único dentro de la respuesta. */
  id: z.string().meta({ personal: false }),
  grupo: z.enum(GRUPOS_TRAZA),
  /** Tal como se escribió; nulo si no consta. */
  lote: z.string().meta({ personal: false }).nullable(),
  proveedor: z.string().meta({ personal: false }).nullable(),
  motivo: z.string().meta({ personal: 'libre' }).nullable(),
  empleado: z.string().meta({ personal: 'profesional' }).nullable(),
  fechaAnulacion: IsoDate.nullable(),
  altaManual: z.boolean(),
  /** Medicamento prescrito, si se dispensó otro. */
  prescrito: z.string().meta({ personal: false }).nullable(),
  documento: z
    .object({ tipo: z.enum(['receta', 'recepcion', 'retirada']), id: z.string().meta({ personal: false }) })
    .nullable(),
  /** Entrada de la que salió el envase: solo si lo dice el número de serie. */
  entradaId: z.string().meta({ personal: false }).nullable(),
});
export type MovimientoTraza = z.infer<typeof MovimientoTraza>;

const TEXTO_TIPO: Record<MovimientoTraza['tipo'], string> = {
  entrada: 'Entrada',
  salida_con_receta: 'Salida con receta',
  salida_presencial: 'Salida sin receta (presencial)',
  salida_online: 'Salida sin receta (online)',
  baja: 'Baja',
  anulacion_baja: 'Anulación de baja',
  alta: 'Alta justificada',
  anulacion_alta: 'Anulación de alta',
};
/** Nombre de un movimiento: el mismo en la pantalla y en el informe. */
export function textoMovimientoTraza(m: Pick<MovimientoTraza, 'grupo' | 'tipo' | 'altaManual'>): string {
  if (m.grupo === 'retirada') return m.tipo === 'baja' ? 'Retirada' : 'Anulación de retirada';
  return `${TEXTO_TIPO[m.tipo]}${m.altaManual ? ' · registrada después de la entrega' : ''}`;
}

export const AvisoTraza = z.discriminatedUnion('codigo', [
  z.object({ codigo: z.literal('SIN_ENTRADA') }),
  z.object({ codigo: z.literal('SALDO_NEGATIVO'), unidades: z.number().int() }),
  z.object({ codigo: z.literal('CADUCIDADES_DISTINTAS'), caducidades: z.array(IsoDate) }),
  z.object({ codigo: z.literal('MOVIMIENTOS_SIN_LOTE'), movimientos: z.number().int() }),
]);
export type AvisoTraza = z.infer<typeof AvisoTraza>;

/** Texto de un aviso: el mismo en la pantalla y en el informe. */
export function textoAvisoTraza(a: AvisoTraza): string {
  switch (a.codigo) {
    case 'SIN_ENTRADA':
      return 'No consta la entrada en los registros conservados. No se puede saber de qué proveedor vino.';
    case 'SALDO_NEGATIVO':
      return a.unidades === 1
        ? 'Ha salido 1 envase más de los que constan como entrados.'
        : `Han salido ${a.unidades} envases más de los que constan como entrados.`;
    case 'CADUCIDADES_DISTINTAS':
      return `Este lote aparece con caducidades distintas: ${a.caducidades.map(formatFechaEs).join(', ')}.`;
    case 'MOVIMIENTOS_SIN_LOTE':
      return a.movimientos === 1
        ? 'Hay 1 movimiento de este medicamento sin lote; no está en este recorrido.'
        : `Hay ${a.movimientos} movimientos de este medicamento sin lote; no están en este recorrido.`;
  }
}

export const Recorrido = z.object({
  cn: z.string().meta({ personal: false }),
  /** Nulo: todo el medicamento, también lo que no tiene lote. */
  lote: z.string().meta({ personal: false }).nullable(),
  nombre: z.string().meta({ personal: false }),
  /** Formas distintas en que aparece escrito el lote. */
  escrituras: z.array(z.string().meta({ personal: false })),
  caducidades: z.array(IsoDate),
  origenes: z.array(
    z.object({
      id: z.string().meta({ personal: false }),
      proveedor: z.string().meta({ personal: false }),
      albaran: z.string().meta({ personal: false }).nullable(),
      fecha: IsoDate,
      unidades: z.number().int(),
    }),
  ),
  destinos: z.array(
    z.object({
      grupo: z.enum(GRUPOS_TRAZA),
      unidades: z.number().int(),
      movimientos: z.number().int(),
      conFracciones: z.boolean(),
    }),
  ),
  totales: TotalesFicha,
  /** Entradas + altas − salidas − bajas, en envases completos. No es el stock actual. */
  saldo: z.number().int(),
  /** Solo en el recorrido de un medicamento: cada lote, el más reciente primero, y al final lo que no lo tiene. */
  lotes: z.array(
    z.object({
      lote: z.string().meta({ personal: false }).nullable(),
      caducidades: z.array(IsoDate),
      totales: TotalesFicha,
      saldo: z.number().int(),
    }),
  ),
  avisos: z.array(AvisoTraza),
  movimientos: z.array(MovimientoTraza),
  /** Fecha del movimiento más antiguo que se conserva en la app. */
  registrosDesde: IsoDate.nullable(),
  generado: z.object({
    at: z.string().meta({ personal: false }),
    por: z.string().meta({ personal: 'profesional' }),
  }),
});
export type Recorrido = z.infer<typeof Recorrido>;

/** Entrada de la que salió un envase, tras «Entró con»: el mismo texto en la pantalla y en el informe. */
export const textoOrigenTraza = (o: Recorrido['origenes'][number]) =>
  `${o.albaran ? `el albarán ${o.albaran}` : `la entrada del ${formatFechaEs(o.fecha)}`} de ${o.proveedor}`;

export const ResultadoBusqueda = z.object({
  cn: z.string().meta({ personal: false }).nullable(),
  lote: z.string().meta({ personal: false }).nullable(),
  nombre: z.string().meta({ personal: false }),
  caducidades: z.array(IsoDate),
  primerMovimiento: IsoDate,
  ultimoMovimiento: IsoDate,
  /** Nulo si falta el código nacional o el lote: no hay recorrido que calcular. */
  saldo: z.number().int().nullable(),
});
export type ResultadoBusqueda = z.infer<typeof ResultadoBusqueda>;

/** Fecha que existe en el calendario: «2026-02-30» llegaría a la base de datos y daría un error interno. */
export const FechaReal = IsoDate.refine((f) => {
  const d = new Date(`${f}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(f);
}, 'La fecha no existe');

export const BuscarTrazabilidadBody = z
  .object({
    q: z.string().trim().min(2).max(100),
    desde: FechaReal.optional(),
    hasta: FechaReal.optional(),
  })
  .refine((b) => !b.desde || !b.hasta || b.hasta >= b.desde, {
    path: ['hasta'],
    message: 'La fecha final no puede ser anterior a la inicial',
  });
export type BuscarTrazabilidadBody = z.infer<typeof BuscarTrazabilidadBody>;

export const BuscarTrazabilidadResponse = z.object({
  resultados: z.array(ResultadoBusqueda),
  hayMas: z.boolean(),
  registrosDesde: IsoDate.nullable(),
});
export type BuscarTrazabilidadResponse = z.infer<typeof BuscarTrazabilidadResponse>;

export const RecorridoQuery = z.object({
  cn: z.string().regex(/^\d{6,7}$/),
  /** Sin él, todo el medicamento. */
  lote: z.string().trim().min(1).max(100).optional(),
  formato: z.enum(['json', 'xlsx']).default('json'),
});

/** Persona a la que avisar si se retira el lote (specs/036). Nunca lleva el documento de identidad. */
export const Destinatario = z.object({
  nombre: z.string().meta({ personal: 'titular' }).nullable(),
  telefono: z.string().meta({ personal: 'titular' }).nullable(),
  /** Solo si no consta un teléfono que se pueda leer. */
  direccion: z.string().meta({ personal: 'titular' }).nullable(),
  rega: z.string().meta({ personal: 'titular' }).nullable(),
  /** Contacto voluntario de una venta sin receta en la tienda: se borra si el cliente lo pide. */
  borrable: z.boolean(),
});
export type Destinatario = z.infer<typeof Destinatario>;

export const PERSONA_NO_IDENTIFICADA = 'Persona no identificada';
export const SIN_CONTACTO = 'Sin datos de contacto';

const Entregas = z.object({
  entregas: z.number().int(),
  unidades: z.number().int(),
  conFracciones: z.boolean(),
});
export const DestinatariosResponse = z.object({
  /** Por identificador de movimiento. Las entregas sin ningún dato no están. */
  destinatarios: z.record(z.string().meta({ personal: false }), Destinatario),
  localizables: Entregas,
  sinLocalizar: Entregas,
});
export type DestinatariosResponse = z.infer<typeof DestinatariosResponse>;

export const USOS_DESTINATARIOS = ['pantalla', 'lista', 'informe', 'impreso'] as const;
export const DestinatariosBody = z.object({
  cn: RecorridoQuery.shape.cn,
  lote: RecorridoQuery.shape.lote.unwrap(),
  uso: z.enum(USOS_DESTINATARIOS).default('pantalla'),
});
export type DestinatariosBody = z.infer<typeof DestinatariosBody>;

export const ACCION_DESTINATARIOS = 'trazabilidad_destinatarios';
export const ACCION_BORRAR_CONTACTO = 'contacto_voluntario_borrar';

export const ConsultasDestinatariosResponse = z.object({
  consultas: z.array(
    z.object({
      at: z.string().meta({ personal: false }),
      nombre: z.string().meta({ personal: 'profesional' }),
      accion: z.enum([...USOS_DESTINATARIOS, 'borrado']),
      cn: z.string().meta({ personal: false }),
      lote: z.string().meta({ personal: false }).nullable(),
      entregas: z.number().int(),
    }),
  ),
});
export type ConsultasDestinatariosResponse = z.infer<typeof ConsultasDestinatariosResponse>;
