import { z } from 'zod';
import { Autor as Profesional, FechaPublica, TextoPublico } from './respuestas/comun';

/** Veterinarios y clínicas como proveedores de Siweb360 (specs/027). Contrato en specs/027-siweb-vet-providers/contracts/api.md. */

export const ENTIDADES_CONTACTO = ['veterinario', 'clinica'] as const;
export const EntidadContacto = z.enum(ENTIDADES_CONTACTO);
export type EntidadContacto = z.infer<typeof EntidadContacto>;

/** Campos que se comparan y completan entre la app y Siweb360. */
export const CAMPOS_CONTACTO = [
  'nombre',
  'telefono',
  'email',
  'cif',
  'direccion',
  'ciudad',
  'provincia',
  'codigoPostal',
] as const;
export const CampoContacto = z.enum(CAMPOS_CONTACTO);
export type CampoContacto = z.infer<typeof CampoContacto>;

/** Campos que guarda la app de cada uno: del veterinario no se guarda dirección ni CIF. */
export const CAMPOS_ENTIDAD: Record<EntidadContacto, readonly CampoContacto[]> = {
  veterinario: ['nombre', 'telefono', 'email'],
  clinica: CAMPOS_CONTACTO,
};

export const ESTADOS_CONTACTO = [
  'sin_registrar',
  'incompleto',
  'pendiente',
  'dudoso',
  'por_comprobar',
  'fallido',
  'registrado',
  'no_disponible',
] as const;
export type EstadoContacto = (typeof ESTADOS_CONTACTO)[number];

export const MOTIVOS_CONTACTO = [
  'FALTA_COLEGIADO',
  'FALTA_COLEGIO',
  'CLINICA_SIN_DATOS',
  'SOLO_NOMBRE',
  'VARIAS_COINCIDENCIAS',
  'CONTACTO_DE_OTRO',
  'CLINICA_POR_CONFIRMAR',
  'YA_ES_CLIENTE',
  'NOTAS_DANADAS',
  'RESPUESTA_DUDOSA',
  'RECHAZADO',
  'YA_NO_EXISTE',
  'INACTIVO',
] as const;
export type MotivoContacto = (typeof MOTIVOS_CONTACTO)[number];

export const AvisoContacto = z.enum(['CLINICA_DISTINTA', 'DATO_DISTINTO']);
export type AvisoContacto = z.infer<typeof AvisoContacto>;

export const DecisionDiferencia = z.enum([
  'usar_nuevo',
  'mantener',
  'ha_cambiado',
  'trabaja_en_las_dos',
  'es_un_error',
]);
export type DecisionDiferencia = z.infer<typeof DecisionDiferencia>;
export const ResolverDiferenciaBody = z.object({ decision: DecisionDiferencia });

const dato = z.string().trim().min(1).max(200);

