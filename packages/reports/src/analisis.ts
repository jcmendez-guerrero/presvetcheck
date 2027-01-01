import { createHash } from 'node:crypto';
import {
  normalizeText,
  type Actividad,
  type BloqueAnalisis,
  type Clasificacion,
  type FilaMedicamento,
  type FILTROS_LOCALIDAD,
  type FiltrosAnalisis,
  type Granularidad,
  type MovimientosAnalisis,
  type PeriodoAnalisis,
  type TipoSalidaAnalisis,
} from '@mmx/shared';
import { fechaEs, type Tabla } from './formato';
import { sumarDias } from './semanal';

/** Panel de análisis (specs/026): recuentos puros sobre filas ya leídas. Reglas en su data-model.md. */

interface MedicamentoAnalisis {
  cn: string | null;
  nombre: string;
}
/** Una salida vigente, sin ningún dato del titular. */
export interface SalidaAnalisis {
  id: string;
  /** Día en Madrid. */
  fecha: string;
  recetaId: string | null;
  tipo: TipoSalidaAnalisis;
  dispensado: MedicamentoAnalisis;
  prescrito: MedicamentoAnalisis;
  /** Del prescrito, según el catálogo; nulo si no se conoce. */
  antibiotico: boolean | null;
  lote: string | null;
  /** Línea de la receta: una entrega en fracción puede ocupar varias filas (specs/031). Nula en las importadas. */
  lineaId?: string | null;
  /** Número de serie de la caja; nulo en las importadas. */
  serie: string | null;
  /** 0 en una fracción; nulo si la cantidad importada es un texto. */
  envases: number | null;
  /** La cantidad importada, cuando es un texto. */
  cantidadTexto: string | null;
  fraccion: boolean;
  /** Nulo en las importadas: no lo indican. */
  sustitucion: boolean | null;
  /** Nombre oficial; nulo si no se identifica o la salida lleva varias especies (specs/037). */
  especie: string | null;
}
/** Entrada o retirada vigente; `grupo` es el proveedor o el motivo. */
export interface MovimientoStock {
  fecha: string;
  medicamento: MedicamentoAnalisis;
  envases: number;
  grupo: string;
}

/** Lo dispensado de un medicamento en el periodo, ya sumado. */
export interface EnvasesDispensados {
  medicamento: MedicamentoAnalisis;
  envases: number;
  /** Salidas importadas cuya cantidad es un texto. */
  sinEnvases: number;
}

// ── Utilidades ───────────────────────────────────────────────────────────────
/** Clave corta para enlaces y filtros. No es un secreto: solo evita el texto directo. */
export const huella = (...partes: string[]) =>
  createHash('sha256').update(partes.join('\u0000')).digest('hex').slice(0, 16);

/** Texto comparable: sin mayúsculas, tildes, signos ni espacios de más. */
export const claveTexto = (s: string | null | undefined) =>
  normalizeText(s ?? '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Para nombres de centros y personas: sin espacios, «S. L.» es «SL» y «O'Neill» es «ONeill». No vale para números ni
 * medicamentos: «1.5 mg» sería «15 mg».
 */
export const claveNombre = (s: string | null | undefined) => claveTexto(s).replace(/ /g, '');

/** Porcentaje con un decimal; 0 si no hay total. */
export const porcentaje = (parte: number, total: number) =>
  total ? Math.round((parte / total) * 1000) / 10 : 0;

const porNombre = (a: { nombre: string }, b: { nombre: string }) => a.nombre.localeCompare(b.nombre, 'es');

export function clasificar<G extends { clave: string | null; nombre: string; valor: number }>(grupos: G[]) {
  const total = grupos.reduce((s, g) => s + g.valor, 0);
  const sin = grupos.find((g) => g.clave === null);
  return {
    filas: grupos
      .filter((g): g is G & { clave: string } => g.clave !== null && g.valor > 0)
      .sort((a, b) => b.valor - a.valor || porNombre(a, b))
      .map((g) => ({ ...g, porcentaje: porcentaje(g.valor, total) })),
    sinIdentificar: sin?.valor ? { valor: sin.valor, porcentaje: porcentaje(sin.valor, total) } : null,
  };
}

const dias = ({ desde, hasta }: PeriodoAnalisis) =>
  Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000) + 1;

