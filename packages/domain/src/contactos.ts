import { normalizeText, type CampoContacto, type EntidadContacto, type MotivoContacto } from '@mmx/shared';
import { normalizarCif } from './precio';

/** Comparación e identificación de veterinarios y clínicas (specs/027, data-model). Funciones puras. */

export const DOMINIO_CORREO_TECNICO = 'sin-mail.mundo-mascotix.es';

type Texto = string | null | undefined;
const claveTexto = (s: Texto): string | null =>
  normalizeText(s ?? '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim() || null;

/** Sin tratamiento («Dr.», «Dña.»…) ni orden: «Pérez, Dra. Ana» es «Ana Pérez». */
function clavePersona(s: Texto): string | null {
  const palabras = (claveTexto(s) ?? '')
    .replace(/^d (a )?/, '')
    .split(' ')
    .filter((p) => p && !['dr', 'dra', 'don', 'dona', 'dna'].includes(p));
  return palabras.sort().join(' ') || null;
}

function claveTelefono(s: Texto): string | null {
  const c = (s ?? '').replace(/[^\d+]/g, '').replace(/^(\+|00)34/, '');
  return c.replace(/\D/g, '') || null;
}

export const esCorreoTecnico = (s: Texto) =>
  (s ?? '').trim().toLowerCase().endsWith(`@${DOMINIO_CORREO_TECNICO}`);

/** Correo para dar de alta a quien no tiene uno conocido (Siweb360 lo exige). */
export function correoTecnico(entidad: EntidadContacto, valor: string): string {
  const local = normalizeText(valor)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${entidad === 'veterinario' ? 'col' : 'clinica'}.${local}@${DOMINIO_CORREO_TECNICO}`;
}

/** Valor comparable de un campo; `null` si está vacío. */
export function claveCampo(entidad: EntidadContacto, campo: CampoContacto, valor: Texto): string | null {
  switch (campo) {
    case 'telefono':
      return claveTelefono(valor);
    case 'email':
      return esCorreoTecnico(valor) ? null : (valor ?? '').trim().toLowerCase() || null;
    case 'cif':
      return normalizarCif(valor);
    case 'nombre':
      return entidad === 'veterinario' ? clavePersona(valor) : claveTexto(valor);
    default:
      return claveTexto(valor);
  }
}

export const claveClinica = (nombre: Texto) => claveCampo('clinica', 'nombre', nombre);

export const claveColegio = (s: Texto): string | null =>
  claveTexto(s)?.replace(/^(ilustre )?colegio (oficial )?(de )?veterinarios (de )?/, '') || null;
export const claveNumColegiado = (s: Texto): string | null =>
  (s ?? '').replace(/\s/g, '').toUpperCase() || null;

/** Identidad del veterinario: el mismo número puede existir en dos colegios, así que sin ambos no hay clave. */
export function claveVeterinario(numColegiado: Texto, colegio: Texto): string | null {
  const n = claveNumColegiado(numColegiado);
  const c = claveColegio(colegio);
  return n && c ? `${c}|${n}` : null;
}

export type ResultadoCampo = 'igual' | 'completar_app' | 'completar_siweb' | 'distinto' | 'no_comparable';

/** `undefined` en Siweb360: el campo no vino en la respuesta, que no es lo mismo que estar vacío. */
export function compararCampo(
  entidad: EntidadContacto,
  campo: CampoContacto,
  app: string | null,
  siweb: Texto,
): ResultadoCampo {
  if (siweb === undefined) return 'no_comparable';
  const a = claveCampo(entidad, campo, app);
  const s = claveCampo(entidad, campo, siweb);
  if (a === s) return 'igual';
  if (a === null) return 'completar_app';
  if (s === null) return 'completar_siweb';
  return 'distinto';
}

/** Qué falta para poder dar de alta (FR-006); `null` si está bien identificado. */
export function faltaVeterinario(v: { numColegiado: Texto; colegio: Texto }): MotivoContacto | null {
  if (!claveNumColegiado(v.numColegiado)) return 'FALTA_COLEGIADO';
  return claveColegio(v.colegio) ? null : 'FALTA_COLEGIO';
}
export interface DatosClinica {
  nombre: Texto;
  cif?: Texto;
  direccion?: Texto;
  telefono?: Texto;
}
export function faltaClinica(c: DatosClinica): MotivoContacto | null {
  return normalizarCif(c.cif) || claveTexto(c.direccion) || claveTelefono(c.telefono)
    ? null
    : 'CLINICA_SIN_DATOS';
}

/** Fecha igual o posterior a la última conocida (FR-015). Sin fecha no se sabe: cuenta como antigua. */
export const recetaReciente = (fecha: string | null, ultima: string | null) =>
  fecha !== null && (ultima === null || fecha >= ultima);

export type DecisionClinica = 'sin_clinica' | 'primera' | 'ya_vigente' | 'distinta' | 'receta_antigua';

/** Qué supone la clínica de una receta para un veterinario con estas clínicas vigentes. */
export function decidirClinica(
  vigentes: { nombre: string }[],
  nombre: Texto,
  fecha: string | null,
  ultima: string | null,
): DecisionClinica {
  const clave = claveClinica(nombre);
  if (!clave) return 'sin_clinica';
  if (!vigentes.length) return 'primera';
  if (vigentes.some((v) => claveClinica(v.nombre) === clave)) return 'ya_vigente';
  return recetaReciente(fecha, ultima) ? 'distinta' : 'receta_antigua';
}

/**
 * Busca una clínica entre las conocidas (R7). El nombre solo no basta: hace falta el CIF, la dirección o el teléfono.
 * `dudosa`: hay otra con el mismo nombre y no se puede saber si es la misma.
 */
export function identificarClinica<T extends DatosClinica>(
  d: DatosClinica,
  conocidas: T[],
): { clinica: T } | 'nueva' | 'dudosa' {
  const cif = normalizarCif(d.cif);
  const porCif = cif ? conocidas.find((c) => normalizarCif(c.cif) === cif) : undefined;
  if (porCif) return { clinica: porCif };
  const nombre = claveClinica(d.nombre);
  const posibles = conocidas.filter(
    (c) => claveClinica(c.nombre) === nombre && !(cif && normalizarCif(c.cif)),
  );
  const dir = claveTexto(d.direccion);
  const tel = claveTelefono(d.telefono);
  const conPrueba = posibles.filter(
    (c) => (dir && claveTexto(c.direccion) === dir) || (tel && claveTelefono(c.telefono) === tel),
  );
  if (conPrueba.length === 1) return { clinica: conPrueba[0]! };
  if (conPrueba.length > 1) return 'dudosa';
  return posibles.every((c) => dir && claveTexto(c.direccion)) ? 'nueva' : 'dudosa';
}
