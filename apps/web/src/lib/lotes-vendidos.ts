import { buscarLoteVendido } from '@mmx/domain';
import type { LoteVendido } from '@mmx/shared';
import type { Envase } from '../paginas/dispensacion';

/** Fila para un lote confirmado desde las ventas (specs/021): los envases que faltan, sin pasar de los vendidos. */
export const envaseDesdeLote = (lote: LoteVendido, faltan: number): Envase => ({
  lote: lote.lote,
  caducidad: lote.caducidad,
  unidades: Math.max(1, Math.min(faltan, lote.unidades)),
  gtin: null,
  cnEscaneado: null,
  serie: null,
  metodoCaptura: 'ventas_dia',
});

/**
 * Envases que se envían: solo consta como confirmado desde las ventas lo que sigue coincidiendo con ellas. Un lote o una
 * caducidad cambiados, o los envases por encima de los vendidos, constan como escritos a mano.
 */
export function conMetodoComprobado(envases: Envase[], lotes: LoteVendido[]): Envase[] {
  const usados = new Map<LoteVendido, number>();
  return envases.flatMap((e): Envase[] => {
    if (e.metodoCaptura !== 'ventas_dia') return [e];
    const opcion = buscarLoteVendido(lotes, e);
    const antes = opcion ? (usados.get(opcion) ?? 0) : 0;
    const confirmados = opcion ? Math.min(e.unidades, opcion.unidades - antes) : 0;
    if (opcion) usados.set(opcion, antes + confirmados);
    if (confirmados === e.unidades) return [e];
    if (confirmados === 0) return [{ ...e, metodoCaptura: 'manual' }];
    return [
      { ...e, unidades: confirmados },
      { ...e, unidades: e.unidades - confirmados, serie: null, metodoCaptura: 'manual' },
    ];
  });
}

/** Al cambiar la fecha, el producto o el modo, lo confirmado ya no vale; lo escaneado o escrito se conserva. */
export function sinLotesDeVentas(envases: Envase[]): Envase[] {
  return envases.some((e) => e.metodoCaptura === 'ventas_dia')
    ? envases.filter((e) => e.metodoCaptura !== 'ventas_dia')
    : envases;
}

/**
 * Añade un envase escaneado, escrito o elegido entre los vendidos. Si se superan los pedidos (1 si no se conocen), ocupa el sitio de los confirmados
 * desde las ventas, empezando por el último; lo ya escaneado o escrito no se toca.
 */
export function anadirEnvase(envases: Envase[], nuevo: Envase, pedidos: number | null): Envase[] {
  let sobran = [...envases, nuevo].reduce((a, e) => a + e.unidades, 0) - (pedidos ?? 1);
  const quedan = envases.reduceRight<Envase[]>((resto, e) => {
    if (e.metodoCaptura !== 'ventas_dia' || sobran <= 0) return [e, ...resto];
    const quitar = Math.min(e.unidades, sobran);
    sobran -= quitar;
    return e.unidades > quitar ? [{ ...e, unidades: e.unidades - quitar }, ...resto] : resto;
  }, []);
  return [...quedan, nuevo];
}

/** Lotes ya escritos que no constan en las ventas de ese día. Vacío si no se conoce ningún lote vendido. */
export function lotesNoVendidos(envases: Envase[], lotes: LoteVendido[]): string[] {
  if (!lotes.length) return [];
  // Aquí solo cuenta el lote: una caducidad distinta no lo convierte en otro.
  const sinCaducidad = lotes.map((l) => ({ ...l, caducidad: null }));
  return [
    ...new Set(
      envases.filter((e) => e.lote.trim() && !buscarLoteVendido(sinCaducidad, e)).map((e) => e.lote.trim()),
    ),
  ];
}
