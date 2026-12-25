import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import { appendAudit, siwebVarianteFormato, siwebVariantMap, type Db } from '@mmx/db';
import {
  clasificarProducto,
  normalizarCn,
  nombreCumpleConvencion,
  skuCumpleConvencion,
  varianteCoincideCn,
  extraerCn,
} from '@mmx/domain';
import { DomainError, normalizeText } from '@mmx/shared';
import type { SiwebClient } from './client';
import type { IndiceCatalogo } from './indice';
import type { Variant } from './schemas';

export type ResultadoResolucion =
  | { estado: 'MAPEADO'; variantes: { variantId: number; sku: string | null; metodo: string }[] }
  | { estado: 'ELEGIR'; candidatos: Variant[]; motivo: 'VARIAS_POR_CN' }
  | {
      estado: 'NO_ENCONTRADO';
      candidatos: (Variant & { similitud: number })[];
      /** No hay producto de caja, pero sí de fracción: son 0 cajas, no un medicamento sin relacionar (specs/031). */
      soloFracciones?: true;
    };

export type FormatoGuardado = typeof siwebVarianteFormato.$inferSelect;

/** Producto de un código nacional; `tipo` null = no se sabe si es la caja o una fracción. */
export interface ProductoCn {
  variantId: number;
  sku: string | null;
  nombre: string | null;
  tipo: 'caja' | 'fraccion' | null;
  formato: string | null;
  contenido: number | null;
}

/** Productos de fracción de un código nacional. */
export interface FraccionesCn {
  fracciones: FormatoGuardado[];
  porClasificar: number;
  /** false: ni catálogo disponible ni fracciones guardadas, así que no se sabe si las hay. */
  comprobado: boolean;
}

export const atributoDe = (v: Pick<Variant, 'attributes'>): string | null => {
  const a = v.attributes?.variant;
  return typeof a === 'string' ? a : null;
};

/** EAN/GTIN con 14 cifras, para comparar el GTIN-14 del escáner con el EAN-13 de Siweb360. Null si no es numérico. */
const gtin14 = (c: string): string | null => {
  const x = c.trim();
  return /^\d{8,14}$/.test(x) ? x.padStart(14, '0') : null;
};
/** Código tal como se busca y se envía a Siweb360: el EAN-13 de un GTIN-14 que empieza por 0. */
export const eanDeGtin = (gtin: string): string =>
  gtin.length === 14 && gtin.startsWith('0') ? gtin.slice(1) : gtin;

/** Códigos de barras de la variante (el principal y los demás). */
export const codigosDe = (v: Variant): string[] => [...(v.barcodes ?? []), ...(v.barcode ? [v.barcode] : [])];

/** IVA del producto en Siweb360: el de compra y, si no lo tiene, el de venta (solo en `GET variants/{id}`). */
export const ivaDeVariante = (v: Variant): number | null => v.cost_tax_rate ?? v.price_tax_rate ?? null;

export type ResultadoEan =
  { estado: 'UNICA'; variante: Variant } | { estado: 'NINGUNA' } | { estado: 'VARIAS'; variantes: Variant[] };

/** Similitud simple por términos (para ordenar candidatos por nombre). */
export function similitudNombre(a: string, b: string): number {
  const ta = new Set(
    normalizeText(a)
      .split(' ')
      .filter((w) => w.length > 2),
  );
  const tb = new Set(
    normalizeText(b)
      .split(' ')
      .filter((w) => w.length > 2),
  );
  if (!ta.size || !tb.size) return 0;
  let c = 0;
  for (const w of ta) if (tb.has(w)) c++;
  return c / Math.max(ta.size, tb.size);
}

/**
 * Resolución CN → variante(s) de Siweb360 (SPEC §5.2.2):
 *  1. mapeo verificado en `siweb_variant_map`;
 *  2. índice del catálogo (o búsqueda `CN{cn}` y `{cn}`) filtrando por SKU o nombre (patrón o «CN 584187.8»): una → mapeo automático; varias → elegir;
 *     Las fracciones se apartan antes: se guardan en `siweb_variante_formato` y nunca cuentan como caja (specs/031);
 *  3. sin coincidencia: hasta 5 candidatos por nombre del medicamento y laboratorio.
 */
