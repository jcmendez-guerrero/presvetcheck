import Decimal from 'decimal.js';
import type { PreciosRules } from '@mmx/shared';

/**
 * IVA de un «otro producto» de una recepción (specs/019): manda el del documento; si no trae, el del producto en
 * Siweb360; si no, el tipo por defecto. La persona puede cambiarlo. Los medicamentos no usan esta regla.
 */
export type OrigenIva = 'documento' | 'siweb' | 'defecto' | 'manual';

interface Resultado<D> {
  decision: D;
  motivos: string[];
  evidencias: Record<string, unknown>;
  reglaVersion: string;
}

export interface IvaElegido {
  ivaPct: number;
  origen: OrigenIva;
  /** El IVA del documento no es un tipo configurado: no se puede calcular el coste hasta elegir uno válido. */
  revisar: boolean;
}

export const ivaConfigurado = (iva: number, rules: PreciosRules): boolean =>
  rules.recargo_equivalencia[new Decimal(iva).toString()] !== undefined;

export function elegirIvaProducto(
  v: { manual?: number | null; documento?: number | null; siweb?: number | null },
  rules: PreciosRules,
): Resultado<IvaElegido> {
  const r = (ivaPct: number, origen: OrigenIva, motivo: string, revisar = false): Resultado<IvaElegido> => ({
    decision: { ivaPct, origen, revisar },
    motivos: [motivo],
    evidencias: { ...v },
    reglaVersion: rules.version,
  });
  if (v.manual != null) return r(v.manual, 'manual', 'IVA_MANUAL');
  if (v.documento != null)
    return ivaConfigurado(v.documento, rules)
      ? r(v.documento, 'documento', 'IVA_DOCUMENTO')
      : r(v.documento, 'documento', 'IVA_DOCUMENTO_NO_CONFIGURADO', true);
  if (v.siweb != null && ivaConfigurado(v.siweb, rules)) return r(v.siweb, 'siweb', 'IVA_SIWEB');
  return r(
    rules.iva_por_defecto_producto,
    'defecto',
    v.siweb != null ? 'IVA_SIWEB_NO_CONFIGURADO' : 'IVA_POR_DEFECTO',
  );
}

/**
 * ¿Hay que pedir que se corrija a mano el IVA del producto en Siweb360? Solo si el documento trae uno válido distinto
 * del de Siweb360 (o no se sabe cuál tiene). Dos líneas del mismo producto con distinto IVA: no se toca y se avisa.
 */
export function necesitaTareaIva(
  lineas: { ivaPct: number | null; origen: string | null; revisar: boolean }[],
  ivaSiweb: number | null,
  rules: PreciosRules,
): Resultado<'CREAR' | 'NO' | 'CONFLICTO'> & { ivaPct: number | null } {
  const ivas = [
    ...new Set(
      lineas.filter((l) => l.origen === 'documento' && !l.revisar && l.ivaPct !== null).map((l) => l.ivaPct!),
    ),
  ];
  const [ivaPct = null] = ivas;
  const [decision, motivo] =
    ivaPct === null
      ? (['NO', 'SIN_IVA_DE_DOCUMENTO'] as const)
      : ivas.length > 1
        ? (['CONFLICTO', 'IVA_DISTINTO_ENTRE_LINEAS'] as const)
        : ivaSiweb === ivaPct
          ? (['NO', 'IVA_IGUAL'] as const)
          : (['CREAR', ivaSiweb === null ? 'IVA_SIWEB_DESCONOCIDO' : 'IVA_SIWEB_DISTINTO'] as const);
  return { decision, ivaPct, motivos: [motivo], evidencias: { ivas, ivaSiweb }, reglaVersion: rules.version };
}
