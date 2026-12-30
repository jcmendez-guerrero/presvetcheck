import { RegistrosService, trazarRecorrido } from '@mmx/reports';
import {
  DomainError,
  type BuscarTrazabilidadBody,
  type BuscarTrazabilidadResponse,
  type Recorrido,
  type ResultadoBusqueda,
} from '@mmx/shared';
import { ahoraDe, type AppDeps } from '../deps';
import { MedicamentosService } from './medicamentos';

/** Todo lo que se conserva: la trazabilidad no tiene periodo (FR-003). */
const SIEMPRE = ['1900-01-01', '2999-12-31'] as const;

/**
 * Trazabilidad de un medicamento por lote (specs/022). Solo lee: los movimientos salen de las mismas consultas que los
 * registros oficiales, para que los totales no puedan discrepar (SC-004).
 */
export class TrazabilidadService {
  private readonly reg: RegistrosService;
  private readonly med: MedicamentosService;
  constructor(private readonly d: AppDeps) {
    this.reg = new RegistrosService({ ...d, rules: d.rules.bundle });
    this.med = new MedicamentosService(d);
  }

  private async movimientos(cns: string[]) {
    const [entradas, salidas, bajas, altas] = await Promise.all([
      this.reg.entradas(...SIEMPRE, { cns }),
      this.reg.salidas(...SIEMPRE, { incluirPropietario: false, dniCompleto: false, cns }),
      this.reg.bajas(...SIEMPRE, { cns }),
      this.reg.altas(...SIEMPRE, { cns }),
    ]);
    const de = (cn: string) => (x: { cn: string | null }) => x.cn?.trim().slice(0, 6) === cn;
    return new Map(
      cns.map((cn) => [
        cn,
        {
          cn,
          entradas: entradas.filter(de(cn)),
          salidas: salidas.filter(de(cn)),
          bajas: bajas.filter(de(cn)),
          altas: altas.filter(de(cn)),
        },
      ]),
    );
  }

  async buscar(b: BuscarTrazabilidadBody): Promise<BuscarTrazabilidadResponse> {
    const [{ lotes, hayMas }, registrosDesde] = await Promise.all([
      this.reg.buscarLotes(b),
      this.reg.registrosDesde(),
    ]);
    const deCn = await this.movimientos([...new Set(lotes.flatMap((l) => (l.cn && l.lote ? l.cn : [])))]);
    const resultados = lotes.map((l): ResultadoBusqueda => {
      const t = l.cn && l.lote && trazarRecorrido({ ...deCn.get(l.cn)!, lote: l.lote });
      if (!t)
        return {
          cn: l.cn,
          lote: l.lote,
          nombre: l.nombre,
          caducidades: l.caducidades,
          primerMovimiento: l.primero,
          ultimoMovimiento: l.ultimo,
          saldo: null,
        };
      // Una anulación va junto a su original: la última fila no siempre es la más reciente.
      const fechas = t.movimientos.map((m) => m.fecha).sort();
      return {
        cn: t.cn,
        lote: t.lote,
        nombre: t.nombre || l.nombre,
        caducidades: t.caducidades,
        primerMovimiento: fechas[0]!,
        ultimoMovimiento: fechas.at(-1)!,
        saldo: t.saldo,
      };
    });
    return {
      resultados: resultados.sort((x, y) => y.ultimoMovimiento.localeCompare(x.ultimoMovimiento)),
      hayMas,
      registrosDesde,
    };
  }

  async recorrido(o: { cn: string; lote?: string | undefined }, por: string): Promise<Recorrido> {
    const cn = o.cn.slice(0, 6);
    const [deCn, resumen, registrosDesde] = await Promise.all([
      this.movimientos([cn]),
      this.med.resumen(cn),
      this.reg.registrosDesde(),
    ]);
    const t = trazarRecorrido({ ...deCn.get(cn)!, lote: o.lote ?? null });
    if (!t) throw new DomainError('NO_ENCONTRADO', 'No constan movimientos de ese medicamento');
    return {
      ...t,
      nombre: resumen?.presentacion ?? t.nombre,
      registrosDesde,
      generado: { at: ahoraDe(this.d).toISOString(), por },
    };
  }
}
