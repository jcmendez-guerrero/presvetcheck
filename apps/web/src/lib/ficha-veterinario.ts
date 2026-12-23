import { claveClinica, claveColegio, compararCampo } from '@mmx/domain';
import type { CampoDeFicha, RecetaConfirmadaInput, VeterinarioConocido } from '@mmx/shared';

/**
 * Rellenar los datos del veterinario de una receta con los de su ficha (specs/027, R8). Lo rellenado queda anotado en
 * `deFicha`: no consta en el documento y las reglas lo siguen dando por ausente.
 */
export type DatosVeterinario = NonNullable<RecetaConfirmadaInput['veterinario']>;
export type PropuestaFicha = Partial<
  Record<'nombre' | 'numColegiado' | CampoDeFicha, string | null | undefined>
>;
type CampoVeterinario = 'nombre' | 'numColegiado' | CampoDeFicha;

export const ETIQUETA_CAMPO_FICHA: Record<CampoVeterinario, string> = {
  nombre: 'Nombre',
  numColegiado: 'Nº de colegiado',
  colegio: 'Colegio',
  telefono: 'Teléfono',
  email: 'Correo',
  clinica: 'Clínica',
  direccion: 'Dirección',
};

const CAMPOS: readonly CampoDeFicha[] = ['colegio', 'telefono', 'email', 'clinica', 'direccion'];
const presente = (s: string | null | undefined): s is string => !!s?.trim();
const mismaClinica = (a: string | null | undefined, b: string | null | undefined) =>
  claveClinica(a) !== null && claveClinica(a) === claveClinica(b);

/** Propuestas de un veterinario conocido: una por clínica vigente, o solo la que coincide con la de la receta. */
export function propuestasDe(vet: VeterinarioConocido, v: DatosVeterinario): PropuestaFicha[] {
  const base = {
    nombre: vet.nombre,
    numColegiado: vet.numColegiado,
    colegio: vet.colegio,
    telefono: vet.telefono,
    email: vet.email,
  };
  if (!vet.clinicas.length) return [base];
  const con = (c: { nombre: string; direccion: string | null }) => ({
    ...base,
    clinica: c.nombre,
    direccion: c.direccion,
  });
  if (!presente(v.clinica)) return vet.clinicas.map(con);
  const misma = vet.clinicas.find((c) => mismaClinica(c.nombre, v.clinica));
  return [misma ? con(misma) : { ...base, clinica: vet.clinicas.map((c) => c.nombre).join(' / ') }];
}

/** El contacto elegido en el buscador deja de valer al escribir el número de otro veterinario. */
export const sigueElegido = (e: { num: string; propuestas: PropuestaFicha[] }, num: string) =>
  num === e.num || num === e.propuestas[0]?.numColegiado?.trim();

/** Campos vacíos que la propuesta puede rellenar. Nunca el nombre ni el número: los identifica la persona. */
export function huecos(v: DatosVeterinario, p: PropuestaFicha): CampoDeFicha[] {
  return CAMPOS.filter((k) => {
    if (presente(v[k]) || !presente(p[k])) return false;
    // La dirección es de su clínica: no se mezcla con la de otra.
    return k !== 'direccion' || !presente(v.clinica) || mismaClinica(v.clinica, p.clinica);
  });
}

export function rellenar(v: DatosVeterinario, p: PropuestaFicha): DatosVeterinario {
  const campos = huecos(v, p);
  return {
    ...v,
    ...Object.fromEntries(campos.map((k) => [k, p[k]])),
    deFicha: [...new Set([...(v.deFicha ?? []), ...campos])],
  };
}

/** Datos que constan en la receta y no coinciden con la ficha. */
export function distintos(v: DatosVeterinario, p: PropuestaFicha): CampoDeFicha[] {
  return CAMPOS.filter((k) => {
    const receta = v[k];
    const ficha = p[k];
    if (!presente(receta) || !presente(ficha)) return false;
    if (k === 'colegio') return claveColegio(receta) !== claveColegio(ficha);
    if (k === 'clinica') return !mismaClinica(receta, ficha);
    return compararCampo(k === 'direccion' ? 'clinica' : 'veterinario', k, ficha, receta) === 'distinto';
  });
}

/** La persona comprueba que el dato sí figura en la receta. */
export const consta = (v: DatosVeterinario, campo: CampoDeFicha): DatosVeterinario => ({
  ...v,
  deFicha: (v.deFicha ?? []).filter((k) => k !== campo),
});

/** Editar un campo lo da por leído en la receta. Con otro veterinario u otra clínica, lo que vino de su ficha se quita. */
export function editar(v: DatosVeterinario, campo: CampoVeterinario, valor: string | null): DatosVeterinario {
  const deFicha = v.deFicha ?? [];
  const quitar = deFicha.filter(
    (k) =>
      k !== campo &&
      (campo === 'numColegiado' || campo === 'colegio' || (campo === 'clinica' && k === 'direccion')),
  );
  return {
    ...v,
    ...Object.fromEntries(quitar.map((k) => [k, null])),
    [campo]: valor,
    deFicha: deFicha.filter((k) => k !== campo && !quitar.includes(k)),
  };
}
