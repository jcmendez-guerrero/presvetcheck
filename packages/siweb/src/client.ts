import type { z } from 'zod';
import { HttpClient, HttpError, type HttpOptions } from '@mmx/shared/node';
import {
  AdjustmentResultSchema,
  BarcodeSchema,
  type Barcode,
  type BarcodeRequest,
  Envelope,
  LotSchema,
  ProductSchema,
  StockSchema,
  TicketSchema,
  VariantSchema,
  WarehouseSchema,
  type AdjustmentRequest,
  type AdjustmentResult,
  type Lot,
  type Product,
  type Stock,
  type Ticket,
  type Variant,
  type Warehouse,
  ContactSchema,
  type Contact,
  VariantPricingResponseSchema,
  type VariantPricingRequest,
  type VariantPricingResponse,
  StockMovementSchema,
  type StockMovement,
  ProveedorProductoSchema,
  ActualizarCosteProveedorRequestSchema,
  ContactDetailSchema,
  type ProveedorProducto,
  type ContactDetail,
  ContactoGuardadoSchema,
  CrearContactoSchema,
  ActualizarContactoSchema,
  type CrearContacto,
  type ActualizarContacto,
} from './schemas';

export class SiwebValidationError extends Error {
  constructor(
    public readonly endpoint: string,
    public readonly issues: string[],
  ) {
    super(`Respuesta de Siweb360 no válida en ${endpoint}: ${issues.join('; ')}`);
    this.name = 'SiwebValidationError';
  }
}

export interface SiwebClientOptions extends Partial<HttpOptions> {
  baseUrl: string;
  /** Token Bearer (Key Vault en Azure; SIWEB_TOKEN solo en local). */
  token: string | (() => Promise<string>);
  pageLimit?: number;
  maxPaginas?: number;
  log?: (mensaje: string) => void;
}

export type FiltrosVariantes = {
  search?: string;
  product_id?: number;
  warehouse_id?: number;
  with_stock?: boolean;
  out_of_stock?: boolean;
  low_stock?: boolean;
  status?: string;
};

/**
 * Cliente de la API de Inventario de Siweb360 (SPEC §5.2.1). Las lecturas se reintentan; las
 * escrituras (`adjustments`, `pricing`) NUNCA se reintentan automáticamente (no hay claves de
 * idempotencia: ADR-08, outbox).
 */
export class SiwebClient {
  private readonly http: HttpClient;
  private readonly base: string;
  private readonly limit: number;
  private readonly maxPaginas: number;

