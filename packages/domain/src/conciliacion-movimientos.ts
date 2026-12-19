import { DomainError, motivoEncaja, type MotivoJustificacion } from '@mmx/shared';

/**
 * Conciliación de los movimientos de stock de Siweb360 con los registros de la app (specs/011, FR-009).
 * Desde la fecha de corte, cada movimiento de un medicamento debe quedar vinculado a una línea de recepción o a
 * una dispensación, o justificado por una persona. Función pura: los datos llegan ya leídos.
 */

export interface MovimientoSiweb {
  id: number;
  variantId: number;
  /** CN del mapeo de la variante; null → no es un medicamento mapeado. */
  cn: string | null;
  warehouseId: number | null;
  /** >0 entrada, <0 salida. */
  quantity: number;
  reason: string;
  referenceId: string | null;
  notes: string | null;
  /** Lote del movimiento (`batch_number`), si lo trae. */
  lote?: string | null;
  /** Instante del movimiento (UTC). */
  fecha: Date;
}

/** Línea de retirada sin vínculo ni envío de la app, candidata a casar con una salida manual (specs/018). */
export interface LineaRetiradaLibre {
  id: string;
  cn: string;
  lote: string;
  unidades: number;
  confirmadaAt: Date;
}

/** Línea de una retirada anulada cuya entrada a mano en Siweb360 aún no está vinculada (specs/018). */
export interface LineaRetiradaAnulada {
  id: string;
  cn: string;
  lote: string;
  unidades: number;
  anuladaAt: Date;
  /** Su salida ya está vinculada a un movimiento; si no, solo cuenta si se vincula en esta misma pasada. */
  salidaVinculada: boolean;
}

/** Venta ya conciliada ticket ↔ dispensación (conciliación de la spec 003). */
export interface VentaConciliada {
  ticketId: string;
  cn: string;
  dispensacionId: string;
}

export interface ContextoConciliacionMovimientos {
  /** Inicio del día de corte en Europe/Madrid, como instante UTC. */
  corte: Date;
  almacenId: number;
  /** Clave `MMX-REC-{recepción}-L{n}` → id de la línea de recepción. */
  lineasRecepcion: ReadonlyMap<string, string>;
  ventas: readonly VentaConciliada[];
  /** Movimientos que ya tienen un vínculo o una justificación vigente. */
  yaJustificados: ReadonlySet<number>;
  /** Clave `MMX-RET-{retirada}-L{n}` → id de la línea de retirada (salida enviada por la app). */
  lineasRetiradaClave?: ReadonlyMap<string, string>;
  /** Líneas de retirada vigentes, sin vínculo y sin envío de la app. */
  lineasRetiradaLibres?: readonly LineaRetiradaLibre[];
  /** Líneas de retiradas anuladas que esperan la entrada dada a mano. */
  lineasRetiradaAnuladas?: readonly LineaRetiradaAnulada[];
  /** WITHDRAWAL_LINK_WINDOW_DAYS: días que una salida sin clave puede ser anterior a la confirmación. */
  ventanaDias?: number;
}

export type VinculoAutomatico =
  | { movimientoId: number; tipo: 'AUTO_RECEPCION'; recepcionLineaId: string }
  | { movimientoId: number; tipo: 'AUTO_VENTA'; dispensacionId: string }
  | { movimientoId: number; tipo: 'AUTO_RETIRADA'; retiradaLineaId: string };

const DIA_MS = 24 * 3_600_000;
const claveLote = (l: string) => l.trim().toLowerCase();
/** Entradas que nunca son la vuelta al stock de una retirada anulada. */
export const ENTRADAS_AJENAS: ReadonlySet<string> = new Set(['purchase_receipt', 'return_customer']);

export type MotivoIgnorado = 'NO_MEDICAMENTO' | 'OTRO_ALMACEN' | 'ANTERIOR_AL_CORTE' | 'YA_JUSTIFICADO';

export interface ResultadoConciliacionMovimientos {
  vinculados: VinculoAutomatico[];
  sinJustificar: number[];
  ignorados: Array<{ movimientoId: number; motivo: MotivoIgnorado }>;
}

