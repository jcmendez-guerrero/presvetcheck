import defectos from './defectos.es.json';
import errores from './errores.es.json';
import type { CodigoEquivalencia, CodigoIncidencia } from '../codes';
import type { CodigoError } from '../errors';
import type { MotivoContacto } from '../schemas/contactos';

export interface TextoDefecto {
  titulo: string;
  donde: string;
  accion: string;
}

const CATALOGO = defectos as Record<string, TextoDefecto>;
const ERRORES = errores as Record<string, string>;

function interpolar(plantilla: string, params: Record<string, string | number> = {}): string {
  return plantilla.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** Texto en español de un defecto, interpolando los parámetros (`{fecha}`, `{linea}`…). */
export function textoDefecto(code: CodigoIncidencia, params?: Record<string, string | number>): TextoDefecto {
  const t = CATALOGO[code];
  if (!t) return { titulo: code, donde: '', accion: '' };
  return { titulo: interpolar(t.titulo, params), donde: t.donde, accion: interpolar(t.accion, params) };
}

export function textoError(code: CodigoError): string {
  return ERRORES[code] ?? 'Se ha producido un error.';
}

export const catalogoDefectos = CATALOGO;
export const catalogoErrores = ERRORES;

const TEXTOS_EQUIVALENCIA: Record<CodigoEquivalencia, string> = {
  COMPOSICION_DISTINTA: 'No tiene los mismos principios activos.',
  PROPORCION_DISTINTA: 'Los principios activos no están en la misma proporción.',
  CONCENTRACION_DISTINTA: 'La concentración no es la misma.',
  CONCENTRACION_SUPERIOR: 'La concentración por unidad es mayor que la prescrita.',
  CONCENTRACION_OTRO_MEDICAMENTO: 'Con otro medicamento solo se puede sustituir por la misma concentración.',
  CANTIDAD_SUPERIOR: 'La cantidad total de principio activo sería mayor que la prescrita.',
  CANTIDAD_NO_NORMALIZABLE: 'Las cantidades no se pueden comparar automáticamente: hay que revisarlo a mano.',
  FORMA_DISTINTA: 'No tiene la misma forma farmacéutica.',
  VIA_NO_AUTORIZADA: 'No está autorizado para la vía de administración prescrita.',
  ESPECIE_NO_AUTORIZADA: 'No está autorizado para la especie de la receta.',
  INDICACION_NO_COINCIDE: 'No está autorizado para la misma indicación.',
  INDICACION_PROBABLE: 'La indicación es probablemente la misma, pero hay que confirmarla expresamente.',
  TIEMPO_ESPERA_SUPERIOR: 'Su tiempo de espera es mayor que el del medicamento prescrito.',
  TIEMPO_ESPERA_DESCONOCIDO: 'No consta el tiempo de espera para compararlo.',
  NO_AUTORIZADO: 'No está en estado autorizado.',
  NO_COMERCIALIZADO: 'No está comercializado.',
  USO_HUMANO: 'Es un medicamento de uso humano: nunca se sustituye por uno.',
  DOSIS_NO_AJUSTABLE: 'La dosis no se puede ajustar con unidades enteras.',
};

/** Texto en español de un motivo de no equivalencia (SPEC §4.4.2, §4.3.1). */
export function textoEquivalencia(code: CodigoEquivalencia): string {
  return TEXTOS_EQUIVALENCIA[code] ?? code;
}

const TEXTOS_MOTIVO_CONTACTO: Record<MotivoContacto, string> = {
  FALTA_COLEGIADO: 'Falta el número de colegiado.',
  FALTA_COLEGIO: 'Falta el colegio de veterinarios.',
  CLINICA_SIN_DATOS: 'Falta la dirección, el teléfono o el CIF de la clínica.',
  SOLO_NOMBRE: 'Hay otro con el mismo nombre y no se puede saber si es el mismo.',
  VARIAS_COINCIDENCIAS: 'Hay varios contactos posibles en Siweb360.',
  CONTACTO_DE_OTRO: 'El contacto que coincide en Siweb360 ya corresponde a otra ficha.',
  CLINICA_POR_CONFIRMAR: 'Hay que confirmar si el veterinario trabaja en esta clínica.',
  YA_ES_CLIENTE: 'Ya es cliente en Siweb360. No se ha cambiado su tipo.',
  NOTAS_NO_LEGIBLES: 'No se pueden leer sus notas en Siweb360: revísalas antes de escribir.',
  NOTAS_DANADAS: 'Los datos de la app en sus notas de Siweb360 están dañados: revísalas.',
  RESPUESTA_DUDOSA: 'Siweb360 no confirmó el envío: comprueba si se ha guardado.',
  RECHAZADO: 'Siweb360 no ha aceptado los datos.',
  YA_NO_EXISTE: 'El contacto ya no existe en Siweb360.',
  INACTIVO: 'El contacto está desactivado en Siweb360.',
};

/** Por qué un veterinario o una clínica está por revisar (specs/027). */
export const textoMotivoContacto = (m: MotivoContacto): string => TEXTOS_MOTIVO_CONTACTO[m] ?? m;