/** El mismo número de días, justo antes. */
export function periodoAnterior(p: PeriodoAnalisis): PeriodoAnalisis {
  return { desde: sumarDias(p.desde, -dias(p)), hasta: sumarDias(p.desde, -1) };
}

const tramoDe = (fecha: string, g: Granularidad) =>
  g === 'dia'
    ? fecha
    : g === 'mes'
      ? `${fecha.slice(0, 7)}-01`
      : sumarDias(fecha, -((new Date(`${fecha}T12:00:00Z`).getUTCDay() + 6) % 7));

/** Tramos de la evolución, también los vacíos: días (≤ 31), semanas desde el lunes (≤ 182) o meses. */
export function tramos(
  p: PeriodoAnalisis,
  fija?: Granularidad,
): { granularidad: Granularidad; inicios: string[] } {
  const total = dias(p);
  const granularidad: Granularidad = fija ?? (total <= 31 ? 'dia' : total <= 182 ? 'semana' : 'mes');
  const inicios = new Set<string>();
  for (let i = 0; i < total; i++) inicios.add(tramoDe(sumarDias(p.desde, i), granularidad));
  return { granularidad, inicios: [...inicios] };
}

const dentro = (p: PeriodoAnalisis) => (x: { fecha: string }) => x.fecha >= p.desde && x.fecha <= p.hasta;

/** La grafía más frecuente; a igualdad, la primera por orden alfabético. */
const masFrecuente = (grafias: Map<string, number>) =>
  [...grafias].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))[0]?.[0] ?? '';
const contar = (m: Map<string, number>, s: string) => m.set(s, (m.get(s) ?? 0) + 1);

interface Ref {
  clave: string;
  nombre: string;
}
/** Agrupa por clave. La medida es un número (se suma) o un identificador (se cuentan los distintos). */
function agrupar<T>(xs: T[], ref: (x: T) => Ref | null, medida: (x: T) => number | string) {
  const g = new Map<string | null, { grafias: Map<string, number>; ids: Set<string>; suma: number }>();
  for (const x of xs) {
    const r = ref(x);
    const clave = r?.clave ?? null;
    let e = g.get(clave);
    if (!e) g.set(clave, (e = { grafias: new Map(), ids: new Set(), suma: 0 }));
    if (r?.nombre) contar(e.grafias, r.nombre);
    const m = medida(x);
    if (typeof m === 'number') e.suma += m;
    else e.ids.add(m);
  }
  return [...g].map(([clave, e]) => ({
    clave,
    // Baja de un código que no está en el catálogo: el código; si tampoco lo hay, se dice.
    nombre: masFrecuente(e.grafias) || (/^\d{6}$/.test(clave ?? '') ? clave! : clave && 'Sin nombre') || '',
    valor: e.suma + e.ids.size,
  }));
}

/** Evita repetir la normalización de textos y las huellas en decenas de miles de filas. */
export function memo<R>(f: (s: string) => R): (s: string) => R {
  const m = new Map<string, R>();
  return (s) => {
    let r = m.get(s);
    if (r === undefined) m.set(s, (r = f(s)));
    return r;
  };
}

// ── Identidades ──────────────────────────────────────────────────────────────
/** El 7.º dígito es de control: el medicamento lo identifican los seis primeros. */
export const refMedicamento = () => {
  const porTexto = memo((s) => huella('medicamento', claveTexto(s)));
  return (m: MedicamentoAnalisis) => {
    const cn = /^\d{6,7}$/.test(m.cn?.trim() ?? '') ? m.cn!.trim().slice(0, 6) : null;
    return { clave: cn ?? porTexto(m.nombre), cn, nombre: m.nombre.trim().replace(/\s+/g, ' ') };
  };
};
const claveFiltroMedicamento = (c: string) => (/^\d{7}$/.test(c) ? c.slice(0, 6) : c);

export const refEspecie = () => refTexto('especie');
const refTexto = (tipo: string) => {
  const clave = memo((s) => {
    const c = claveNombre(s);
    return c ? huella(tipo, c) : '';
  });
  return (s: string | null): Ref | null => {
    const c = clave(s ?? '');
    return c ? { clave: c, nombre: s!.trim().replace(/\s+/g, ' ') } : null;
  };
};

