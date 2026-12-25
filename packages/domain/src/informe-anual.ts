import {
  TEXTO_MOTIVO,
  claveLote,
  type AvisoInforme,
  type CalculoInformeAnual,
  type LineaInforme,
  type MotivoJustificacion,
} from '@mmx/shared';

/**
 * Informe anual de existencias (specs/030): qué movimiento va a cada cifra. Puro: recibe los movimientos ya leídos de
 * los registros. Reglas en specs/030-annual-stock-report/data-model.md; al cambiarlas se sube la versión.
 */
export const CRITERIOS_INFORME_ANUAL = 1;

export interface MovimientoInforme {
  /** Día en Madrid, según el registro de origen. */
  fecha: string;
  /** Código nacional de seis cifras. */
  cn: string | null;
  lote: string | null;
  /** De una entrada: se propone al confirmar un lote que no está en Siweb360. */
  caducidad?: string | null;
  tipo: 'entrada' | 'salida' | 'baja' | 'anulacion_baja' | 'alta' | 'anulacion_alta';
  /** Envases. */
  unidades: number;
  /** Salida importada con la cantidad en texto («1 caja 20 comprimidos»); manda sobre `unidades`. */
  unidadesTexto?: string | null;
  /** Entrega de parte de una caja; la serie identifica la caja. */
  fraccion?: { serie: string | null } | null;
  /** De una baja o un alta. */
  motivo?: MotivoJustificacion | null;
  /** Retirada de un envase cuya devolución de cliente ya consta: no cuenta otra vez. */
  devueltoPorCliente?: boolean;
  /** De una devolución de cliente; nula si no se indicó. */
  dispensacion?: { fecha: string; anulada: boolean } | null;
}

const NO_CONFORME: Partial<
  Record<MotivoJustificacion, Exclude<keyof CalculoInformeAnual['noConformes'], 'total'>>
> = {
  CADUCADO: 'caducados',
  ROTURA: 'rotos',
  ALERTA_SANITARIA: 'retiradosMercado',
  DEVOLUCION_PROVEEDOR: 'devolucionesProveedor',
  DEVOLUCION_CLIENTE: 'errorDispensacion',
};

const anioDe = (fecha: string) => Number(fecha.slice(0, 4));
const loteDe = (m: MovimientoInforme) => `${m.cn ?? ''}|${claveLote(m.lote ?? '')}`;
const signo = (m: MovimientoInforme) => (m.tipo.startsWith('anulacion_') ? -1 : 1);
const esRevision = (m: MovimientoInforme) => Boolean(m.motivo?.startsWith('REVISION_'));
const suma = (ns: number[]) => ns.reduce((a, n) => a + n, 0);

/** Solo «caja» y «envase» son envases completos: un vial o un sobre es parte de una caja. Sin número, 1. */
const envasesDeTexto = (texto: string) =>
  Number(/(?<![\d.,])(\d+)\s*(?:cajas?|envases?)\b/i.exec(texto)?.[1] ?? 1);

/** Envases que cada movimiento suma a entradas y a salidas. */
function contar(movimientos: MovimientoInforme[]) {
  const cajas = new Set<string>();
  // Por fecha: una caja sale el día de su primera entrega.
  return [...movimientos]
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .map((m) => {
      const n = signo(m) * m.unidades;
      const cuenta = (entradas: number, salidas: number) => ({ m, n, entradas, salidas });
      if (m.tipo === 'entrada') return cuenta(n, 0);
      if (m.tipo === 'salida') {
        if (m.unidadesTexto) return cuenta(0, envasesDeTexto(m.unidadesTexto));
        if (!m.fraccion) return cuenta(0, n);
        if (!m.fraccion.serie) return cuenta(0, 1);
        const caja = `${loteDe(m)}|${m.fraccion.serie}`;
        if (cajas.has(caja)) return cuenta(0, 0);
        cajas.add(caja);
        return cuenta(0, 1);
      }
      if (esRevision(m) || m.devueltoPorCliente) return cuenta(0, 0);
      if (m.motivo === 'DEVOLUCION_CLIENTE') {
        // El envase no vuelve a la venta. Si su dispensación ya cuenta como salida de este año, no se suma otra vez.
        if (!m.dispensacion) return cuenta(0, 0);
        if (m.dispensacion.anulada) return cuenta(0, n);
        return anioDe(m.dispensacion.fecha) < anioDe(m.fecha) ? cuenta(n, n) : cuenta(0, 0);
      }
      return m.tipo.endsWith('alta') ? cuenta(n, 0) : cuenta(0, n);
    });
}