  constructor(private readonly opts: SiwebClientOptions) {
    this.base = opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`;
    this.limit = Math.min(opts.pageLimit ?? 200, 200);
    this.maxPaginas = opts.maxPaginas ?? 100;
    this.http = new HttpClient({
      rps: opts.rps ?? 5,
      timeoutMs: opts.timeoutMs ?? 10_000,
      maxRetries: opts.maxRetries ?? 2,
      baseDelayMs: opts.baseDelayMs ?? 300,
      userAgent: opts.userAgent ?? 'MundoMascotix-Recetas/0.1',
      ...(opts.sleep ? { sleep: opts.sleep } : {}),
      ...(opts.random ? { random: opts.random } : {}),
      ...(opts.now ? { now: opts.now } : {}),
    });
  }

  private async headers(): Promise<Record<string, string>> {
    const token = typeof this.opts.token === 'string' ? this.opts.token : await this.opts.token();
    return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  }

  private url(path: string, params: Record<string, string | number | boolean | undefined> = {}): string {
    const u = new URL(path, this.base);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, String(v));
    return u.toString();
  }

  private parse<S extends z.ZodTypeAny>(schema: S, json: unknown, endpoint: string): z.output<S> {
    const r = Envelope(schema).safeParse(json);
    if (!r.success)
      throw new SiwebValidationError(
        endpoint,
        r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      );
    return (r.data as { data: z.output<S> }).data;
  }

  private async getConMeta<S extends z.ZodTypeAny>(
    schema: S,
    path: string,
    params: Record<string, string | number | boolean | undefined> = {},
  ) {
    const { json } = await this.http.request(this.url(path, params), { headers: await this.headers() });
    const r = Envelope(schema).safeParse(json);
    if (!r.success)
      throw new SiwebValidationError(
        path,
        r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      );
    const d = r.data as {
      data: z.output<S>;
      pagination?: { pages?: number | null } | null;
      total?: unknown;
    };
    return {
      data: d.data,
      paginas: d.pagination?.pages ?? null,
      total: typeof d.total === 'number' ? d.total : null,
    };
  }

  private async get<S extends z.ZodTypeAny>(
    schema: S,
    path: string,
    params: Record<string, string | number | boolean | undefined> = {},
  ) {
    return (await this.getConMeta(schema, path, params)).data;
  }

  /** Recorre páginas (`page`, `limit ≤ 200`) según `pagination.pages`; sin metadatos, hasta una página incompleta. */
  private async paginado<S extends z.ZodTypeAny>(
    schema: S,
    path: string,
    params: Record<string, string | number | boolean | undefined>,
    completo = false,
  ): Promise<z.output<S>[]> {
    const out: z.output<S>[] = [];
    for (let page = 1; page <= this.maxPaginas; page++) {
      const { data, paginas } = await this.getConMeta(schema.array(), path, {
        ...params,
        page,
        limit: this.limit,
      });
      const items = data as z.output<S>[];
      out.push(...items);
      if (paginas !== null ? page >= paginas : items.length < this.limit) return out;
    }
    if (completo) throw new Error(`Siweb360 tiene más de ${this.maxPaginas} páginas en ${path}`);
    return out;
  }

  products(
    f: { search?: string; brand?: string; product_type?: string; category_id?: number } = {},
  ): Promise<Product[]> {
    return this.paginado(ProductSchema, 'inventory/products', f);
  }
  product(id: number) {
    return this.get(ProductSchema, `inventory/products/${id}`);
  }
  /** Con `completo`, falla si hay más páginas de las que se leen en lugar de devolver una lista parcial. */
  variants(f: FiltrosVariantes = {}, completo = false): Promise<Variant[]> {
    return this.paginado(VariantSchema, 'inventory/variants', f, completo);
  }
  /** Variante con desglose de stock por almacén/ubicación/lote (`stock_levels[]`). */
  variant(id: number): Promise<Variant> {
    return this.get(VariantSchema, `inventory/variants/${id}`);
  }
  stock(id: number): Promise<Stock> {
    return this.get(StockSchema, `inventory/variants/${id}/stock`);
  }
  /** Lotes y caducidades; la API los ordena por fecha de creación (no por caducidad). */
  lots(id: number, limit = 200): Promise<Lot[]> {
    return this.get(LotSchema.array(), `inventory/variants/${id}/lots`, { limit });
  }
  lowStock(warehouseId?: number) {
    return this.get(VariantSchema.partial().array(), 'inventory/stock/low', { warehouse_id: warehouseId });
  }
  /** Proveedores dados de alta en Siweb360 (`GET contacts?tipo=Proveedor`), para proponer el distribuidor. */
  async proveedores(search?: string, limit = 200): Promise<Contact[]> {
    const { data, total } = await this.getConMeta(ContactSchema.array(), 'contacts', {
      tipo: 'Proveedor',
      activo: true,
      search,
      limit,
    });
    if (total !== null && total > data.length)
      this.opts.log?.(`AVISO: Siweb360 solo ha devuelto ${data.length} de ${total} proveedores`);
    return data;
  }

  /**
   * Contactos de cualquier tipo por nombre o correo (specs/027; la API no busca por CIF ni por colegiado).
   * `completa` es falso si puede haber más de los devueltos.
   */
  async buscarContactos(
    texto: string,
    limite = 10,
  ): Promise<{ contactos: ContactDetail[]; completa: boolean }> {
    const { data, total } = await this.getConMeta(ContactDetailSchema.array(), 'contacts', {
      search: texto,
      limit: limite,
    });
    return { contactos: data, completa: data.length < limite && (total === null || total <= data.length) };
  }

  /** `POST contacts` (specs/027). Sin reintentos. Devuelve el identificador del contacto creado. */
  async crearContacto(body: CrearContacto): Promise<number> {
    return this.guardarContacto('POST', 'contacts', CrearContactoSchema.parse(body));
  }

  /** `PUT contacts/{id}` (specs/027). Sin reintentos. Solo modifica lo enviado. */
  async actualizarContacto(id: number, body: ActualizarContacto): Promise<number> {
    return this.guardarContacto('PUT', `contacts/${Number(id)}`, ActualizarContactoSchema.parse(body));
  }

  private async guardarContacto(method: 'POST' | 'PUT', path: string, body: object): Promise<number> {
    const { json } = await this.http.request(
      this.url(path),
      { method, headers: await this.headers(), body: JSON.stringify(body) },
      false,
    );
    return this.parse(ContactoGuardadoSchema, json, method === 'POST' ? path : 'contacts/{id}').id;
  }

  warehouses(search?: string): Promise<Warehouse[]> {
    return this.get(WarehouseSchema.array(), 'inventory/warehouses', { search });
  }

  /**
   * `GET tickets` (solo lectura: la app nunca crea, cambia ni borra tickets). Sin paginación: `limit`
   * (por defecto 100 en la API). Si se devuelven `limit` tickets puede haber más: el llamante lo trata
   * como lectura incompleta.
   */
  async tickets(
    f: {
      fecha_desde?: string;
      fecha_hasta?: string;
      estado?: 'Pagado' | 'Pendiente' | 'Cancelado';
      search?: string;
      limit?: number;
    } = {},
  ): Promise<{ tickets: Ticket[]; posiblementeIncompleto: boolean }> {
    const limit = f.limit ?? 1000;
    const tickets = await this.get(TicketSchema.array(), 'tickets', { ...f, limit });
    return { tickets, posiblementeIncompleto: tickets.length >= limit };
  }
  /** Ticket con sus líneas (`items[]`: nombre, cantidad…; sin variante ni lote). */
  ticket(id: number): Promise<Ticket> {
    return this.get(TicketSchema, `tickets/${id}`);
  }

  /** Busca un ticket por su número exacto o busca en observaciones y devuelve el ticket con sus líneas. */
  async ticketPorNumero(numero: string): Promise<Ticket | null> {
    const { tickets } = await this.tickets({ search: numero, limit: 20 });
    const match = tickets.find((t) => t.numero?.toLowerCase() === numero.toLowerCase()) ?? tickets[0];
    if (!match) return null;
    return match.items && match.items.length > 0 ? match : this.ticket(match.id);
  }

  /**
   * `PUT inventory/variants/{id}/pricing`. Actualiza coste y precio de venta de una variante.
   */
  async actualizarPrecios(variantId: number, body: VariantPricingRequest): Promise<VariantPricingResponse> {
    const { json } = await this.http.request(
      this.url(`inventory/variants/${variantId}/pricing`),
      { method: 'PUT', headers: await this.headers(), body: JSON.stringify(body) },
      false,
    );
    return this.parse(VariantPricingResponseSchema, json, `inventory/variants/${variantId}/pricing`);
  }

  /**
   * `POST inventory/variants/{id}/barcodes` (specs/019): añade un código sin tocar los que ya tenía. Sin reintentos.
   * Nunca `PUT …/barcode`, que sustituye el principal.
   */
  async anadirCodigoBarras(variantId: number, body: BarcodeRequest): Promise<Barcode> {
    const path = `inventory/variants/${Number(variantId)}/barcodes`;
    const { json } = await this.http.request(
      this.url(path),
      { method: 'POST', headers: await this.headers(), body: JSON.stringify(body) },
      false,
    );
    return this.parse(BarcodeSchema, json, path);
  }

  /** `GET inventory/products/{id}/suppliers`: proveedores vinculados al producto (común a sus variantes). */
  proveedoresDeProducto(productId: number): Promise<ProveedorProducto[]> {
    return this.get(ProveedorProductoSchema.array(), `inventory/products/${productId}/suppliers`);
  }

  /**
   * `PUT inventory/products/{id}/suppliers/{contact_id}` (specs/016). Fija el coste de compra de un proveedor para un
   * producto (si el proveedor no estaba vinculado, Siweb360 lo vincula). Sin reintentos. Solo envía el coste:
   * nunca `null` (borraría el existente) ni referencia/preferente.
   */
  async actualizarCosteProveedor(
    productId: number,
    contactId: number,
    purchaseCostCents: number,
  ): Promise<ProveedorProducto> {
    const body = ActualizarCosteProveedorRequestSchema.parse({ purchase_cost_cents: purchaseCostCents });
    const path = `inventory/products/${productId}/suppliers/${contactId}`;
    const { json } = await this.http.request(
      this.url(path),
      { method: 'PUT', headers: await this.headers(), body: JSON.stringify(body) },
      false,
    );
    return this.parse(ProveedorProductoSchema, json, path);
  }

  /** `GET contacts/{id}`: el detalle incluye el CIF (la lista no). */
  contacto(id: number): Promise<ContactDetail> {
    // `Number` deja claro (también a CodeQL) que el id no puede cambiar la ruta.
    return this.get(ContactDetailSchema, `contacts/${Number(id)}`);
  }

  /** Proveedores activos cuyo nombre contiene `nombre` (`GET contacts?tipo=Proveedor&search=`), máximo `limite`. */
  buscarProveedoresPorNombre(nombre: string, limite = 10): Promise<Contact[]> {
    return this.get(ContactSchema.array(), 'contacts', {
      tipo: 'Proveedor',
      activo: true,
      search: nombre,
      limit: limite,
    });
  }

  /**
   * `GET inventory/movements`. Consulta el historial de movimientos de inventario de la empresa.
   */
  async movements(
    f: {
      variant_id?: number;
      warehouse_id?: number;
      reason?: string;
      date_from?: string;
      date_to?: string;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<StockMovement[]> {
    return this.paginado(StockMovementSchema, 'inventory/movements', f);
  }

  /**
   * `POST inventory/stock/adjustments`. Sin reintentos. Devuelve 409 si la variante tiene stock
   * ilimitado. Uso permitido: outbox de ENTRADAS y el spike de §12.3; nunca salidas.
   */
  async ajustarStock(
    body: AdjustmentRequest,
  ): Promise<{ result: AdjustmentResult; message: string | null; raw: unknown }> {
    const { json } = await this.http.request(
      this.url('inventory/stock/adjustments'),
      { method: 'POST', headers: await this.headers(), body: JSON.stringify(body) },
      false,
    );
    return {
      result: this.parse(AdjustmentResultSchema, json, 'stock/adjustments'),
      message: (json as { message?: string })?.message ?? null,
      raw: json,
    };
  }
}

export { HttpError };