// ── Actividad ────────────────────────────────────────────────────────────────
/** Una receta es «sí» si alguna línea lo es, «sin clasificar» si ninguna lo es y alguna no se conoce. */
export function claseReceta(recetas: SalidaAnalisis[], dato: (s: SalidaAnalisis) => boolean | null) {
  const porReceta = new Map<string, boolean | null>();
  for (const s of recetas) {
    const previo = porReceta.get(s.recetaId!);
    const d = dato(s);
    porReceta.set(
      s.recetaId!,
      previo === true || d === true ? true : previo === null || d === null ? null : false,
    );
  }
  return porReceta;
}
function parte(recetas: SalidaAnalisis[], dato: (s: SalidaAnalisis) => boolean | null) {
  const v = [...claseReceta(recetas, dato).values()];
  const si = v.filter((x) => x === true).length;
  const sinClasificar = v.filter((x) => x === null).length;
  return { si, total: v.length - sinClasificar, sinClasificar };
}

const sumaEnvases = (xs: SalidaAnalisis[]) => xs.reduce((s, x) => s + (x.envases ?? 0), 0);
export const recetasDistintas = (xs: Pick<SalidaAnalisis, 'recetaId'>[]) =>
  new Set(xs.filter((x) => x.recetaId !== null).map((x) => x.recetaId)).size;

/** Día de la primera entrega de cada receta: en él cuenta la receta. */
export function primeraEntrega(filas: SalidaAnalisis[]) {
  const primera = new Map<string, string>();
  for (const s of filas)
    if (s.recetaId !== null && !(primera.get(s.recetaId)! <= s.fecha)) primera.set(s.recetaId, s.fecha);
  return primera;
}

/** `filas`: las del periodo y las del anterior. */
export function agregarActividad(
  filas: SalidaAnalisis[],
  periodo: PeriodoAnalisis,
  filtros: Omit<FiltrosAnalisis, (typeof FILTROS_LOCALIDAD)[number]>,
  fija?: Granularidad,
): Omit<Actividad, 'generadoAt'> {
  const med = refMedicamento();
  const especie = refEspecie();
  const filtroMed = filtros.medicamento && claveFiltroMedicamento(filtros.medicamento);
  // La especie solo tiene sentido con receta: en el mostrador puede no ser la del animal.
  const pasa = (s: SalidaAnalisis) =>
    (!filtroMed || med(s.prescrito).clave === filtroMed || med(s.dispensado).clave === filtroMed) &&
    (!filtros.tipo || s.tipo === filtros.tipo) &&
    (!filtros.especie || (s.recetaId !== null && especie(s.especie)?.clave === filtros.especie));

  const todas = filas.filter(dentro(periodo));
  const todasAntes = filas.filter(dentro(periodoAnterior(periodo)));
  const actual = todas.filter(pasa);
  const antes = todasAntes.filter(pasa);
  const hayAntes = todasAntes.length > 0;
  const recetas = actual.filter((s) => s.recetaId !== null);
  const totalRecetas = recetasDistintas(recetas);

  const { granularidad, inicios } = tramos(periodo, fija);
  const evolucion = new Map(inicios.map((tramo) => [tramo, { tramo, recetas: 0, envases: 0 }]));
  const primera = primeraEntrega(actual);
  const tramo = memo((f) => tramoDe(f, granularidad));
  for (const s of actual) {
    evolucion.get(tramo(s.fecha))!.envases += s.envases ?? 0;
  }
  for (const f of primera.values()) evolucion.get(tramo(f))!.recetas++;

  const medicamentos = (
    xs: SalidaAnalisis[],
    de: (s: SalidaAnalisis) => MedicamentoAnalisis,
    medida: (s: SalidaAnalisis) => number | string,
  ): Clasificacion<FilaMedicamento> => {
    const { filas: orden } = clasificar(agrupar(xs, (s) => med(de(s)), medida));
    const total = orden.reduce((s, f) => s + f.valor, 0);
    let suma = 0;
    return {
      filas: orden.map((f) => {
        suma += f.valor;
        return { ...f, cn: /^\d{6}$/.test(f.clave) ? f.clave : null, acumulado: porcentaje(suma, total) };
      }),
      sinIdentificar: null,
      agrupadas: null,
      cobertura: null,
    };
  };
  const porReceta = (ref: (s: SalidaAnalisis) => Ref | null): Clasificacion => ({
    ...clasificar(agrupar(recetas, ref, (s) => s.recetaId!)),
    agrupadas: null,
    cobertura: totalRecetas
      ? porcentaje(recetasDistintas(recetas.filter((s) => ref(s) !== null)), totalRecetas)
      : null,
  });

  const conReceta = todas.filter((s) => s.recetaId !== null);
  const opciones = <T>(xs: T[], ref: (x: T) => Ref | null) =>
    agrupar(xs, ref, () => 1)
      .filter((g): g is typeof g & { clave: string } => g.clave !== null)
      .map(({ clave, nombre }) => ({ clave, nombre }))
      .sort(porNombre);
  const cifra = (f: (xs: SalidaAnalisis[]) => number) => ({
    actual: f(actual),
    anterior: hayAntes ? f(antes) : null,
  });
  const sinEnvases = (xs: SalidaAnalisis[]) => xs.filter((s) => s.envases === null).length;

  return {
    meses: null,
    cifras: {
      recetas: cifra(recetasDistintas),
      envasesDispensados: cifra(sumaEnvases),
      fracciones: actual.filter((s) => s.fraccion).length,
      sinEnvases: { actual: sinEnvases(actual), anterior: sinEnvases(antes) },
    },
    granularidad,
    evolucion: [...evolucion.values()],
    masRecetados: medicamentos(
      recetas,
      (s) => s.prescrito,
      (s) => s.recetaId!,
    ),
    masDispensados: medicamentos(
      actual,
      (s) => s.dispensado,
      (s) => s.envases ?? 0,
    ),
    especies: porReceta((s) => especie(s.especie)),
    sustituciones: parte(recetas, (s) => s.sustitucion),
    antibioticos: parte(recetas, (s) => s.antibiotico),
    opciones: {
      // Prescritos y dispensados, para poder filtrar por cualquiera de los dos.
      medicamentos: opciones(
        todas.flatMap((s) => (s.prescrito === s.dispensado ? [s.dispensado] : [s.dispensado, s.prescrito])),
        med,
      ),
      especies: opciones(conReceta, (s) => especie(s.especie)),
    },
  };
}

