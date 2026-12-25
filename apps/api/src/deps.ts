import type { CimavetRepository } from '@mmx/cimavet';
import type { ColumnCipher, Db } from '@mmx/db';
import type { Clock, PoliticaSeveridad, RecipeExtractor } from '@mmx/domain';
import { hoy } from '@mmx/domain';
import type { AppConfig, ContextoLineaDto, RulesBundle } from '@mmx/shared';
import type { LoadedRuleFile } from '@mmx/shared/node';
import type {
  BandejaSiweb,
  ContactosService,
  Inventario,
  OutboxService,
  SalesMovementsSource,
  SiwebCatalogWriter,
  SiwebClient,
  VariantResolver,
} from '@mmx/siweb';
import type { BlobStore } from '@mmx/reports';
import type { StockPort } from './puertos/stock';
import type { LectorDocumentosProveedor } from '@mmx/extraction';
import type { AssistantModel, FuentesReferencia, ToolRegistry } from '@mmx/assistant';
import type { Mailer } from '@mmx/reports';

/** Dependencias de la API (inyectadas: los tests usan PGlite, stock de demo y extractor falso). */
export interface AppDeps {
  config: AppConfig;
  db: Db;
  clock: Clock;
  rules: { bundle: RulesBundle; files: LoadedRuleFile[] };
  cimavet: CimavetRepository;
  /** Verificación en vivo contra CIMAVet (null si no hay cliente: se usa la caché). */
  verificarEnVivo: ((nregistro: string, limite: AbortSignal) => Promise<{ cacheDesde: Date | null }>) | null;
  stock: StockPort;
  /** Existencias de todo el almacén, para confirmarlas en el informe anual (specs/030). Solo lectura. */
  inventario: () => Promise<Inventario>;
  /** Integración con Siweb360 (null si no hay token: modo demo). */
  siweb: {
    client?: SiwebClient;
    resolver: VariantResolver;
    bandeja: BandejaSiweb;
    catalogo: SiwebCatalogWriter;
    outbox: OutboxService;
    stockActual: (variantId: number) => Promise<unknown>;
    /** Proveedores dados de alta en Siweb360, para proponer el distribuidor. */
    proveedores: (limite: number) => Promise<{ id: number; nombre: string }[]>;
    /** Veterinarios y clínicas como proveedores (specs/027). */
    contactos?: ContactosService;
  } | null;
  /**
   * Movimientos de venta (tickets del TPV) para conciliar las salidas: Siweb360, tickets simulados en la demo
   * (`DemoSalesMovementsSource`, nunca en producción) o sin configurar.
   */
  ventas: SalesMovementsSource;
  extractor: RecipeExtractor;
  /** Lectura de albaranes y facturas de proveedor (null si Document Intelligence no está configurado). */
  lectorAlbaranes: LectorDocumentosProveedor | null;
  blob: BlobStore;
  cipher: ColumnCipher;
  /** Teléfono que figura en el resguardo para el tutor. */
  telefonoFarmacia: string;
  nombreFarmacia: string;
  asistente: AsistenteDeps;
}

/** Asistente de consultas (specs/002-prescription-chat-assistant). */
export interface AsistenteDeps {
  /** null con ASSISTANT=off: no hay asistente. */
  modelo: AssistantModel | null;
  herramientas: ToolRegistry;
  /** Guía de la receta y Ayuda, para abrir lo que se cita. */
  fuentes: FuentesReferencia | null;
  /** Aviso del 80 % a administración (null: solo queda constancia en Administración). */
  mailer: Mailer | null;
  /** Valores del titular y del veterinario de una línea que no pueden llegar al modelo ni a los registros (en memoria). */
  conocidosLinea?: (recetaLineaId: string) => Promise<string[]>;
  /** La línea existe y está evaluada (si no, RECETA_LINEA_NO_ENCONTRADA). */
  existeLinea?: (recetaLineaId: string) => Promise<boolean>;
  /** Contexto sin datos personales de una línea evaluada (para abrir lo que cita el asistente). */
  cargarLinea?: (recetaLineaId: string) => Promise<ContextoLineaDto | null>;
}

export function politica(d: Pick<AppDeps, 'config' | 'rules'>): PoliticaSeveridad {
  return {
    rules: d.rules.bundle.recetaCampos,
    productValidityHardBlock: d.config.PRODUCT_VALIDITY_HARD_BLOCK,
    psychotropicAllowForce: d.config.PSYCHOTROPIC_ALLOW_FORCE,
  };
}

export const hoyDe = (d: Pick<AppDeps, 'clock'>) => hoy(d.clock);
export const ahoraDe = (d: Pick<AppDeps, 'clock'>) => new Date(d.clock.now().epochMilliseconds);