export class VariantResolver {
  constructor(
    private readonly db: Db,
    private readonly client: SiwebClient,
    private readonly patron: string,
    private readonly indice: IndiceCatalogo | null = null,
  ) {}

  async mapeos(cn: string) {
    return this.db
      .select()
      .from(siwebVariantMap)
      .where(eq(siwebVariantMap.cn, normalizarCn(cn)));
  }

  async resolver(
    cn: string,
    medicamento: { nombre: string; labtitular: string | null } | null,
  ): Promise<ResultadoResolucion> {
    const c = normalizarCn(cn);
    // El prescrito se revisa aunque ya esté relacionado: su relación puede ser de antes de distinguir fracciones.
    if (medicamento) await this.fracciones(c);
    const existentes = await this.db
      .select()
      .from(siwebVariantMap)
      .where(and(eq(siwebVariantMap.cn, c), isNotNull(siwebVariantMap.verificadoAt)));
    if (existentes.length) {
      return {
        estado: 'MAPEADO',
        variantes: existentes.map((m) => ({ variantId: m.variantId, sku: m.sku, metodo: m.metodo })),
      };
    }
    // Primero el índice del catálogo (sin llamadas). Si no está disponible, o no encuentra el CN del medicamento
    // prescrito (puede ser un producto recién creado), búsqueda directa: `CN{cn}` (convención) y el CN solo, para
    // encontrar también nombres como «… CN 584187.8». Los equivalentes (sin `medicamento`) solo usan el índice.
    let porCn = await this.buscarPorCn(c, medicamento !== null);
    const productos = await this.clasificar(c, porCn);
    porCn = productos.cajas;
    if (porCn.length === 1) {
      const v = porCn[0]!;
      const metodo = extraerCn(v.sku ?? null, this.patron, true) === c ? 'auto_sku' : 'auto_nombre';
      await this.guardar(c, v, metodo, 'sistema');
      return { estado: 'MAPEADO', variantes: [{ variantId: v.id, sku: v.sku ?? null, metodo }] };
    }
    if (porCn.length > 1) return { estado: 'ELEGIR', candidatos: porCn, motivo: 'VARIAS_POR_CN' };
    if (productos.fracciones.length) return { estado: 'NO_ENCONTRADO', candidatos: [], soloFracciones: true };
    if (!medicamento) return { estado: 'NO_ENCONTRADO', candidatos: [] };
    const termino = medicamento.nombre.split(/\s+/).slice(0, 2).join(' ');
    const porNombre = await this.client.variants({ search: termino });
    const objetivo = `${medicamento.nombre} ${medicamento.labtitular ?? ''}`;
    const candidatos = porNombre
      .map((v) => ({
        ...v,
        similitud: similitudNombre(objetivo, `${v.product_name ?? ''} ${v.name ?? ''} ${v.sku ?? ''}`),
      }))
      .filter((v) => v.similitud > 0)
      .sort((a, b) => b.similitud - a.similitud)
      .slice(0, 5);
    return { estado: 'NO_ENCONTRADO', candidatos };
  }

  private async buscarPorCn(cn: string, directaSiVacio: boolean): Promise<Variant[]> {
    const enCatalogo = (await this.indice?.porCn(cn)) ?? null;
    if (enCatalogo && (enCatalogo.length || !directaSiVacio)) return enCatalogo;
    const vistas = new Map<number, Variant>();
    for (const search of [`CN${cn}`, cn])
      for (const v of await this.client.variants({ search })) vistas.set(v.id, v);
    return [...vistas.values()];
  }