export function conciliarMovimientos(
  movimientos: readonly MovimientoSiweb[],
  c: ContextoConciliacionMovimientos,
): ResultadoConciliacionMovimientos {
  const r: ResultadoConciliacionMovimientos = { vinculados: [], sinJustificar: [], ignorados: [] };
  // Cada línea de retirada se vincula una sola vez; sin clave, gana la más antigua.
  const usadas = new Set<string>();
  const libres = [...(c.lineasRetiradaLibres ?? [])].sort(
    (a, b) => a.confirmadaAt.getTime() - b.confirmadaAt.getTime(),
  );
  const anuladas = [...(c.lineasRetiradaAnuladas ?? [])].sort(
    (a, b) => a.anuladaAt.getTime() - b.anuladaAt.getTime(),
  );
  const reentradas = new Set<string>();
  const ventana = (c.ventanaDias ?? 7) * DIA_MS;
  // Por fecha: la salida de una línea se vincula antes que la entrada que la deshace.
  for (const m of [...movimientos].sort((a, b) => a.fecha.getTime() - b.fecha.getTime())) {
    const ignorar = (motivo: MotivoIgnorado) => r.ignorados.push({ movimientoId: m.id, motivo });
    if (m.cn === null) {
      ignorar('NO_MEDICAMENTO');
      continue;
    }
    if (m.warehouseId !== c.almacenId) {
      ignorar('OTRO_ALMACEN');
      continue;
    }
    if (m.fecha.getTime() < c.corte.getTime()) {
      ignorar('ANTERIOR_AL_CORTE');
      continue;
    }
    if (c.yaJustificados.has(m.id)) {
      ignorar('YA_JUSTIFICADO');
      continue;
    }
    // Entrada enviada por la app: su nota es exactamente la clave de la línea (sin tocar).
    const linea = m.quantity > 0 && m.notes !== null ? c.lineasRecepcion.get(m.notes) : undefined;
    if (linea !== undefined) {
      r.vinculados.push({ movimientoId: m.id, tipo: 'AUTO_RECEPCION', recepcionLineaId: linea });
      continue;
    }
    // Venta del TPV cuyo ticket ya está conciliado con una dispensación del mismo CN.
    // TODO(decision D-02b): confirmar con movimientos reales que `reference_id` es el id del ticket.
    const venta =
      m.quantity < 0 && m.referenceId !== null
        ? c.ventas.find((v) => v.ticketId === m.referenceId && v.cn === m.cn)
        : undefined;
    if (venta !== undefined) {
      r.vinculados.push({ movimientoId: m.id, tipo: 'AUTO_VENTA', dispensacionId: venta.dispensacionId });
      continue;
    }
    // Salida de una retirada enviada por la app: su nota es la clave de la línea.
    const conClave = m.quantity < 0 && m.notes !== null ? c.lineasRetiradaClave?.get(m.notes) : undefined;
    if (conClave !== undefined && !usadas.has(conClave)) {
      usadas.add(conClave);
      r.vinculados.push({ movimientoId: m.id, tipo: 'AUTO_RETIRADA', retiradaLineaId: conClave });
      continue;
    }
    // Salida manual (nunca una venta del TPV): mismo CN, lote y unidades. Sin límite después de la confirmación: el
    // aviso de «pendiente» sale al acabar el plazo y quien lo atiende da la salida más tarde.
    const libre =
      m.quantity < 0 && m.reason !== 'sale_shipment' && m.lote
        ? libres.find(
            (l) =>
              !usadas.has(l.id) &&
              l.cn === m.cn &&
              claveLote(l.lote) === claveLote(m.lote!) &&
              l.unidades === -m.quantity &&
              l.confirmadaAt.getTime() - m.fecha.getTime() <= ventana,
          )
        : undefined;
    if (libre !== undefined) {
      usadas.add(libre.id);
      r.vinculados.push({ movimientoId: m.id, tipo: 'AUTO_RETIRADA', retiradaLineaId: libre.id });
      continue;
    }
    // Entrada dada a mano tras anular: la ANULACIÓN BAJA ya devolvió esas unidades al registro.
    const vuelta =
      m.quantity > 0 && !ENTRADAS_AJENAS.has(m.reason) && m.lote
        ? anuladas.find(
            (l) =>
              !reentradas.has(l.id) &&
              (l.salidaVinculada || usadas.has(l.id)) &&
              l.cn === m.cn &&
              claveLote(l.lote) === claveLote(m.lote!) &&
              l.unidades === m.quantity &&
              m.fecha.getTime() >= l.anuladaAt.getTime(),
          )
        : undefined;
    if (vuelta !== undefined) {
      reentradas.add(vuelta.id);
      r.vinculados.push({ movimientoId: m.id, tipo: 'AUTO_RETIRADA', retiradaLineaId: vuelta.id });
      continue;
    }
    r.sinJustificar.push(m.id);
  }
  return r;
}

/** Lanza `MOTIVO_INCOMPATIBLE` si el motivo no encaja con el sentido del movimiento. */
export function exigirMotivoCompatible(motivo: MotivoJustificacion, unidades: number): void {
  if (!motivoEncaja(motivo, unidades)) {
    throw new DomainError(
      'MOTIVO_INCOMPATIBLE',
      `El motivo ${motivo} no encaja con un movimiento de ${unidades} unidades`,
    );
  }
}
