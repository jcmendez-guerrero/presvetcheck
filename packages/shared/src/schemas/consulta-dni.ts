import { z } from 'zod';
import { IsoDate } from './receta';
import { Autor, FechaPublica, IdPublico, TextoLibre, TextoPublico } from './respuestas/comun';

/** Acciones de `audit_event` que forman el rastro (specs/023). */
export const ACCIONES_DNI = {
  consulta: 'dni_consulta',
  exportacion: 'dni_exportacion',
  denegado: 'dni_denegado',
  /** Exportaciones anteriores a specs/023, sin motivo registrado. */
  exportacionAntigua: 'exportar_dni_completo',
} as const;

/** Consulta justificada del DNI completo (specs/023). */
const JustificacionDni = z.object({
  /** Código de `config/rules/motivos-dni.v1.yaml`. */
  motivo: z.string().trim().min(1).max(50),
  referencia: z.string().trim().min(3).max(100),
  destinatario: z.string().trim().min(3).max(150),
  explicacion: z.string().trim().max(500).nullable().default(null),
});
export type JustificacionDni = z.infer<typeof JustificacionDni>;

const FiltrosDni = z.object({
  desde: IsoDate,
  hasta: IsoDate,
  cn: z
    .string()
    .trim()
    .regex(/^\d{6,7}$/, 'Código nacional de 6 o 7 cifras')
    .nullable()
    .default(null),
  lote: z.string().trim().min(1).max(60).nullable().default(null),
});
export type FiltrosDni = z.infer<typeof FiltrosDni>;

const periodoValido = (f: { desde: string; hasta: string }) => f.desde <= f.hasta;
const PERIODO = { message: 'La fecha «desde» no puede ser posterior a «hasta»', path: ['hasta'] };

export const PeticionConsultaDni = JustificacionDni.extend({ salidaId: z.uuid() });
export type PeticionConsultaDni = z.infer<typeof PeticionConsultaDni>;

export const PeticionVistaPreviaDni = FiltrosDni.refine(periodoValido, PERIODO);
export const PeticionExportacionDni = FiltrosDni.extend({
  ...JustificacionDni.shape,
  formato: z.enum(['xlsx', 'csv']),
}).refine(periodoValido, PERIODO);
export type PeticionExportacionDni = z.infer<typeof PeticionExportacionDni>;

export const PeriodoConsultasDni = z
  .object({ desde: IsoDate, hasta: IsoDate })
  .refine(periodoValido, PERIODO);

export const RespuestaMotivosDni = z.object({
  version: TextoPublico,
  motivos: z.array(z.object({ codigo: TextoPublico, texto: TextoPublico, exigeExplicacion: z.boolean() })),
});
export type RespuestaMotivosDni = z.infer<typeof RespuestaMotivosDni>;
const DniTitular = z.string().meta({ personal: 'titular' });
export const RespuestaConsultaDni = z.object({
  propietario: DniTitular.nullable(),
  retira: DniTitular.nullable(),
});
export type RespuestaConsultaDni = z.infer<typeof RespuestaConsultaDni>;
export const RespuestaVistaPreviaDni = z.object({ salidas: z.number().int(), dnis: z.number().int() });
export type RespuestaVistaPreviaDni = z.infer<typeof RespuestaVistaPreviaDni>;

/** Un apunte del rastro. Nunca lleva un DNI, ni enmascarado. */
export const ApunteConsultaDni = z.object({
  at: FechaPublica,
  actor: Autor,
  /** Nombre actual de la persona; si no consta, su id. */
  nombre: Autor,
  resultado: z.enum(['concedida', 'denegada']),
  tipo: z.enum(['consulta', 'exportacion']),
  motivo: TextoPublico.nullable(),
  motivoTexto: TextoPublico.nullable(),
  motivoVersion: TextoPublico.nullable(),
  referencia: TextoLibre.nullable(),
  destinatario: TextoLibre.nullable(),
  explicacion: TextoLibre.nullable(),
  alcance: z.object({
    salidaId: IdPublico.nullable(),
    desde: FechaPublica.nullable(),
    hasta: FechaPublica.nullable(),
    cn: TextoPublico.nullable(),
    lote: TextoPublico.nullable(),
    numSalidas: z.number().nullable(),
  }),
  numDni: z.number().nullable(),
});
export type ApunteConsultaDni = z.infer<typeof ApunteConsultaDni>;
export const RespuestaConsultasDni = z.object({ consultas: z.array(ApunteConsultaDni) });
export type RespuestaConsultasDni = z.infer<typeof RespuestaConsultasDni>;