  /**
   * Separa los productos de un código nacional en cajas, fracciones y dudosos. Guarda las fracciones y retira de
   * `siweb_variant_map` las que se guardaron como caja. Lo que clasificó una persona no se cambia.
   */
  private async clasificar(cn: string, encontrados: Variant[]) {
    const productos = encontrados.filter((v) =>
      varianteCoincideCn(
        { sku: v.sku ?? null, name: v.name ?? null, productName: v.product_name ?? null },
        cn,
        this.patron,
      ),
    );
    const cajas: Variant[] = [];
    const fracciones: FormatoGuardado[] = [];
    let porClasificar = 0;
    if (!productos.length) return { cajas, fracciones, porClasificar };
    const ids = productos.map((v) => v.id);
    const guardados = new Map(
      (
        await this.db.select().from(siwebVarianteFormato).where(inArray(siwebVarianteFormato.variantId, ids))
      ).map((g) => [g.variantId, g]),
    );
    const comoCaja = new Map(
      (
        await this.db
          .select({ variantId: siwebVariantMap.variantId, metodo: siwebVariantMap.metodo })
          .from(siwebVariantMap)
          .where(inArray(siwebVariantMap.variantId, ids))
      ).map((m) => [m.variantId, m.metodo]),
    );
    const skus = productos.map((v) => v.sku ?? null);
    for (const v of productos) {
      const previo = guardados.get(v.id);
      if (previo?.metodo === 'manual') {
        // Asignado a otro medicamento, aunque su SKU o su nombre lleve este código.
        if (previo.cn !== cn) continue;
        // El nombre identifica sus ventas en los tickets: se mantiene al día.
        const actual = { sku: v.sku ?? null, nombre: v.name ?? null };
        if (previo.sku !== actual.sku || previo.nombre !== actual.nombre)
          await this.db
            .update(siwebVarianteFormato)
            .set({ ...actual, updatedAt: new Date() })
            .where(eq(siwebVarianteFormato.id, previo.id));
        if (previo.tipo === 'caja') cajas.push(v);
        else fracciones.push({ ...previo, ...actual });
        continue;
      }
      const p = clasificarProducto(
        { sku: v.sku ?? null, nombre: v.name ?? null, atributo: atributoDe(v) },
        skus,
      );
      if (p.tipo !== 'fraccion') {
        // Le han cambiado el nombre en Siweb360: ya no es la fracción que se guardó.
        if (previo)
          await this.db.transaction(async (tx) => {
            const quitadas = await tx
              .delete(siwebVarianteFormato)
              .where(and(eq(siwebVarianteFormato.id, previo.id), eq(siwebVarianteFormato.metodo, 'auto')))
              .returning({ id: siwebVarianteFormato.id });
            // Una persona lo ha clasificado entre la lectura y este borrado: vale lo suyo.
            if (!quitadas.length) return;
            await appendAudit(tx, {
              actor: 'sistema',
              accion: 'siweb_formato_retirado',
              entidad: 'siweb_variante_formato',
              entidadId: String(v.id),
              antes: {
                cn: previo.cn,
                tipo: previo.tipo,
                formato: previo.formato,
                contenido: previo.contenido,
              },
            });
          });
        // Lo dudoso que una persona ya relacionó como caja, lo es.
        if (p.tipo === 'caja' || comoCaja.get(v.id) === 'manual') cajas.push(v);
        else {
          porClasificar++;
          // Se relacionó sola antes de saberse que había más productos: no se usa hasta que lo diga una persona.
          if (comoCaja.has(v.id))
            await this.db.transaction(async (tx) => {
              const quitadas = await tx
                .delete(siwebVariantMap)
                .where(and(eq(siwebVariantMap.variantId, v.id), ne(siwebVariantMap.metodo, 'manual')))
                .returning({ cn: siwebVariantMap.cn, metodo: siwebVariantMap.metodo });
              if (quitadas.length)
                await appendAudit(tx, {
                  actor: 'sistema',
                  accion: 'siweb_relacion_dudosa_retirada',
                  entidad: 'siweb_variant_map',
                  entidadId: String(v.id),
                  antes: { relacionesComoCaja: quitadas },
                });
            });
        }
        continue;
      }
      const datos = {
        cn,
        variantId: v.id,
        productId: v.product_id ?? null,
        sku: v.sku ?? null,
        nombre: v.name ?? null,
        tipo: 'fraccion' as const,
        formato: p.formato,
        contenido: p.contenido,
      };
      const igual =
        previo &&
        !comoCaja.has(v.id) &&
        (Object.keys(datos) as (keyof typeof datos)[]).every((k) => previo[k] === datos[k]);
      if (igual) {
        fracciones.push(previo);
        continue;
      }
      const guardado = await this.db.transaction(async (tx) => {
        const valores = {
          ...datos,
          metodo: 'auto' as const,
          verificadoPor: 'sistema',
          verificadoAt: new Date(),
          updatedAt: new Date(),
        };
        const [g] = await tx
          .insert(siwebVarianteFormato)
          .values(valores)
          .onConflictDoUpdate({
            target: siwebVarianteFormato.variantId,
            set: valores,
            // Si una persona lo clasifica entre la lectura y esta escritura, vale lo suyo.
            setWhere: eq(siwebVarianteFormato.metodo, 'auto'),
          })
          .returning();
        if (!g) return null;
        const quitadas = await tx
          .delete(siwebVariantMap)
          .where(eq(siwebVariantMap.variantId, v.id))
          .returning({ cn: siwebVariantMap.cn, metodo: siwebVariantMap.metodo });
        await appendAudit(tx, {
          actor: 'sistema',
          accion: quitadas.length ? 'siweb_fraccion_separada' : 'siweb_formato_guardado',
          entidad: 'siweb_variante_formato',
          entidadId: String(v.id),
          antes: quitadas.length ? { relacionesComoCaja: quitadas } : null,
          despues: {
            cn,
            sku: datos.sku,
            tipo: datos.tipo,
            formato: datos.formato,
            contenido: datos.contenido,
          },
        });
        return g;
      });
      if (guardado) fracciones.push(guardado);
    }
    return { cajas, fracciones, porClasificar };
  }