/** Datos que se completan a mano; solo rellena huecos. */
export const CompletarContactoBody = z
  .strictObject({
    numColegiado: dato,
    colegio: dato,
    telefono: dato,
    email: z.email(),
    cif: dato,
    direccion: dato,
    ciudad: dato,
    provincia: dato,
    codigoPostal: dato,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Indica al menos un dato');
export type CompletarContactoBody = z.infer<typeof CompletarContactoBody>;

export const ResolverContactoBody = z.discriminatedUnion('accion', [
  z.object({ accion: z.literal('relacionar'), contactId: z.number().int().positive() }),
  z.object({ accion: z.literal('crear_nuevo') }),
  z.object({ accion: z.literal('reintentar') }),
  /** La persona declara haber revisado las notas en Siweb360. */
  z.object({ accion: z.literal('escribir_notas'), confirmar: z.literal(true) }),
  z.object({ accion: z.literal('visto') }),
  /** Clínica dudosa que es otra ficha de la app: se unen. */
  z.object({ accion: z.literal('es_la_misma'), fichaId: z.uuid() }),
]);
export type ResolverContactoBody = z.infer<typeof ResolverContactoBody>;

export const ConocidoBody = z.object({ numColegiado: dato, colegio: dato.nullish() });
export const BuscarContactosBody = z.object({
  texto: z.string().trim().min(3, 'Escribe al menos 3 letras').max(200),
  tipo: EntidadContacto,
});

/** Datos del veterinario o de su clínica, y el identificador de su ficha: son personales (specs/028, FR-024). */
const texto = Profesional.nullable();
const ficha = z.uuid().meta({ personal: 'profesional' });
/** Identificador que no señala a una persona, con su formato en el contrato. */
export const UuidPublico = z.uuid().meta({ personal: false });

export const ClinicaConocida = z.object({ id: ficha, nombre: Profesional, direccion: texto });
export type ClinicaConocida = z.infer<typeof ClinicaConocida>;

export const VeterinarioConocido = z.object({
  id: ficha,
  nombre: Profesional,
  numColegiado: texto,
  colegio: texto,
  telefono: texto,
  email: texto,
  clinicas: z.array(ClinicaConocida),
});
export type VeterinarioConocido = z.infer<typeof VeterinarioConocido>;
export const ConocidoRespuesta = z.object({ veterinario: VeterinarioConocido.nullable() });

/** Contacto de Siweb360 con lo necesario para distinguirlo. `contactId` nulo: solo está en la app. */
export const ContactoEncontrado = z.object({
  origen: z.enum(['app', 'siweb']),
  contactId: z.number().int().nullable(),
  nombre: Profesional,
  telefono: texto,
  email: texto,
  cif: texto,
  direccion: texto,
  ciudad: texto,
  numColegiado: texto,
  colegio: texto,
  tipoRelacion: TextoPublico.nullable(),
});
export type ContactoEncontrado = z.infer<typeof ContactoEncontrado>;
export const BuscarContactosRespuesta = z.object({
  resultados: z.array(ContactoEncontrado).max(10),
  siwebDisponible: z.boolean(),
});
export type BuscarContactosRespuesta = z.infer<typeof BuscarContactosRespuesta>;

export const DiferenciaContacto = z.object({
  id: UuidPublico,
  entidad: EntidadContacto,
  entidadId: ficha,
  nombre: Profesional,
  campo: z.union([CampoContacto, z.literal('clinica')]),
  valorConocido: texto,
  valorNuevo: Profesional,
  origen: z.enum(['receta', 'siweb']),
  recetaId: UuidPublico.nullable(),
  fecha: FechaPublica,
});
export type DiferenciaContacto = z.infer<typeof DiferenciaContacto>;

export const ContactoPorRevisar = z.object({
  entidad: EntidadContacto,
  id: ficha,
  nombre: Profesional,
  estado: z.enum(ESTADOS_CONTACTO),
  motivo: z.enum(MOTIVOS_CONTACTO).nullable(),
  contactId: z.number().int().nullable(),
  notasPendientes: z.boolean(),
  /** Dato sin el que no se puede registrar. */
  falta: z.enum(MOTIVOS_CONTACTO).nullable(),
  /** Clínicas de la app con el mismo nombre que una dudosa. */
  mismas: z.array(ClinicaConocida),
});
export type ContactoPorRevisar = z.infer<typeof ContactoPorRevisar>;

export const PendientesContactos = z.object({
  porRevisar: z.array(ContactoPorRevisar),
  diferencias: z.array(DiferenciaContacto),
});
export type PendientesContactos = z.infer<typeof PendientesContactos>;

export const ResumenConciliacionContactos = z.object({
  revisados: z.number().int(),
  completados: z.number().int(),
  diferencias: z.number().int(),
  noDisponibles: z.number().int(),
  /** Contactos que no se pudieron leer. */
  noComparados: z.number().int(),
  /** Campos que Siweb360 no devuelve. */
  noComparables: z.array(TextoPublico),
});
export type ResumenConciliacionContactos = z.infer<typeof ResumenConciliacionContactos>;

export const ConciliacionContactos = z.object({
  id: UuidPublico,
  origen: z.enum(['semanal', 'manual']),
  inicio: FechaPublica,
  fin: FechaPublica.nullable(),
  estado: z.enum(['en_curso', 'completa', 'incompleta']),
  resumen: ResumenConciliacionContactos.nullable(),
});
export type ConciliacionContactos = z.infer<typeof ConciliacionContactos>;