// ── Entradas, salidas y retiradas ────────────────────────────────────────────
/** Entradas y bajas traen lo del periodo y lo del anterior; `dispensados`, solo lo del periodo. */
export function agregarMovimientos(
  datos: {
    entradas: MovimientoStock[];
    bajas: MovimientoStock[];
    dispensados: EnvasesDispensados[];
    /** Hubo alguna salida en el periodo anterior: sin ningún movimiento no hay con qué comparar. */
    salidasAntes: boolean;
  },
  periodo: PeriodoAnalisis,
  filtros: Pick<FiltrosAnalisis, 'medicamento'>,
): Omit<MovimientosAnalisis, 'generadoAt'> {
  const med = refMedicamento();
  const filtro = filtros.medicamento && claveFiltroMedicamento(filtros.medicamento);
  const esDe = (m: MedicamentoAnalisis) => !filtro || med(m).clave === filtro;
  const antes = dentro(periodoAnterior(periodo));
  const hayAntes = datos.salidasAntes || datos.entradas.some(antes) || datos.bajas.some(antes);
  const partir = (xs: MovimientoStock[]) => {
    const f = xs.filter((x) => esDe(x.medicamento));
    const suma = (ys: MovimientoStock[]) => ys.reduce((s, y) => s + y.envases, 0);
    const actual = f.filter(dentro(periodo));
    return {
      actual,
      cifra: { actual: suma(actual), anterior: hayAntes ? suma(f.filter(antes)) : null },
    };
  };
  const entradas = partir(datos.entradas);
  const bajas = partir(datos.bajas);
  const dispensados = datos.dispensados.filter((s) => esDe(s.medicamento));

  const { granularidad, inicios } = tramos(periodo);
  const evolucion = new Map(inicios.map((tramo) => [tramo, { tramo, recibidos: 0, retirados: 0 }]));
  for (const e of entradas.actual) evolucion.get(tramoDe(e.fecha, granularidad))!.recibidos += e.envases;
  for (const b of bajas.actual) evolucion.get(tramoDe(b.fecha, granularidad))!.retirados += b.envases;

  const columnas = {
    recibidos: entradas.actual.map((e) => ({ m: e.medicamento, envases: e.envases })),
    dispensados: dispensados.map((s) => ({ m: s.medicamento, envases: s.envases })),
    retirados: bajas.actual.map((b) => ({ m: b.medicamento, envases: b.envases })),
  };
  type Columna = keyof typeof columnas;
  const suma = (c: Columna) =>
    new Map(
      agrupar(
        columnas[c],
        (x) => med(x.m),
        (x) => x.envases,
      ).map((g) => [g.clave, g.valor]),
    );
  const total = {
    recibidos: suma('recibidos'),
    dispensados: suma('dispensados'),
    retirados: suma('retirados'),
  };
  const porMedicamento = agrupar(
    Object.values(columnas).flat(),
    (x) => med(x.m),
    (x) => x.envases,
  )
    .filter((g) => g.valor > 0)
    .sort((a, b) => b.valor - a.valor || porNombre(a, b))
    .map(({ clave, nombre }) => ({
      clave: clave!,
      cn: /^\d{6}$/.test(clave!) ? clave : null,
      nombre,
      recibidos: total.recibidos.get(clave) ?? 0,
      dispensados: total.dispensados.get(clave) ?? 0,
      retirados: total.retirados.get(clave) ?? 0,
    }));

  const porGrupo = (tipo: string, xs: MovimientoStock[]): Clasificacion => {
    const ref = refTexto(tipo);
    return {
      ...clasificar(
        agrupar(
          xs,
          (x) => ref(x.grupo),
          (x) => x.envases,
        ),
      ),
      agrupadas: null,
      cobertura: null,
    };
  };
  return {
    cifras: { envasesRecibidos: entradas.cifra, envasesRetirados: bajas.cifra },
    granularidad,
    evolucion: [...evolucion.values()],
    porMedicamento,
    sinEnvases: dispensados.reduce((n, s) => n + s.sinEnvases, 0),
    proveedores: porGrupo('proveedor', entradas.actual),
    motivos: porGrupo('motivo', bajas.actual),
  };
}