  /** Productos de fracción de un código nacional, según el catálogo o, si no está disponible, lo guardado. */
  async fracciones(cn: string): Promise<FraccionesCn> {
    const c = normalizarCn(cn);
    const enCatalogo = (await this.indice?.porCn(c)) ?? null;
    if (enCatalogo) {
      const { fracciones, porClasificar } = await this.clasificar(c, enCatalogo);
      // Las que indicó una persona cuentan aunque su SKU no lleve el código nacional.
      const vistas = new Set(fracciones.map((f) => f.variantId));
      const aMano = (await this.formatos(c)).filter(
        (f) => f.tipo === 'fraccion' && f.metodo === 'manual' && !vistas.has(f.variantId),
      );
      return { fracciones: [...fracciones, ...aMano], porClasificar, comprobado: true };
    }
    const fracciones = (await this.formatos(c)).filter((f) => f.tipo === 'fraccion');
    return { fracciones, porClasificar: 0, comprobado: fracciones.length > 0 };
  }

  private formatos(cn: string) {
    return this.db.select().from(siwebVarianteFormato).where(eq(siwebVarianteFormato.cn, cn));
  }

  /** Todos los productos de un código nacional con su tipo, guardado o propuesto (specs/031, historia 3). */
  async productos(cn: string): Promise<ProductoCn[]> {
    const c = normalizarCn(cn);
    const encontrados = await this.buscarPorCn(c, true);
    const { cajas, fracciones } = await this.clasificar(c, encontrados);
    const guardadas = new Map([...(await this.formatos(c)), ...fracciones].map((f) => [f.variantId, f]));
    const esCaja = new Set(cajas.map((v) => v.id));
    const lista = new Map<number, ProductoCn>();
    for (const v of encontrados)
      if (
        varianteCoincideCn(
          { sku: v.sku ?? null, name: v.name ?? null, productName: v.product_name ?? null },
          c,
          this.patron,
        )
      )
        lista.set(v.id, {
          variantId: v.id,
          sku: v.sku ?? null,
          nombre: v.name ?? null,
          tipo: esCaja.has(v.id) ? 'caja' : null,
          formato: null,
          contenido: null,
        });
    for (const m of await this.mapeos(c))
      if (!lista.has(m.variantId))
        lista.set(m.variantId, {
          variantId: m.variantId,
          sku: m.sku,
          nombre: null,
          tipo: 'caja',
          formato: null,
          contenido: null,
        });
    for (const g of guardadas.values())
      lista.set(g.variantId, {
        variantId: g.variantId,
        sku: g.sku,
        nombre: g.nombre,
        tipo: g.tipo,
        formato: g.formato,
        contenido: g.contenido,
      });
    return [...lista.values()];
  }

