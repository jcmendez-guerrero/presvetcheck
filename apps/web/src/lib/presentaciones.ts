import { textoEquivalencia } from '@mmx/shared';
import type { PresentacionElegible } from './tipos';

/** Reglas de la pantalla para elegir otro tamaño del mismo medicamento (specs/033). Las comprueba también la API. */

export const cambiaPresentacion = (p: PresentacionElegible) =>
  p.tipo === 'CAMBIO_FORMATO' || p.tipo === 'CAMBIO_CONCENTRACION';

/** Lo que distingue un tamaño de otro: los nombres completos son largos y casi iguales. */
export const textoContenido = (p: PresentacionElegible) =>
  p.contenido ? `Contenido: ${p.contenido}` : p.nombre;

const envases = (n: number) => `${n} ${n === 1 ? 'envase' : 'envases'}`;

/** Por qué no se puede entregar, o `null`. En alta manual no impide elegirla: se registra con aviso. */
export function motivoNoElegible(p: PresentacionElegible): string | null {
  if (p.motivos.length) return p.motivos.map(textoEquivalencia).join(' ');
  if (p.disponible === 0) return 'No quedan existencias.';
  if (p.restantes === 0 && !p.admiteFraccion)
    return 'Con lo ya entregado, no cabe ningún envase más de este tamaño.';
  return null;
}

/** La que ha elegido la persona, si aún se puede; si no, la que viene por defecto. */
export function opcionElegida(
  lista: PresentacionElegible[],
  elegida: string | null,
  cnPropuesto: string | null,
  manual: boolean,
): PresentacionElegible | undefined {
  return (
    lista.find((p) => p.cn === elegida && (manual || !motivoNoElegible(p))) ??
    lista.find((p) => p.porDefecto) ??
    lista.find((p) => p.cn === cnPropuesto) ??
    lista[0]
  );
}

/** «Hasta 10 envases» o, si no hay tantos, «La receta admite 10 envases; hay 5». */
export function textoMaximo(p: PresentacionElegible): string {
  if (p.restantes === 0) return 'Solo en fracciones';
  if (p.disponible !== null && p.disponible < p.restantes)
    return `La receta admite ${envases(p.restantes)}; hay ${p.disponible}`;
  return `Hasta ${envases(p.restantes)}`;
}
