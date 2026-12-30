import {
  GRUPOS_TRAZA,
  PERSONA_NO_IDENTIFICADA,
  SIN_CONTACTO,
  claveLote,
  textoAvisoTraza,
  textoMovimientoTraza,
  textoOrigenTraza,
  type AvisoTraza,
  type Destinatario,
  type DestinatariosResponse,
  type GrupoTraza,
  type MovimientoTraza,
  type Recorrido,
} from '@mmx/shared';
import { ILEGIBLE } from './datos';
import { fechaEntrada, type Baja, type Entrada, type JustificacionStock } from './entradas';
import { fechaEs, type Tabla } from './formato';
import { TIPO_SALIDA, dia, totalesDe } from './ficha';
import { plantillaDe, type Salida } from './salidas';

const GRUPO_SALIDA = { A: 'con_receta', B: 'sin_receta_presencial', C: 'sin_receta_online' } as const;
const TIPO_BAJA = {
  BAJA: 'baja',
  'ANULACIÓN BAJA': 'anulacion_baja',
  ALTA: 'alta',
  'ANULACIÓN ALTA': 'anulacion_alta',
} as const;

/** El mismo día, primero lo que entra. */
const ORDEN: Partial<Record<MovimientoTraza['tipo'], number>> = {
  entrada: 0,
  alta: 1,
  baja: 3,
};
const orden = (m: MovimientoTraza) => ORDEN[m.tipo] ?? 2;

const envasesDe = (t: Recorrido['totales']) =>
  t.conFracciones ? `${t.salidas} y envases fraccionados` : t.salidas;

const ultimaFecha = (ms: MovimientoTraza[]) => ms.reduce((f, m) => (m.fecha > f ? m.fecha : f), '');

const saldoDe = (t: Recorrido['totales']) => t.entradas + t.altas - t.salidas - t.bajas;

export type LoteTrazado = Omit<Recorrido, 'registrosDesde' | 'generado'>;

/**
 * Recorrido de un lote, o de todo el medicamento si `lote` es nulo (specs/022), a partir de TODOS los movimientos de su medicamento, tal como salen de los
 * registros: de dónde vino, a dónde fue y qué no cuadra. El lote se compara con `claveLote`, como en las retiradas.
 * Devuelve `null` si no hay movimientos.
 */
