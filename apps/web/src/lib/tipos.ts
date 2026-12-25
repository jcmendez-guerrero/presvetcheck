import type { EstadoLinea } from '@mmx/shared';
import type { Motivo } from './textos';

export interface Lote {
  lote: string;
  caducidad: string | null;
  disponible: number;
  ubicacion?: string | null;
}
export interface Fefo {
  recomendado: Lote | null;
  reparto: { lote: string; unidades: number; caducidad: string | null }[];
  alternativaQueCubre: Lote | null;
  avisos: { code: string; params: Record<string, string | number> }[];
}
export interface Sustituto {
  cn: string;
  nombre: string;
  labtitular: string | null;
  modo: 'PRE' | 'POST';
  disponible: number;
  caducidadFefo: string | null;
  envases: number;
  nota: string | null;
  origen: string;
  equivalencia: { indicacion: string };
  psum?: boolean | null;
}
export interface Evidencias {
  forzable: boolean;
  forzado: boolean;
  psicotropo: boolean;
  cn: string | null;
  lotes?: Fefo;
  alternativaFormato?: {
    cn: string;
    nombre: string;
    envases: number;
    nota: string | null;
    lotes: Fefo;
    formato: { tipo: string; avisos: string[] };
  };
  sustitutos: Sustituto[];
  descartados: { cn: string; nombre: string; motivos: string[] }[];
  sustitucionBloqueada: string[];
  pedido?: {
    cn: string;
    nombre: string;
    labtitular: string | null;
    psum: boolean | null;
    equivalentes: { cn: string; nombre: string; labtitular: string | null; psum?: boolean | null }[];
  };
}
export interface LineaEvaluada {
  orden: number;
  /** Id de la línea guardada; null si aún no se ha guardado. */
  lineaId: string | null;
  /** Estado guardado: una línea `DISPENSADA` ya no se entrega ni se pide. */
  estado: EstadoLinea | null;
  /** Quién marcó que el propietario no lo quiere, y cuándo (specs/032). */
  noQuerida: { porNombre: string; at: string } | null;
  resultado: { decision: string; motivos: Motivo[]; evidencias: Evidencias };
  incidencias: Motivo[];
  opcionesSoloPA: { cn: string; nombre: string; labtitular: string | null; enStock: boolean }[] | null;
  fraccion?: {
    texto: string;
    unidades: number | null;
    unidad: string | null;
    prescritas: number | null;
  } | null;
}
export interface Evaluacion {
  recetaId: string;
  resumen: string | null;
  validez: { efectiva: string } | null;
  incidenciasReceta: Motivo[];
  lineas: LineaEvaluada[];
  reglaVersion: string;
}