// ── Descargas ────────────────────────────────────────────────────────────────
const AGRUPADAS = 'Agrupados por privacidad';
const SIN_CODIGO = 'Sin código nacional';
const PROTEGIDO = 'No se muestra por privacidad';
const ANTES = (n: number | null) => n ?? 'Sin datos anteriores';

const tablaClasificacion = (nombre: string, columna: string, medida: string, c: Clasificacion): Tabla => ({
  nombre,
  columnas: [columna, medida, 'PORCENTAJE'],
  filas: [
    ...c.filas.map((f) => [f.nombre, f.valor, f.porcentaje]),
    ...(c.sinIdentificar ? [['Sin identificar', c.sinIdentificar.valor, c.sinIdentificar.porcentaje]] : []),
    ...(c.agrupadas ? [[AGRUPADAS, c.agrupadas.valor, c.agrupadas.porcentaje]] : []),
  ],
});
const tablaMedicamentos = (nombre: string, medida: string, c: Clasificacion<FilaMedicamento>): Tabla => ({
  nombre,
  columnas: ['CÓDIGO NACIONAL', 'MEDICAMENTO', medida, 'PORCENTAJE', 'PORCENTAJE ACUMULADO'],
  filas: [
    ...c.filas.map((f) => [f.cn ?? SIN_CODIGO, f.nombre, f.valor, f.porcentaje, f.acumulado]),
    ...(c.agrupadas ? [['', AGRUPADAS, c.agrupadas.valor, c.agrupadas.porcentaje, 100]] : []),
  ],
});

