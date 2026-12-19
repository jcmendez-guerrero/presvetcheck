import { DomainError, normalizeText, type MotivoRetirada, type ProveedorRetirada } from '@mmx/shared';
import { Temporal } from '@js-temporal/polyfill';
import { ultimoDiaMes, type FechaIso } from './fechas';

/**
 * Reglas puras de la retirada de medicamentos (specs/018). La API las repite en el servidor; la UI solo las adelanta.
 */

export interface LineaRetiradaRegla {
  motivo: MotivoRetirada;
  unidades: number;
  referenciaAlerta?: string | null | undefined;
  nota?: string | null | undefined;
  proveedor: ProveedorRetirada;
}

/** Clave estable de un proveedor para compararlos (`null` = «Desconocido»). */
export function claveProveedor(p: ProveedorRetirada): string | null {
  if (!p) return null;
  return 'distribuidorId' in p ? `d:${p.distribuidorId}` : `t:${normalizeText(p.texto)}`;
}

const vacio = (s: string | null | undefined) => !s || s.trim() === '';

/** Lanza `DomainError` con el primer incumplimiento; no devuelve nada si el albarán es válido. */
export function validarRetirada(lineas: readonly LineaRetiradaRegla[]): void {
  if (lineas.length === 0) throw new DomainError('VALIDACION', 'La retirada necesita al menos una línea');
  for (const l of lineas) {
    if (!Number.isInteger(l.unidades) || l.unidades <= 0) {
      throw new DomainError('VALIDACION', 'Las unidades deben ser un entero mayor que cero');
    }
    if (l.motivo === 'ALERTA_SANITARIA' && vacio(l.referenciaAlerta)) {
      throw new DomainError('RETIRADA_REFERENCIA_ALERTA');
    }
    if (l.motivo === 'OTRO' && vacio(l.nota)) throw new DomainError('RETIRADA_NOTA_OBLIGATORIA');
  }
  // El albarán de una devolución viaja con la mercancía: un único proveedor conocido en todas sus líneas.
  if (lineas.some((l) => l.motivo === 'DEVOLUCION_PROVEEDOR')) {
    const claves = lineas.map((l) => claveProveedor(l.proveedor));
    if (claves.some((k) => k === null)) throw new DomainError('RETIRADA_PROVEEDOR_OBLIGATORIO');
    if (new Set(claves).size > 1) throw new DomainError('RETIRADA_PROVEEDOR_MIXTO');
  }
}

/** `AAAA-MM-DD`, `AAAA-MM-00` o `AAAA-MM` → fecha ISO (día 00 o sin día = último día del mes); `null` si no vale. */
export function normalizarCaducidad(texto: string): FechaIso | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(texto.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  if (m[3] === undefined || m[3] === '00') return ultimoDiaMes(year, month);
  try {
    return Temporal.PlainDate.from({ year, month, day: Number(m[3]) }, { overflow: 'reject' }).toString();
  } catch {
    return null;
  }
}

/** Número visible de la retirada: `RET-2026-0001`. */
export function numeroRetirada(anio: number, secuencia: number): string {
  return `RET-${anio}-${String(secuencia).padStart(4, '0')}`;
}

export type ReasonSalidaSiweb = 'expiry' | 'damage' | 'theft' | 'return_supplier' | 'adjustment_negative';

/** Motivo de la retirada → `reason` del ajuste de Siweb360 (docs/ref/siweb360-openapi.json). */
export function reasonSiweb(motivo: MotivoRetirada): ReasonSalidaSiweb {
  switch (motivo) {
    case 'CADUCADO':
      return 'expiry';
    case 'ROTURA':
      return 'damage';
    case 'ROBO_PERDIDA':
      return 'theft';
    case 'DEVOLUCION_PROVEEDOR':
      return 'return_supplier';
    case 'ALERTA_SANITARIA':
    case 'OTRO':
      return 'adjustment_negative';
  }
}