export function trazarRecorrido(o: {
  cn: string;
  lote: string | null;
  entradas: Entrada[];
  salidas: Salida[];
  bajas: Baja[];
  altas: JustificacionStock[];
}): LoteTrazado | null {
  const clave = o.lote === null ? null : claveLote(o.lote);
  const todos = [...o.entradas, ...o.salidas, ...o.bajas, ...o.altas];
  const suyo = (x: { lote: string | null }) => clave === null || claveLote(x.lote ?? '') === clave;

  const entradas = o.entradas.filter(suyo).map((e, i) => ({ ...e, id: `entrada-${i + 1}` }));
  const salidas = o.salidas.filter(suyo);
  const ajustes = [...o.bajas, ...o.altas].filter(suyo);
  if (!entradas.length && !salidas.length && !ajustes.length) return null;

  /** Solo se atribuye un envase a una entrada si su serie consta en ella y en ninguna otra del lote. */
  const entradaDe = (serie: string | null | undefined) => {
    const con = serie ? entradas.filter((e) => e.seriales.includes(serie)) : [];
    return con.length === 1 ? con[0]!.id : null;
  };

  const base = {
    unidadesTexto: null,
    anulado: false,
    proveedor: null,
    motivo: null,
    fechaAnulacion: null,
    altaManual: false,
    prescrito: null,
    entradaId: null,
  };
  const sinOrdenar: MovimientoTraza[] = [
    ...entradas.map((e): MovimientoTraza => {
      const importado = e.origenDatos === 'importado';
      return {
        ...base,
        id: e.id,
        grupo: 'entrada',
        tipo: 'entrada',
        fecha: dia(fechaEntrada(e)),
        unidades: e.unidades,
        lote: e.lote?.trim() ? e.lote : null,
        referencia: e.albaran,
        proveedor: e.distribuidor,
        empleado: e.empleado,
        importado,
        documento: importado ? null : { tipo: 'recepcion', id: e.recepcionId },
      };
    }),
    ...salidas.map((s): MovimientoTraza => ({
      ...base,
      id: s.id,
      grupo: GRUPO_SALIDA[plantillaDe(s)],
      tipo: TIPO_SALIDA[plantillaDe(s)],
      fecha: dia(s.fechaVenta),
      unidades: s.unidades,
      unidadesTexto: s.unidadesTexto ?? null,
      lote: s.lote.trim() ? s.lote : null,
      referencia: s.numeroReceta,
      empleado: s.empleado,
      importado: s.metodoCaptura === 'importado',
      anulado: s.anulada,
      fechaAnulacion: s.fechaAnulacion ? dia(s.fechaAnulacion) : null,
      altaManual: s.altaManual ?? false,
      prescrito: s.esSustitucion ? s.medicamentoPrescrito : null,
      documento: s.recetaId ? { tipo: 'receta', id: s.recetaId } : null,
      entradaId: entradaDe(s.serie),
    })),
    ...ajustes.map((b, i): MovimientoTraza => {
      const importado = b.origen === 'importado';
      const entra = b.tipo === 'ALTA' || b.tipo === 'ANULACIÓN ALTA';
      return {
        ...base,
        id: `ajuste-${i + 1}`,
        grupo: b.retiradaId ? 'retirada' : entra ? 'alta' : 'otra_baja',
        tipo: TIPO_BAJA[b.tipo],
        fecha: dia(b.fecha),
        unidades: b.unidades,
        lote: b.lote?.trim() ? b.lote : null,
        // La de una justificación es un identificador interno: no dice nada a quien lo lee.
        referencia: b.retiradaId ? b.referencia : null,
        proveedor: b.proveedor ?? null,
        motivo: b.motivo,
        empleado: b.empleado ?? null,
        importado,
        documento: b.retiradaId && !importado ? { tipo: 'retirada', id: b.retiradaId } : null,
      };
    }),
  ];
  // Una anulación ocupa el sitio de su original, justo detrás, aunque sea de otra fecha (FR-010).
  const claveAjuste = (b: JustificacionStock) => `${b.referencia}|${b.orden}|${b.tipo.endsWith('ALTA')}`;
  const originales = new Map<string, number>();
  const primerAjuste = entradas.length + salidas.length;
  ajustes.forEach((b, i) => {
    if (!b.tipo.startsWith('ANULACIÓN')) originales.set(claveAjuste(b), primerAjuste + i);
  });
  const movimientos = sinOrdenar
    .map((m, i) => {
      const b = ajustes[i - primerAjuste];
      const sitio = (b?.tipo.startsWith('ANULACIÓN') ? originales.get(claveAjuste(b)) : undefined) ?? i;
      return { m, i, sitio, original: sinOrdenar[sitio]! };
    })
    .sort(
      (a, b) =>
        a.original.fecha.localeCompare(b.original.fecha) ||
        orden(a.original) - orden(b.original) ||
        a.sitio - b.sitio ||
        Number(a.i !== a.sitio) - Number(b.i !== b.sitio),
    )
    .map(({ m }) => m);

  const totales = totalesDe(movimientos);
  const saldo = saldoDe(totales);
  const caducidades = [
    ...new Set([...entradas, ...salidas, ...ajustes].flatMap((x) => x.caducidad ?? [])),
  ].sort();
  const sinLote = todos.filter((x) => !claveLote(x.lote ?? '')).length;

  const avisos: AvisoTraza[] = [
    ...(entradas.length ? [] : [{ codigo: 'SIN_ENTRADA' as const }]),
    ...(saldo < 0 ? [{ codigo: 'SALDO_NEGATIVO' as const, unidades: -saldo }] : []),
    // Con todos los lotes, lo normal es que haya varias caducidades, y lo que no tiene lote está incluido.
    ...(clave !== null && caducidades.length > 1
      ? [{ codigo: 'CADUCIDADES_DISTINTAS' as const, caducidades }]
      : []),
    ...(clave !== null && sinLote ? [{ codigo: 'MOVIMIENTOS_SIN_LOTE' as const, movimientos: sinLote }] : []),
  ];

  const lotes = (): Recorrido['lotes'] => {
    const caducidadDe = new Map<string, string | null | undefined>([
      ...[...entradas, ...salidas].map((x) => [x.id, x.caducidad] as const),
      ...ajustes.map((b, i) => [`ajuste-${i + 1}`, b.caducidad] as const),
    ]);
    const porLote = new Map<string, MovimientoTraza[]>();
    for (const m of movimientos) {
      const k = claveLote(m.lote ?? '');
      const ms = porLote.get(k);
      if (ms) ms.push(m);
      else porLote.set(k, [m]);
    }
    return [...porLote]
      .sort(
        ([a, x], [b, y]) =>
          Number(a === '') - Number(b === '') || ultimaFecha(y).localeCompare(ultimaFecha(x)),
      )
      .map(([, ms]) => {
        const t = totalesDe(ms);
        return {
          lote: ms[0]!.lote?.trim() ?? null,
          caducidades: [...new Set(ms.flatMap((m) => caducidadDe.get(m.id) ?? []))].sort(),
          totales: t,
          saldo: saldoDe(t),
        };
      });
  };

  const deGrupo = (g: GrupoTraza) => {
    const ms = movimientos.filter((m) => m.grupo === g);
    const t = totalesDe(ms);
    return {
      grupo: g,
      unidades: t.salidas + t.bajas,
      movimientos: ms.length,
      conFracciones: t.conFracciones,
    };
  };
  const nombres = [...salidas.map((s) => s.nombreFarmaco), ...ajustes.map((b) => b.nombre)];

  return {
    cn: o.cn,
    lote: clave === null ? null : movimientos[0]!.lote!.trim(),
    nombre: entradas.findLast((e) => e.nombreFarmaco)?.nombreFarmaco ?? nombres.findLast(Boolean) ?? '',
    escrituras: clave === null ? [] : [...new Set(movimientos.map((m) => m.lote!.trim()))],
    caducidades,
    origenes: entradas.map((e) => ({
      id: e.id,
      proveedor: e.distribuidor,
      albaran: e.albaran,
      fecha: dia(fechaEntrada(e)),
      unidades: e.unidades,
    })),
    destinos: GRUPOS_TRAZA.filter((g) => g !== 'entrada' && g !== 'alta')
      .map(deGrupo)
      .filter((d) => d.movimientos > 0),
    totales,
    saldo,
    lotes: clave === null ? lotes() : [],
    avisos,
    movimientos,
  };
}