/** Tablas de los bloques que salen de la actividad. Mismas cifras que la pantalla: parten de su respuesta. */
export function tablaActividad(bloque: BloqueAnalisis, a: Omit<Actividad, 'generadoAt'>): Tabla {
  switch (bloque) {
    case 'resumen-actividad': {
      const c = a.cifras;
      const deParte = (n: string, p: Actividad['antibioticos']): Tabla['filas'] =>
        p
          ? [
              [`Recetas con ${n} (%)`, p.total ? porcentaje(p.si, p.total) : 'Sin datos', ''],
              [`Recetas sin clasificar (${n})`, p.sinClasificar, ''],
            ]
          : [[`Recetas con ${n} (%)`, PROTEGIDO, '']];
      const antes = (n: number | null) => (a.meses ? 'Sin comparación con este filtro' : ANTES(n));
      return {
        nombre: 'Resumen de salidas',
        columnas: ['DATO', 'PERIODO', 'PERIODO ANTERIOR'],
        filas: [
          ['Recetas atendidas', c.recetas.actual, antes(c.recetas.anterior)],
          ['Envases dispensados', c.envasesDispensados.actual, antes(c.envasesDispensados.anterior)],
          ['Entregas sueltas (no suman envases)', c.fracciones ?? PROTEGIDO, ''],
          [
            'Salidas importadas sin envases contables',
            c.sinEnvases?.actual ?? PROTEGIDO,
            c.sinEnvases?.anterior ?? '',
          ],
          ...deParte('sustitución', a.sustituciones),
          ...deParte('antibióticos', a.antibioticos),
          ...(a.meses
            ? [['Meses completos usados', `${fechaEs(a.meses.desde)} a ${fechaEs(a.meses.hasta)}`, '']]
            : []),
        ],
      };
    }
    case 'evolucion-actividad':
      return {
        nombre: 'Evolución de salidas',
        columnas: [COLUMNA_TRAMO[a.granularidad], 'RECETAS', 'ENVASES DISPENSADOS'],
        filas: a.evolucion.map((t) => [fechaEs(t.tramo), t.recetas, t.envases]),
      };
    case 'recetados':
      return tablaMedicamentos('Más recetados', 'RECETAS', a.masRecetados);
    case 'dispensados':
      return tablaMedicamentos('Más dispensados', 'ENVASES', a.masDispensados);
    case 'especies':
      return tablaClasificacion('Especies', 'ESPECIE', 'RECETAS', a.especies);
    default:
      throw new Error(`Bloque sin tabla de actividad: ${bloque}`);
  }
}

const COLUMNA_TRAMO: Record<Granularidad, string> = { dia: 'DÍA', semana: 'SEMANA DEL', mes: 'MES DEL' };

export function tablaMovimientosAnalisis(
  bloque: BloqueAnalisis,
  m: Omit<MovimientosAnalisis, 'generadoAt'>,
): Tabla {
  switch (bloque) {
    case 'resumen-movimientos':
      return {
        nombre: 'Resumen de entradas y retiradas',
        columnas: ['DATO', 'PERIODO', 'PERIODO ANTERIOR'],
        filas: [
          ['Envases recibidos', m.cifras.envasesRecibidos.actual, ANTES(m.cifras.envasesRecibidos.anterior)],
          ['Envases retirados', m.cifras.envasesRetirados.actual, ANTES(m.cifras.envasesRetirados.anterior)],
        ],
      };
    case 'evolucion-movimientos':
      return {
        nombre: 'Evolución de entradas',
        columnas: [COLUMNA_TRAMO[m.granularidad], 'ENVASES RECIBIDOS', 'ENVASES RETIRADOS'],
        filas: m.evolucion.map((t) => [fechaEs(t.tramo), t.recibidos, t.retirados]),
      };
    case 'movimientos':
      return {
        nombre: 'Entradas, salidas y retiradas',
        columnas: ['CÓDIGO NACIONAL', 'MEDICAMENTO', 'RECIBIDOS', 'DISPENSADOS', 'RETIRADOS'],
        filas: [
          ...m.porMedicamento.map((f) => [
            f.cn ?? SIN_CODIGO,
            f.nombre,
            f.recibidos,
            f.dispensados,
            f.retirados,
          ]),
          ...(m.sinEnvases
            ? [['', 'Salidas importadas sin envases contables (no suman)', '', m.sinEnvases, '']]
            : []),
        ],
      };
    case 'proveedores':
      return tablaClasificacion('Proveedores', 'PROVEEDOR', 'ENVASES RECIBIDOS', m.proveedores);
    case 'motivos':
      return tablaClasificacion('Motivos de retirada', 'MOTIVO', 'ENVASES RETIRADOS', m.motivos);
    default:
      throw new Error(`Bloque sin tabla de movimientos: ${bloque}`);
  }
}
