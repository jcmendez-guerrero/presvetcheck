import { DomainError } from '@mmx/shared';

/** Validación de DNI y NIE con letra de control (SPEC §4.7, D-07). */
const LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';

/** NIE (X/Y/Z + 7 cifras + letra) dentro de un texto, con separadores opcionales y cualquier letra final. */
export const PATRON_NIE = /(?<![\p{L}\d])[XYZxyz][\s.-]?\d{7}[\s.-]?[A-Za-z](?![\p{L}\d])/gu;
/** DNI (8 cifras + letra) dentro de un texto, con separadores opcionales y cualquier letra final. */
export const PATRON_DNI = /(?<![\p{L}\d])\d{2}[.\s]?\d{3}[.\s]?\d{3}[\s.-]?[A-Za-z](?![\p{L}\d])/gu;
/** Lo mismo aunque el OCR haya perdido la letra. */
const PATRON_SIN_LETRA = /(?<![\p{L}\d])(?:[XYZxyz][\s.-]?\d{7}|\d{2}[.\s]?\d{3}[.\s]?\d{3})(?![\p{L}\d])/gu;

/** ¿El texto lleva un DNI o NIE con letra? Ocho cifras sueltas no cuentan: pueden ser un nº de expediente. */
export function contieneDni(texto: string): boolean {
  return texto.search(PATRON_NIE) >= 0 || texto.search(PATRON_DNI) >= 0;
}

/** Quita de un texto leído por OCR todo lo que pueda ser un DNI o NIE, con o sin letra (specs/023). */
export function ocultarDnis(texto: string): string {
  return [PATRON_NIE, PATRON_DNI, PATRON_SIN_LETRA].reduce((t, re) => t.replace(re, '****'), texto);
}

/**
 * DNI que hay que guardar cuando la ficha se enseñó enmascarada (specs/023): la máscara sin tocar conserva el
 * guardado; un valor nuevo lo sustituye. La máscara nunca se guarda como DNI.
 */
export function resolverDni(
  recibido: string | null,
  guardado: string | null,
  mascara: string | null,
): string | null {
  if (!recibido) return null;
  if (guardado && recibido === mascara) return guardado;
  if (recibido.includes('*'))
    throw new DomainError('DNI_INVALIDO', 'Para cambiar el DNI/NIE, escríbelo entero');
  return recibido;
}

export function normalizarDni(v: string): string {
  return v.replace(/[\s.-]/g, '').toUpperCase();
}

export function dniNieValido(v: string | null | undefined): boolean {
  if (!v) return false;
  const s = normalizarDni(v);
  let num: string;
  const dni = /^(\d{8})([A-Z])$/.exec(s);
  const nie = /^([XYZ])(\d{7})([A-Z])$/.exec(s);
  if (dni) num = dni[1] as string;
  else if (nie) num = String('XYZ'.indexOf(nie[1] as string)) + (nie[2] as string);
  else return false;
  const letra = s.slice(-1);
  return LETRAS[Number(num) % 23] === letra;
}
