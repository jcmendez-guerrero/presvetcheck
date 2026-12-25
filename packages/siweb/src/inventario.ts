import { eq, isNotNull } from 'drizzle-orm';
import { siwebVarianteFormato, siwebVariantMap, type Db } from '@mmx/db';
import { clasificarProducto, extraerCn } from '@mmx/domain';
import { claveLote } from '@mmx/shared';
import type { SiwebClient } from './client';
import { atributoDe } from './mapeo';
import { leerNivel, type Variant } from './schemas';

/** Existencias de un lote en el almacén de medicamentos (specs/030, R6). */
export interface LineaInventario {
  variantId: number;
  /** Nulo si el producto no está relacionado con ningún medicamento. */
  cn: string | null;
  nombre: string | null;
  lote: string | null;
  caducidad: string | null;
  /** En mano, reservadas incluidas. Nulo si el stock es ilimitado. */
  unidades: number | null;
}
export interface Inventario {
  lineas: LineaInventario[];
  /** Productos ilimitados sin relacionar que se dejan fuera. */
  omitidos: number;
}

/** Siweb360 puede devolver «0000-00-00»: eso es no tener caducidad. */
const fechaValida = (f: string | null) =>
  f && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(f) && new Date(`${f}T00:00:00Z`).toJSON()?.slice(0, 10) === f
    ? f
    : null;

/**
 * Inventario completo del almacén, por medicamento, lote y caducidad. Solo lectura. A diferencia de `StockService`, enseña
 * también los lotes negativos, sin lote o sin caducidad. Deja fuera los productos de fracción (specs/031): su caja ya contó
 * entera al abrirla. Cualquier fallo se propaga: nunca devuelve una lista parcial.
 */
export async function leerInventario(o: {
  db: Db;
  client: Pick<SiwebClient, 'variants' | 'variant'>;
  almacenId: () => Promise<number>;
  patronCn: string;
}): Promise<Inventario> {
  const almacen = await o.almacenId();
  const mapeos = await o.db
    .select({ variantId: siwebVariantMap.variantId, cn: siwebVariantMap.cn })
    .from(siwebVariantMap)
    .where(isNotNull(siwebVariantMap.verificadoAt))
    .orderBy(siwebVariantMap.cn);
  const relacion = new Map(mapeos.map((m) => [m.variantId, m.cn]));
  const cnDe = (v: Variant) =>
    relacion.get(v.id) ??
    extraerCn(v.sku, o.patronCn, true) ??
    extraerCn(v.name, o.patronCn, false) ??
    extraerCn(v.product_name, o.patronCn, false);

  const tipoManual = new Map(
    (
      await o.db
        .select({ variantId: siwebVarianteFormato.variantId, tipo: siwebVarianteFormato.tipo })
        .from(siwebVarianteFormato)
        .where(eq(siwebVarianteFormato.metodo, 'manual'))
    ).map((f) => [f.variantId, f.tipo]),
  );
  const esFraccion = (v: Variant) =>
    (tipoManual.get(v.id) ??
      clasificarProducto({ sku: v.sku ?? null, nombre: v.name ?? null, atributo: atributoDe(v) }, [])
        .tipo) === 'fraccion';

  // Por id: si el catálogo cambia mientras se lee, un producto puede salir en dos páginas.
  const variantes = new Map(
    (await o.client.variants({ warehouse_id: almacen }, true)).map((v) => [v.id, v] as const),
  );
  const lineas = new Map<string, LineaInventario>();
  let omitidos = 0;
  for (const v of variantes.values()) {
    if (esFraccion(v)) continue;
    const cn = cnDe(v);
    const base = { variantId: v.id, cn, nombre: v.product_name?.trim() || v.name?.trim() || v.sku || null };
    if (!cn && v.is_infinite_stock) {
      omitidos++;
      continue;
    }
    if (!cn && v.total_on_hand === 0) continue;
    const anadir = (lote: string | null, caducidad: string | null, unidades: number | null) => {
      const clave = `${v.id}|${claveLote(lote ?? '')}|${caducidad ?? ''}`;
      const previa = lineas.get(clave);
      if (previa) previa.unidades = (previa.unidades ?? 0) + (unidades ?? 0);
      else lineas.set(clave, { ...base, lote, caducidad, unidades });
    };
    const detalle = v.is_infinite_stock ? v : await o.client.variant(v.id);
    if (detalle.is_infinite_stock) {
      if (cn) anadir(null, null, null);
      else omitidos++;
      continue;
    }
    if (!detalle.stock_levels) throw new Error(`Siweb360 no devuelve el desglose de la variante ${v.id}`);
    // Stock sin desglose por lote: se enseña para que alguien lo revise.
    if (!detalle.stock_levels.length && v.total_on_hand) anadir(null, null, v.total_on_hand);
    for (const nivel of detalle.stock_levels) {
      if (nivel.warehouse_id !== almacen) continue;
      if (nivel.on_hand === null || !Number.isInteger(nivel.on_hand))
        throw new Error(`Siweb360 devuelve unidades no válidas en la variante ${v.id}`);
      const { lote, caducidad } = leerNivel(nivel);
      anadir(lote, fechaValida(caducidad), nivel.on_hand);
    }
  }
  return { lineas: [...lineas.values()].filter((l) => l.unidades !== 0), omitidos };
}
