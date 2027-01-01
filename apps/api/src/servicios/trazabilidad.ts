import { and, desc, eq, gte, inArray, lt } from 'drizzle-orm';
import { auditEvent, usuario } from '@mmx/db';
import { RegistrosService, destinatariosDe, rangoMadrid, trazarRecorrido } from '@mmx/reports';
import {
  ACCION_BORRAR_CONTACTO,
  ACCION_DESTINATARIOS,
  DomainError,
  type BuscarTrazabilidadBody,
  type BuscarTrazabilidadResponse,
  type ConsultasDestinatariosResponse,
  type DestinatariosBody,
  type Recorrido,
  type ResultadoBusqueda,
} from '@mmx/shared';
import { ahoraDe, type AppDeps } from '../deps';
import { apuntarAcceso } from './auditoria';
import { MedicamentosService } from './medicamentos';
import type { ContextoPeticion } from './recetas';

/** Todo lo que se conserva: la trazabilidad no tiene periodo (FR-003). */
const SIEMPRE = ['1900-01-01', '2999-12-31'] as const;

/**
 * Trazabilidad de un medicamento por lote (specs/022). De los registros solo lee: los movimientos salen de las mismas consultas que los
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

  /**
   * A quién se entregó cada envase del lote (specs/036). El apunte se confirma siempre ANTES de entregar los datos: si
   * falla, no salen.
   */
  async destinatarios(b: DestinatariosBody, c: ContextoPeticion) {
    const [recorrido, salidas] = await Promise.all([
      this.recorrido(b, c.usuario.nombre),
      this.reg.salidas(...SIEMPRE, {
        incluirPropietario: true,
        dniCompleto: false,
        cns: [b.cn.slice(0, 6)],
      }),
    ]);
    const personas = destinatariosDe(recorrido.movimientos, salidas);
    await this.d.db.transaction((tx) =>
      apuntarAcceso(tx, this.d, c, {
        accion: ACCION_DESTINATARIOS,
        entidad: 'lote',
        entidadId: null,
        despues: {
          cn: recorrido.cn,
          lote: recorrido.lote,
          uso: b.uso,
          entregas: personas.localizables.entregas + personas.sinLocalizar.entregas,
        },
      }),
    );
    return { recorrido, personas };
  }

  /** Quién ha visto destinatarios o ha borrado un contacto, del más reciente al más antiguo. */
  async consultas(desde: string, hasta: string): Promise<ConsultasDestinatariosResponse['consultas']> {
    const [ini, fin] = rangoMadrid(desde, hasta);
    const filas = await this.d.db
      .select({ e: auditEvent, nombre: usuario.nombre })
      .from(auditEvent)
      .leftJoin(usuario, eq(usuario.entraOid, auditEvent.actor))
      .where(
        and(
          inArray(auditEvent.accion, [ACCION_DESTINATARIOS, ACCION_BORRAR_CONTACTO]),
          gte(auditEvent.at, ini),
          lt(auditEvent.at, fin),
        ),
      )
      .orderBy(desc(auditEvent.seq));
    return filas.map(({ e, nombre }) => {
      const x = e.despues as {
        cn: string;
        lote?: string;
        uso?: DestinatariosBody['uso'];
        entregas?: number;
        dispensaciones?: string[];
      };
      return {
        at: e.at.toISOString(),
        nombre: nombre ?? e.actor,
        accion: x.uso ?? 'borrado',
        cn: x.cn,
        lote: x.lote ?? null,
        entregas: x.entregas ?? x.dispensaciones?.length ?? 0,
      };
    });
  }
}