  /** Una persona indica si un producto es la caja o una fracción: lo mueve entre las dos tablas, con su auditoría. */
  async indicarTipo(
    cn: string,
    v: Variant,
    datos: { tipo: 'caja' } | { tipo: 'fraccion'; formato: string; contenido: number | null },
    actor: string,
  ): Promise<void> {
    const c = normalizarCn(cn);
    const ahora = new Date();
    const comun = { cn: c, productId: v.product_id ?? null, sku: v.sku ?? null };
    const quien = { metodo: 'manual' as const, verificadoPor: actor, verificadoAt: ahora };
    const formato = {
      ...comun,
      ...quien,
      nombre: v.name ?? null,
      tipo: datos.tipo,
      formato: datos.tipo === 'fraccion' ? datos.formato : null,
      contenido: datos.tipo === 'fraccion' ? datos.contenido : null,
    };
    await this.db.transaction(async (tx) => {
      const [previo] = await tx
        .select()
        .from(siwebVarianteFormato)
        .where(eq(siwebVarianteFormato.variantId, v.id));
      const relaciones = await tx
        .select({ cn: siwebVariantMap.cn, metodo: siwebVariantMap.metodo })
        .from(siwebVariantMap)
        .where(eq(siwebVariantMap.variantId, v.id));
      await tx
        .insert(siwebVarianteFormato)
        .values({ variantId: v.id, ...formato })
        .onConflictDoUpdate({
          target: siwebVarianteFormato.variantId,
          set: { ...formato, updatedAt: ahora },
        });
      if (datos.tipo === 'fraccion')
        await tx.delete(siwebVariantMap).where(eq(siwebVariantMap.variantId, v.id));
      else {
        // Lo que se relacionó solo con otro código nacional deja de valer.
        await tx
          .delete(siwebVariantMap)
          .where(
            and(
              eq(siwebVariantMap.variantId, v.id),
              ne(siwebVariantMap.cn, c),
              ne(siwebVariantMap.metodo, 'manual'),
            ),
          );
        await tx
          .insert(siwebVariantMap)
          .values({ variantId: v.id, ...comun, ...quien })
          .onConflictDoUpdate({
            target: [siwebVariantMap.cn, siwebVariantMap.variantId],
            set: { sku: comun.sku, ...quien },
          });
      }
      await appendAudit(tx, {
        actor,
        accion: 'siweb_formato_manual',
        entidad: 'siweb_variante_formato',
        entidadId: String(v.id),
        antes: {
          relacionesComoCaja: relaciones,
          cn: previo?.cn ?? null,
          tipo: previo?.tipo ?? (relaciones.length ? 'caja' : null),
          formato: previo?.formato ?? null,
          contenido: previo?.contenido ?? null,
        },
        despues: {
          cn: c,
          sku: formato.sku,
          tipo: formato.tipo,
          formato: formato.formato,
          contenido: formato.contenido,
        },
      });
    });
  }

  /** Repasa con el catálogo todos los códigos nacionales relacionados (cada noche). Se puede repetir sin efecto. */
  async revisarFracciones(): Promise<{ revisados: number; fracciones: number; porClasificar: number }> {
    const cns = await this.db.selectDistinct({ cn: siwebVariantMap.cn }).from(siwebVariantMap);
    const total = { revisados: 0, fracciones: 0, porClasificar: 0 };
    for (const { cn } of cns) {
      const enCatalogo = (await this.indice?.porCn(cn)) ?? null;
      if (!enCatalogo) throw new Error('Catálogo de Siweb360 no disponible');
      const r = await this.clasificar(cn, enCatalogo);
      total.revisados++;
      total.fracciones += r.fracciones.length;
      total.porClasificar += r.porClasificar;
    }
    return total;
  }