/**
 * Cifras de un año natural. `movimientos` puede traer entregas fraccionadas de años anteriores: solo sirven para saber
 * qué cajas ya estaban empezadas.
 */
export function calcularInformeAnual(o: {
  anio: number;
  iniciales: number | null;
  movimientos: MovimientoInforme[];
}): CalculoInformeAnual {
  const cuentas = contar(o.movimientos).filter((c) => anioDe(c.m.fecha) === o.anio);
  const total = (filtro: (m: MovimientoInforme) => boolean) =>
    suma(cuentas.filter((c) => filtro(c.m)).map((c) => c.n));
  const deAjuste = (m: MovimientoInforme) =>
    m.tipo !== 'entrada' && m.tipo !== 'salida' && !m.devueltoPorCliente;
  const deMotivo = (motivo: MotivoJustificacion) => total((m) => deAjuste(m) && m.motivo === motivo);

  const entradas = suma(cuentas.map((c) => c.entradas));
  const salidas = suma(cuentas.map((c) => c.salidas));
  const noConformes = {
    caducados: 0,
    rotos: 0,
    retiradosMercado: 0,
    devolucionesProveedor: 0,
    errorDispensacion: 0,
  };
  for (const [motivo, linea] of Object.entries(NO_CONFORME))
    noConformes[linea] = deMotivo(motivo as MotivoJustificacion);
  const otrasSalidas = {
    roboPerdida: deMotivo('ROBO_PERDIDA'),
    otros: total((m) => deAjuste(m) && m.tipo.endsWith('baja') && (m.motivo ?? 'OTRO') === 'OTRO'),
  };
  const revisiones = {
    entradas: total((m) => esRevision(m) && m.tipo.endsWith('alta')),
    salidas: total((m) => esRevision(m) && m.tipo.endsWith('baja')),
  };
  const fracciones = cuentas.filter((c) => c.m.fraccion);
  const balance = {
    iniciales: o.iniciales,
    entradas,
    salidas,
    total: o.iniciales === null ? null : o.iniciales + entradas - salidas,
  };

  const bajasPorLote = new Map<string, number>();
  for (const { m, salidas: n } of cuentas)
    if (m.tipo.endsWith('baja')) bajasPorLote.set(loteDe(m), (bajasPorLote.get(loteDe(m)) ?? 0) + n);
  const cantidades: [AvisoInforme['codigo'], number][] = [
    ['FRACCIONES_SIN_SERIE', fracciones.filter((c) => !c.m.fraccion?.serie).length],
    [
      'FRACCIONES_CON_RETIRADA',
      [...new Set(fracciones.map((c) => loteDe(c.m)))].filter((l) => (bajasPorLote.get(l) ?? 0) > 0).length,
    ],
    ['CANTIDADES_EN_TEXTO', cuentas.filter((c) => c.m.unidadesTexto).length],
    [
      'DEVOLUCIONES_SIN_DISPENSACION',
      suma(
        cuentas
          .filter((c) => c.m.motivo === 'DEVOLUCION_CLIENTE' && !c.m.dispensacion)
          .map((c) => signo(c.m)),
      ),
    ],
  ];
  const cifras = [balance, noConformes, otrasSalidas].flatMap((x) => Object.values(x) as (number | null)[]);

  return {
    criterios: CRITERIOS_INFORME_ANUAL,
    balance,
    noConformes: { ...noConformes, total: suma(Object.values(noConformes)) },
    otrasSalidas,
    revisiones,
    fraccionadas: { entregas: fracciones.length, cajas: suma(fracciones.map((c) => c.salidas)) },
    avisos: [
      ...cantidades.filter(([, n]) => n > 0).map(([codigo, cantidad]) => ({ codigo, cantidad })),
      ...(cifras.some((n) => (n ?? 0) < 0) ? [{ codigo: 'CIFRA_NEGATIVA' as const }] : []),
    ],
  };
}

/** Entradas menos salidas de todos los movimientos de un lote. Incompleto si es negativo o no consta su entrada. */
export function saldoLote(movimientos: MovimientoInforme[]): { saldo: number; incompleto: boolean } {
  const saldo = suma(contar(movimientos).map((c) => c.entradas - c.salidas));
  return { saldo, incompleto: saldo < 0 || !movimientos.some((m) => m.tipo === 'entrada') };
}