const horaEs = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );

const SALIDAS: GrupoTraza[] = Object.values(GRUPO_SALIDA);
const entregasVigentes = (ms: MovimientoTraza[]) => ms.filter((m) => SALIDAS.includes(m.grupo) && !m.anulado);

const legible = (t: string | null) => !!t?.trim() && t !== ILEGIBLE;
const localizable = (p: Destinatario | undefined) => !!p && (legible(p.telefono) || legible(p.direccion));

/**
 * A quién se entregó cada envase de un recorrido (specs/036), con las `salidas` leídas con los datos del propietario.
 * El documento de identidad no sale de aquí, tampoco enmascarado.
 */
export function destinatariosDe(movimientos: MovimientoTraza[], salidas: Salida[]): DestinatariosResponse {
  const porId = new Map(salidas.map((s) => [s.id, s]));
  const destinatarios: Record<string, Destinatario> = {};
  for (const { id } of movimientos) {
    const s = porId.get(id);
    if (!s) continue;
    const { nombre = null, movil: telefono = null, direccion = null } = s.propietario ?? {};
    const d: Destinatario = {
      nombre,
      telefono,
      direccion: legible(telefono) ? null : direccion,
      rega: s.rega ?? null,
      borrable: !!s.propietario && plantillaDe(s) === 'B' && s.metodoCaptura !== 'importado',
    };
    if (Object.values(d).some(Boolean)) destinatarios[id] = d;
  }
  const resumen = (con: boolean) => {
    const ms = entregasVigentes(movimientos).filter((m) => localizable(destinatarios[m.id]) === con);
    const { salidas: unidades, conFracciones } = totalesDe(ms);
    return { entregas: ms.length, unidades, conFracciones };
  };
  return { destinatarios, localizables: resumen(true), sinLocalizar: resumen(false) };
}

type Destinatarios = DestinatariosResponse['destinatarios'];

/** Personas a avisar: una fila por entrega vigente, también las que no tienen datos. */
export function tablaAvisar(movimientos: MovimientoTraza[], destinatarios: Destinatarios): Tabla {
  return {
    nombre: 'Personas a avisar',
    columnas: [
      'FECHA',
      'UNIDADES',
      'REFERENCIA',
      'MOVIMIENTO',
      'NOMBRE',
      'TELÉFONO',
      'DIRECCIÓN',
      'CÓDIGO REGA',
      'CONTACTO',
    ],
    filas: entregasVigentes(movimientos).map((m) => {
      const d = destinatarios[m.id];
      return [
        fechaEs(m.fecha),
        m.unidadesTexto ?? m.unidades,
        m.referencia,
        textoMovimientoTraza(m),
        d?.nombre ?? PERSONA_NO_IDENTIFICADA,
        d?.telefono ?? null,
        d?.direccion ?? null,
        d?.rega ?? null,
        localizable(d) ? 'Sí' : SIN_CONTACTO,
      ];
    }),
  };
}

