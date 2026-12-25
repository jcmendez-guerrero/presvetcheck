import { readFileSync } from 'node:fs';
import type { FraccionesStock, LoteStock } from '@mmx/domain';
import { incidencia, type Incidencia, type PoliticaSeveridad } from '@mmx/domain';
import type { Inventario, StockService, VariantResolver } from '@mmx/siweb';

/** Stock de un CN en el almacén Farmacia (SPEC §5.2.3). */
export interface StockCnResultado {
  /** SIN_MAPEO: el CN no tiene variante en Siweb360 (hay que mapearlo o darlo de alta). */
  estado: 'OK' | 'NO_DISPONIBLE' | 'SIN_MAPEO';
  lotes: LoteStock[];
  avisos: Incidencia[];
}

/** Fracciones del medicamento prescrito (specs/031); `avisos`, las que tienen existencias ilimitadas. */
export type FraccionesCnResultado = FraccionesStock & { avisos: Incidencia[] };

export interface StockPort {
  readonly tipo: 'siweb' | 'demo';
  lotes(
    cn: string,
    medicamento: { nombre: string; labtitular: string | null } | null,
  ): Promise<StockCnResultado>;
  /** Existencias de los productos de fracción, cada formato por separado. Nunca se suman a las cajas. */
  fracciones(cn: string): Promise<FraccionesCnResultado>;
}

/** Adaptador real: resolución CN → variante(s) + lectura de lotes. */
export class SiwebStockPort implements StockPort {
  readonly tipo = 'siweb' as const;
  constructor(
    private readonly resolver: VariantResolver,
    private readonly stock: StockService,
    private readonly politica: () => PoliticaSeveridad,
  ) {}

  async lotes(
    cn: string,
    medicamento: { nombre: string; labtitular: string | null } | null,
  ): Promise<StockCnResultado> {
    let r;
    try {
      r = await this.resolver.resolver(cn, medicamento);
    } catch {
      return { estado: 'NO_DISPONIBLE', lotes: [], avisos: [] };
    }
    if (r.estado === 'NO_ENCONTRADO' && r.soloFracciones) return { estado: 'OK', lotes: [], avisos: [] };
    if (r.estado !== 'MAPEADO') return { estado: 'SIN_MAPEO', lotes: [], avisos: [] };
    const s = await this.stock.lotesDeVariantes(
      cn,
      r.variantes.map((v) => v.variantId),
    );
    const avisos = s.ilimitadas.map((v) =>
      incidencia('STOCK_ILIMITADO_CONFIGURACION', this.politica(), {
        params: { sku: v.sku ?? String(v.variantId) },
      }),
    );
    return { estado: s.estado, lotes: s.lotes, avisos };
  }

  async fracciones(cn: string): Promise<FraccionesCnResultado> {
    const nada: FraccionesCnResultado = {
      estado: 'NO_DISPONIBLE',
      formatos: [],
      porClasificar: 0,
      avisos: [],
    };
    let r;
    try {
      r = await this.resolver.fracciones(cn);
    } catch {
      return nada;
    }
    const { fracciones, porClasificar } = r;
    if (!r.comprobado) return nada;
    if (!fracciones.length) return { ...nada, estado: 'OK', porClasificar };
    // Clave distinta de la de las cajas: cada lectura se guarda un momento por separado.
    const s = await this.stock.lotesDeVariantes(
      `${cn}:fraccion`,
      fracciones.map((f) => f.variantId),
    );
    const ilimitadas = new Set(s.ilimitadas.map((v) => v.variantId));
    return {
      estado: s.estado,
      formatos: fracciones
        .filter((f) => !ilimitadas.has(f.variantId))
        .map((f) => ({
          variantId: f.variantId,
          sku: f.sku,
          formato: f.formato ?? 'fracción',
          contenido: f.contenido,
          lotes: s.estado === 'OK' ? s.lotes.filter((l) => l.variantId === f.variantId) : [],
        })),
      porClasificar,
      avisos: s.ilimitadas.map((v) =>
        incidencia('STOCK_ILIMITADO_CONFIGURACION', this.politica(), {
          params: { sku: v.sku ?? String(v.variantId) },
        }),
      ),
    };
  }
}

/**
 * Stock SINTÉTICO para desarrollo y demos sin token de Siweb360 (fixtures/siweb/demo-stock.json).
 * Imposible en producción (lo impide la creación de dependencias).
 */
export class DemoStockPort implements StockPort {
  readonly tipo = 'demo' as const;
  private readonly datos: Record<string, Omit<LoteStock, 'variantId'>[]>;
  private readonly formatos: Record<string, FraccionesStock['formatos']>;
  constructor(path: string) {
    const { fracciones, ...datos } = JSON.parse(readFileSync(path, 'utf8'));
    this.datos = datos;
    this.formatos = fracciones ?? {};
  }
  async lotes(cn: string): Promise<StockCnResultado> {
    const l = this.datos[cn];
    if (!Array.isArray(l)) return { estado: 'OK', lotes: [], avisos: [] };
    return { estado: 'OK', lotes: l.map((x, i) => ({ ...x, variantId: 900000 + i })), avisos: [] };
  }

  async fracciones(cn: string): Promise<FraccionesCnResultado> {
    const formatos = (this.formatos[cn] ?? []).map((f) => ({
      ...f,
      lotes: f.lotes.map((l) => ({ ...l, variantId: f.variantId })),
    }));
    return { estado: 'OK', formatos, porClasificar: 0, avisos: [] };
  }

  async inventario(): Promise<Inventario> {
    const lineas = Object.entries(this.datos)
      .filter(([, l]) => Array.isArray(l))
      .flatMap(([cn, l]) =>
        l.map((x, i) => ({
          variantId: 900000 + i,
          cn,
          nombre: null,
          lote: x.lote,
          caducidad: x.caducidad,
          unidades: x.disponible,
        })),
      );
    return { lineas, omitidos: 0 };
  }
}