/** Lo que hay que sumar a lo contado hoy en un lote para saber lo que había el 31 de diciembre. */
export function ajusteCierre(anio: number, movimientos: MovimientoInforme[]): number {
  return suma(
    contar(movimientos)
      .filter((c) => anioDe(c.m.fecha) > anio)
      .map((c) => c.salidas - c.entradas),
  );
}

// ── Confirmación de existencias ─────────────────────────────────────────────

/** Unidades de Siweb360 a 31 de diciembre. Nulas si su stock no es un número (ilimitado). */
export const referenciaCierre = (l: Pick<LineaInforme, 'unidadesSiweb' | 'ajusteLista'>) =>
  l.unidadesSiweb === null ? null : l.unidadesSiweb + l.ajusteLista;

/**
 * Una venta de enero baja el stock y sube el ajuste: la referencia no cambia y no hay que revisar (FR-022). Lo que se marcó
 * como «No es un medicamento» se revisa si después se relaciona con uno.
 */
export function estadoLinea(
  l: Pick<LineaInforme, 'cn' | 'unidadesSiweb' | 'ajusteLista' | 'confirmadaAt' | 'noEsMedicamento'> & {
    referenciaConfirmada: number | null;
  },
): LineaInforme['estado'] {
  if (!l.confirmadaAt) return 'sin_confirmar';
  const vale = l.noEsMedicamento ? l.cn === null : referenciaCierre(l) === l.referenciaConfirmada;
  return vale ? 'confirmada' : 'por_revisar';
}

/** FR-018: hay que justificar los lotes añadidos y lo que no coincide con lo leído en Siweb360. */
export function exigeMotivo(
  l: Pick<LineaInforme, 'origen' | 'loteSiweb' | 'caducidadSiweb' | 'unidadesSiweb' | 'ajusteLista'> & {
    lote: string;
    caducidad: string;
    unidades: number;
    ajuste: number;
  },
): boolean {
  return (
    l.origen === 'manual' ||
    l.unidades + l.ajuste !== referenciaCierre(l) ||
    (l.loteSiweb !== null && claveLote(l.loteSiweb) !== claveLote(l.lote)) ||
    (l.caducidadSiweb !== null && l.caducidadSiweb !== l.caducidad)
  );
}

export const existenciasConfirmadas = (ls: Pick<LineaInforme, 'noEsMedicamento' | 'unidadesCierre'>[]) =>
  suma(ls.map((l) => (l.noEsMedicamento ? 0 : (l.unidadesCierre ?? 0))));

const MAX_EXPLICACION = 2000;

/** Explicación de las diferencias a partir de los motivos por lote (FR-024). Nula si no hay diferencias. */
export function explicacionPropuesta(
  diferencia: number | null,
  lineas: Pick<
    LineaInforme,
    | 'nombre'
    | 'lote'
    | 'motivo'
    | 'nota'
    | 'noEsMedicamento'
    | 'unidadesCierre'
    | 'unidadesSiweb'
    | 'ajusteLista'
  >[],
): string | null {
  if (!diferencia) return null;
  const n = Math.abs(diferencia);
  const frases = lineas.flatMap((l) => {
    const d = (l.unidadesCierre ?? 0) - (referenciaCierre(l) ?? 0);
    if (!l.motivo || l.noEsMedicamento || !d) return [];
    const motivo = l.motivo === 'OTRO' && l.nota ? l.nota : TEXTO_MOTIVO[l.motivo];
    return [
      `${l.nombre}, lote ${l.lote}: ${Math.abs(d)} ${d < 0 ? 'menos' : 'más'} que en Siweb360 (${motivo}).`,
    ];
  });
  let texto = `${diferencia < 0 ? (n === 1 ? 'Falta' : 'Faltan') : n === 1 ? 'Sobra' : 'Sobran'} ${n} ${n === 1 ? 'unidad' : 'unidades'}.`;
  for (const [i, f] of frases.entries()) {
    const resto = `\nY ${frases.length - i} lotes más.`;
    if (texto.length + f.length + 1 + resto.length > MAX_EXPLICACION) return texto + resto;
    texto += `\n${f}`;
  }
  return texto;
}
