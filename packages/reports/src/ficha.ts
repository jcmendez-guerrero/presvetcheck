import { diaMadrid, type LoteFicha, type MovimientoFicha, type TotalesFicha } from '@mmx/shared';
import { fechaEntrada, type Baja, type Entrada, type MovimientoPsicotropo } from './entradas';
import { plantillaDe, type Salida } from './salidas';

export const TIPO_SALIDA = { A: 'salida_con_receta', B: 'salida_presencial', C: 'salida_online' } as const;

/** Día natural de Madrid. */
export const dia = (f: Date | string) =>
  typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : diaMadrid(new Date(f));

export function totalesDe(movimientos: MovimientoFicha[]): TotalesFicha {
  const t: TotalesFicha = { entradas: 0, salidas: 0, bajas: 0, altas: 0, conFracciones: false };
  for (const m of movimientos) {
    if (m.anulado) continue;
    if (m.tipo === 'entrada') t.entradas += m.unidades;
    else if (m.tipo === 'baja') t.bajas += m.unidades;
    else if (m.tipo === 'anulacion_baja') t.bajas -= m.unidades;
    else if (m.tipo === 'alta') t.altas += m.unidades;
    else if (m.tipo === 'anulacion_alta') t.altas -= m.unidades;
    else {
      t.salidas += m.unidades;
      if (m.unidades === 0 && m.unidadesTexto) t.conFracciones = true;
    }
  }
  return t;
}

/**
 * Movimientos de un medicamento agrupados por lote (specs/020). El lote se compara por su texto exacto: unir lotes
 * parecidos escondería una discrepancia.
 */
export function agruparPorLote(o: {
  entradas: Entrada[];
  salidas: Salida[];
  bajas: Baja[];
  altas: MovimientoPsicotropo[];
}): { nombre: string | null; lotes: LoteFicha[]; totales: TotalesFicha } {
  const base = { unidadesTexto: null, importado: false, anulado: false };
  const filas: { nombre: string; lote: string | null; caducidad: string | null; m: MovimientoFicha }[] = [
    ...o.entradas.map((e) => ({
      nombre: e.nombreFarmaco,
      lote: e.lote,
      caducidad: e.caducidad,
      m: {
        ...base,
        fecha: dia(fechaEntrada(e)),
        tipo: 'entrada' as const,
        unidades: e.unidades,
        referencia: e.albaran,
        importado: e.origenDatos === 'importado',
      },
    })),
    ...o.altas.map((a) => ({
      nombre: a.nombre,
      lote: a.lote,
      caducidad: null,
      m: {
        ...base,
        fecha: dia(a.fecha),
        tipo: a.tipo === 'ALTA' ? ('alta' as const) : ('anulacion_alta' as const),
        unidades: a.unidades,
        referencia: a.referencia,
      },
    })),
    ...o.salidas.map((s) => ({
      nombre: s.nombreFarmaco,
      lote: s.lote,
      caducidad: s.caducidad,
      m: {
        fecha: dia(s.fechaVenta),
        tipo: TIPO_SALIDA[plantillaDe(s)],
        unidades: s.unidades,
        unidadesTexto: s.unidadesTexto ?? null,
        referencia: s.numeroReceta,
        importado: s.metodoCaptura === 'importado',
        anulado: s.anulada,
      },
    })),
    ...o.bajas.map((b) => ({
      nombre: b.nombre,
      lote: b.lote,
      caducidad: b.caducidad ?? null,
      m: {
        ...base,
        fecha: dia(b.fecha),
        tipo: b.tipo === 'BAJA' ? ('baja' as const) : ('anulacion_baja' as const),
        unidades: b.unidades,
        referencia: b.motivo,
        importado: b.origen === 'importado',
      },
    })),
  ].sort((a, b) => a.m.fecha.localeCompare(b.m.fecha));

  const porLote = new Map<string, typeof filas>();
  for (const f of filas) {
    const lote = f.lote?.trim() ?? '';
    porLote.set(lote, [...(porLote.get(lote) ?? []), f]);
  }
  return {
    nombre: filas.findLast((f) => f.nombre)?.nombre ?? null,
    lotes: [...porLote]
      .sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b, 'es', { numeric: true }))
      .map(([lote, fs]) => ({
        lote,
        caducidades: [...new Set(fs.flatMap((f) => f.caducidad ?? []))].sort(),
        totales: totalesDe(fs.map((f) => f.m)),
        movimientos: fs.map((f) => f.m),
      })),
    totales: totalesDe(filas.map((f) => f.m)),
  };
}