  /** Guarda un mapeo (automático o manual). Un CN puede tener varias variantes; las fracciones no se admiten. */
  async guardar(
    cn: string,
    v: Pick<Variant, 'id' | 'product_id' | 'sku' | 'name' | 'attributes'>,
    metodo: 'auto_sku' | 'auto_nombre' | 'manual',
    actor: string,
  ) {
    const [formato] = await this.db
      .select()
      .from(siwebVarianteFormato)
      .where(eq(siwebVarianteFormato.variantId, v.id));
    const tipo =
      formato?.metodo === 'manual'
        ? formato.tipo
        : clasificarProducto({ sku: v.sku ?? null, nombre: v.name ?? null, atributo: atributoDe(v) }, [])
            .tipo;
    if (tipo === 'fraccion')
      throw new DomainError(
        'VALIDACION',
        `«${v.sku ?? v.name ?? v.id}» es una fracción, no el envase completo. Elige el producto de la caja.`,
        { campo: 'sku' },
      );
    await this.db
      .insert(siwebVariantMap)
      .values({
        cn: normalizarCn(cn),
        variantId: v.id,
        productId: v.product_id ?? null,
        sku: v.sku ?? null,
        metodo,
        verificadoPor: actor,
        verificadoAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [siwebVariantMap.cn, siwebVariantMap.variantId],
        set: { sku: v.sku ?? null, metodo, verificadoPor: actor, verificadoAt: new Date() },
      });
  }

  /** Producto con ese código de barras exacto (`search` de Siweb360 es parcial y mira también el SKU y el nombre). */
  async buscarPorEan(gtin: string): Promise<ResultadoEan> {
    const buscado = gtin14(gtin);
    if (!buscado) return { estado: 'NINGUNA' };
    const variantes = (await this.client.variants({ search: eanDeGtin(gtin) })).filter((v) =>
      codigosDe(v).some((c) => gtin14(c) === buscado),
    );
    const [v] = variantes;
    if (!v) return { estado: 'NINGUNA' };
    return variantes.length === 1 ? { estado: 'UNICA', variante: v } : { estado: 'VARIAS', variantes };
  }

  /** Producto con ese SKU exacto (sin distinguir mayúsculas), o null. */
  async buscarPorSku(sku: string): Promise<Variant | null> {
    const s = sku.trim().toUpperCase();
    return (
      (await this.client.variants({ search: sku.trim() })).find((x) => (x.sku ?? '').toUpperCase() === s) ??
      null
    );
  }

  /** Producto por su identificador o por su SKU, que ha de existir en Siweb360 con ese valor exacto. */
  async variante(ref: { variantId: number } | { sku: string }): Promise<Variant> {
    if ('variantId' in ref) return this.client.variant(ref.variantId);
    const v = await this.buscarPorSku(ref.sku);
    if (!v)
      throw new DomainError(
        'NO_ENCONTRADO',
        `No existe ningún producto con el SKU «${ref.sku.trim()}» en Siweb360. Revisa que esté bien escrito.`,
      );
    return v;
  }

  /** Mapeo manual por SKU: se valida que existe en Siweb360 con ese valor exacto. */
  async mapearPorSku(
    cn: string,
    sku: string,
    actor: string,
  ): Promise<{ variante: Variant; cumpleConvencion: boolean }> {
    const v = await this.variante({ sku });
    await this.guardar(cn, v, 'manual', actor);
    return { variante: v, cumpleConvencion: this.cumpleConvencion(cn, v) };
  }

  async mapearVariante(
    cn: string,
    variantId: number,
    actor: string,
  ): Promise<{ variante: Variant; cumpleConvencion: boolean }> {
    const v = await this.client.variant(variantId);
    await this.guardar(cn, v, 'manual', actor);
    return { variante: v, cumpleConvencion: this.cumpleConvencion(cn, v) };
  }

  /** ¿SKU y nombre siguen la convención? Si no, la UI pregunta si actualizar (tarea "renombrar"). */
  cumpleConvencion(cn: string, v: Pick<Variant, 'sku' | 'name' | 'product_name'>): boolean {
    return (
      skuCumpleConvencion(v.sku ?? '', cn, this.patron) &&
      (nombreCumpleConvencion(v.product_name ?? '', cn, this.patron) ||
        nombreCumpleConvencion(v.name ?? '', cn, this.patron))
    );
  }
}