/**
 * Informe de un lote en hojas de cálculo: lo mismo que se ve en la pantalla (FR-017). Las personas destinatarias, solo
 * si se pasan (specs/036).
 */
export function tablasTrazabilidad(r: Recorrido, destinatarios?: Destinatarios): Tabla[] {
  const origenes = new Map(r.origenes.map((o) => [o.id, textoOrigenTraza(o)]));
  const columnas = [
    'FECHA',
    'MOVIMIENTO',
    'UNIDADES',
    'LOTE',
    'PROVEEDOR O MOTIVO',
    'REFERENCIA',
    'SE RECETÓ',
    'REGISTRADO POR',
    'ANULADA',
    'IMPORTADO',
  ];
  const persona = (id: string) => {
    const d = destinatarios?.[id];
    const contacto = [d?.telefono, d?.direccion].filter(Boolean).join(' · ');
    return [d?.nombre ?? PERSONA_NO_IDENTIFICADA, contacto || SIN_CONTACTO, d?.rega ?? null];
  };
  const hoja = (nombre: string, grupos: GrupoTraza[], esSalida = false): Tabla => ({
    nombre,
    columnas: [
      ...columnas,
      ...(esSalida ? ['ENTRÓ CON'] : []),
      ...(esSalida && destinatarios ? ['DESTINATARIO', 'CONTACTO', 'CÓDIGO REGA'] : []),
    ],
    filas: r.movimientos
      .filter((m) => grupos.includes(m.grupo))
      .map((m) => [
        fechaEs(m.fecha),
        textoMovimientoTraza(m),
        m.unidadesTexto ?? m.unidades,
        m.lote,
        [m.proveedor, m.motivo].filter(Boolean).join(' · '),
        m.referencia,
        m.prescrito,
        m.empleado,
        m.anulado ? `Sí${m.fechaAnulacion ? `, el ${fechaEs(m.fechaAnulacion)}` : ''}` : 'No',
        m.importado ? 'Sí' : 'No',
        ...(esSalida ? [(m.entradaId && origenes.get(m.entradaId)) || null] : []),
        ...(esSalida && destinatarios ? persona(m.id) : []),
      ]),
  });
  const { totales: t } = r;
  return [
    {
      nombre: 'Resumen',
      columnas: ['DATO', 'VALOR'],
      filas: [
        ['Medicamento', r.nombre],
        ['Código nacional', r.cn],
        ['Lote', r.lote === null ? 'Todos' : r.escrituras.join(', ')],
        ...(r.lote === null ? [] : [['Caducidad', r.caducidades.map(fechaEs).join(', ')]]),
        ['Entradas (envases)', t.entradas],
        ['Altas justificadas (envases)', t.altas],
        ['Salidas (envases)', envasesDe(t)],
        ['Bajas (envases)', t.bajas],
        ['Saldo según los registros (no es el stock actual)', r.saldo],
        ...(destinatarios ? [['Aviso', 'Contiene datos personales']] : []),
        ...r.avisos.map((a) => ['Aviso', textoAvisoTraza(a)]),
        ['Registros conservados desde', fechaEs(r.registrosDesde)],
        ['Generado por', r.generado.por],
        ['Generado el', `${fechaEs(r.generado.at)} ${horaEs(r.generado.at)}`],
      ],
    },
    ...(r.lote === null
      ? [
          {
            nombre: 'Lotes',
            columnas: ['LOTE', 'CADUCIDAD', 'ENTRADAS', 'ALTAS', 'SALIDAS', 'BAJAS', 'SALDO', 'AVISO'],
            filas: r.lotes.map((l) => [
              l.lote ?? 'Sin lote',
              l.caducidades.map(fechaEs).join(', '),
              l.totales.entradas,
              l.totales.altas,
              envasesDe(l.totales),
              l.totales.bajas,
              l.saldo,
              l.lote !== null && l.totales.entradas === 0 ? 'No consta la entrada' : '',
            ]),
          },
        ]
      : []),
    hoja('Entradas', ['entrada', 'alta']),
    hoja('Salidas', SALIDAS, true),
    hoja('Bajas', ['retirada', 'otra_baja']),
  ];
}
