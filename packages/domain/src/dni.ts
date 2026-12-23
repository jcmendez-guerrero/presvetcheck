import { DomainError, type TipoDocumento } from '@mmx/shared';

/** Validación de DNI y NIE con letra de control (SPEC §4.7, D-07). */
const LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';

// Puede ir pegado a una palabra («DNI12345678Z», «nº12345678Z»), pero no dentro de un identificador como un UUID.
const INICIO = String.raw`(?<=(?:^|[^\p{L}\d-])\p{L}*|[^\p{L}\d])`;
const FIN = String.raw`(?![\p{L}\d])`;
// shortcut: «1234-5678-Z» no cuenta, porque también es la forma de un expediente («2026-1234-A»).
const OCHO = String.raw`(?:\d{8}|\d{2}[\s.-]\d{3}[\s.-]\d{3}|\d{4}[\s.]\d{4})`;
const NIE = String.raw`[XYZ][\s.-]?(?:\d{7}|\d[\s.-]\d{3}[\s.-]\d{3})`;
const LETRA = String.raw`[\s._-]{0,3}[A-Z]`;

/** NIE (X/Y/Z + 7 cifras + letra) dentro de un texto, con separadores opcionales y cualquier letra final. */
export const PATRON_NIE = new RegExp(INICIO + NIE + LETRA + FIN, 'giu');
/** DNI (8 cifras + letra) dentro de un texto, con separadores opcionales y cualquier letra final. */
export const PATRON_DNI = new RegExp(INICIO + OCHO + LETRA + FIN, 'giu');
/** Lo mismo aunque el OCR haya perdido la letra. */
const PATRON_SIN_LETRA = new RegExp(`${INICIO}(?:${NIE}|${OCHO})${FIN}`, 'giu');

const TAPADO = '****';
const SEPARADOR = String.raw`[\s./-]*`;
const tapar = (texto: string, patrones: RegExp[]) => patrones.reduce((t, re) => t.replace(re, TAPADO), texto);

/** ¿El texto lleva un DNI o NIE con letra? Ocho cifras sueltas no cuentan: pueden ser un nº de expediente. */
export function contieneDni(texto: string): boolean {
  return texto.search(PATRON_NIE) >= 0 || texto.search(PATRON_DNI) >= 0;
}

/** Para registros técnicos y textos libres de la auditoría: tapa los DNI y NIE con letra y respeta los números. */
export function taparDnis(texto: string): string {
  return tapar(texto, [PATRON_NIE, PATRON_DNI]);
}

/**
 * Tapa los DNI y NIE con letra y los documentos `conocidos` con cualquier separador; de un DNI o NIE conocido, también
 * sin la letra. Respeta los demás números: sirve para datos revisados, donde ocho cifras pueden ser un nº de receta.
 */
export function ocultarConocidos(
  texto: string,
  conocidos: readonly (string | null | undefined)[] = [],
): string {
  const exactos = conocidos
    .map((c) => (c ?? '').replace(/[^\p{L}\d]/gu, ''))
    .filter((c) => c.length >= 5)
    .map((c) => new RegExp([...c].join(SEPARADOR) + (pareceDniNie(c) ? '?' : ''), 'giu'));
  return tapar(texto, [...exactos, PATRON_NIE, PATRON_DNI]);
}

/**
 * Quita de un texto leído por OCR todo lo que pueda ser un DNI o NIE, con o sin letra, y los documentos `conocidos`
 * (un pasaporte no tiene una forma reconocible), con cualquier separador (specs/023).
 */
export function ocultarDnis(texto: string, conocidos: readonly (string | null | undefined)[] = []): string {
  return tapar(ocultarConocidos(texto, conocidos), [PATRON_SIN_LETRA]);
}

/**
 * Texto que hay que guardar cuando se enseñó con documentos tapados: si vuelve sin tocar, el guardado; si se ha
 * cambiado, el recibido.
 */
export function conservarTapado(recibido: string, guardado: string | null | undefined): string {
  const partes = recibido.split(TAPADO);
  if (partes.length === 1 || !guardado) return recibido;
  const fin = partes.pop()!;
  let i = 0;
  for (const [n, p] of partes.entries()) {
    const j = guardado.indexOf(p, i);
    if (j < 0 || (n === 0 && j > 0)) return recibido;
    i = j + p.length;
  }
  return guardado.endsWith(fin) && guardado.length - fin.length >= i ? guardado : recibido;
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
    throw new DomainError('DNI_INVALIDO', 'Para cambiar el documento, escríbelo entero');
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

/** ¿Tiene forma de DNI o NIE, aunque la letra no sea correcta? */
export function pareceDniNie(v: string): boolean {
  return /^(?:\d{8}|[XYZ]\d{7})[A-Z]$/.test(normalizarDni(v));
}

/**
 * Documento de identidad según su tipo: DNI y NIE con su letra de control; `OTRO` (pasaporte o documento de otro
 * país) solo con una forma razonable, porque no hay una regla común. Sin tipo se admite DNI o NIE. Un DNI con la
 * letra mal no pasa como `OTRO`.
 */
export function documentoValido(v: string | null | undefined, tipo: TipoDocumento | null = null): boolean {
  if (!v) return false;
  const s = normalizarDni(v);
  if (tipo === 'OTRO') return /^(?=.*\d)[A-Z\d/]{5,20}$/.test(s) && (!pareceDniNie(s) || dniNieValido(s));
  if (!dniNieValido(s)) return false;
  return !tipo || (tipo === 'NIE') === /^[XYZ]/.test(s);
}
