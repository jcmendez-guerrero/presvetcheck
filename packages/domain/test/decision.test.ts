import { describe, expect, it } from 'vitest';
import {
  decidirLinea,
  esAvisoDeLaPropuesta,
  resumenReceta,
  type Candidato,
  type EntradaDecision,
  type FraccionesStock,
} from '../src/decision';
import { incidencia } from '../src/severidad';
import type { Incidencia, LoteStock, MedicamentoInfo } from '../src/tipos';
import { ESPECIE, HOY, RULES, amoxicilina, lote, med, politica, pres } from './builders';

const POL = politica();
const P500 = amoxicilina(500);
const PRES500 = pres({ cn: '570016', nregistro: '1000 ESP', nombre: 'AMOXIVET 500 mg 10 comprimidos' });

function decidir(o: Partial<EntradaDecision> = {}) {
  return decidirLinea({
    linea: 1,
    incidencias: [],
    forzado: null,
    prescrito: { medicamento: P500, presentacion: PRES500, envases: 1 },
    candidatos: [],
    stock: {},
    ctx: {
      especieId: ESPECIE.PERROS,
      especieProduccion: false,
      clase: 'ordinaria',
      indicacion: 'Infecciones de la piel por bacterias sensibles',
      viaPrescritaId: null,
      duracionDias: 5,
    },
    exclusiones: [],
    politica: POL,
    equivalencia: RULES.equivalencia,
    config: { allowPackSizeChange: true, modoSustitucion: 'POST' },
    hoy: HOY,
    reglaVersion: RULES.version,
    ...o,
  });
}

/** Equivalente genérico de otro laboratorio (misma composición, forma, vía, especie e indicación). */
const generico = (o: Partial<MedicamentoInfo> = {}) =>
  amoxicilina(500, {
    nregistro: '3000 ESP',
    nombre: 'GENERICAMOX 500 mg',
    labtitular: 'LABORATORIO B',
    ...o,
  });
const cand = (medicamento: MedicamentoInfo, cn: string, o: Partial<Candidato> = {}): Candidato => ({
  medicamento,
  presentacion: pres({ cn, nregistro: medicamento.nregistro, nombre: `${medicamento.nombre} (${cn})` }),
  ...o,
});

describe('motor de decisión (SPEC §4.3)', () => {
  it('receta completa con stock del CN → DISPENSAR con el lote de caducidad más próxima no caducado', () => {
    const r = decidir({
      stock: {
        '570016': [
          lote({ lote: 'L-TARDE', caducidad: '2028-01-31' }),
          lote({ lote: 'L-PRONTO', caducidad: '2027-03-31' }),
        ],
      },
    });
    expect(r.decision).toBe('DISPENSAR');
    expect(r.evidencias.lotes?.recomendado?.lote).toBe('L-PRONTO');
    expect(r.motivos).toEqual([]);
    expect(r.reglaVersion).toBe(RULES.version);
  });

  it('mismo caso con el lote más próximo caducado → recomienda el siguiente', () => {
    const r = decidir({
      stock: {
        '570016': [
          lote({ lote: 'L-CADUCADO', caducidad: '2026-10-13' }),
          lote({ lote: 'L-OK', caducidad: '2027-03-31' }),
        ],
      },
    });
    expect(r.decision).toBe('DISPENSAR');
    expect(r.evidencias.lotes?.recomendado?.lote).toBe('L-OK');
    expect(r.evidencias.lotes?.excluidos).toEqual([{ lote: 'L-CADUCADO', motivo: 'CADUCADO' }]);
  });

  it('lote que caduca antes del fin del tratamiento → AVISO y propuesta alternativa', () => {
    const r = decidir({
      ctx: {
        especieId: ESPECIE.PERROS,
        especieProduccion: false,
        clase: 'ordinaria',
        indicacion: 'x',
        viaPrescritaId: null,
        duracionDias: 30,
      },
      stock: {
        '570016': [
          lote({ lote: 'L-CORTO', caducidad: '2026-10-20' }),
          lote({ lote: 'L-LARGO', caducidad: '2027-03-31' }),
        ],
      },
    });
    expect(r.decision).toBe('DISPENSAR');
    expect(r.evidencias.lotes?.recomendado?.lote).toBe('L-CORTO');
    expect(r.evidencias.lotes?.alternativaQueCubre?.lote).toBe('L-LARGO');
    expect(r.motivos).toEqual([
      expect.objectContaining({
        code: 'LOTE_CADUCA_ANTES_FIN_TRATAMIENTO',
        severidad: 'AVISO',
        params: { lote: 'L-CORTO', fecha: '20/10/2026' },
      }),
    ]);
  });

  it('Siweb360 no responde → PENDIENTE_STOCK (nunca se recomienda dispensar sin confirmar stock)', () => {
    const r = decidir({ stock: 'NO_DISPONIBLE' });
    expect(r.decision).toBe('PENDIENTE_STOCK');
    expect(r.motivos.map((m) => m.code)).toEqual(['STOCK_NO_DISPONIBLE']);
  });

  describe('bloqueos', () => {
    const duro: Incidencia = incidencia('RECETA_YA_DISPENSADA', POL);
    const forma: Incidencia = incidencia('PRESCRIPCION_SOLO_PA', POL, { linea: 1 });

    it('BLOQUEANTE_DURO → NO_CONFORME no forzable, aunque se pida forzar', () => {
      const r = decidir({
        incidencias: [duro, forma],
        forzado: { codigos: ['PRESCRIPCION_SOLO_PA'], motivo: 'x'.repeat(20) },
      });
      expect(r.decision).toBe('NO_CONFORME');
      expect(r.evidencias.forzable).toBe(false);
    });

    it('BLOQUEANTE_FORMA sin forzar → NO_CONFORME forzable', () => {
      const r = decidir({ incidencias: [forma], stock: { '570016': [lote({ lote: 'L1' })] } });
      expect(r.decision).toBe('NO_CONFORME');
      expect(r.evidencias.forzable).toBe(true);
    });

    it('defecto de forma forzado → se continúa con forzado=true', () => {
      const r = decidir({
        incidencias: [forma],
        forzado: { codigos: ['PRESCRIPCION_SOLO_PA'], motivo: 'El veterinario lo confirma por teléfono' },
        stock: { '570016': [lote({ lote: 'L1' })] },
      });
      expect(r.decision).toBe('DISPENSAR');
      expect(r.evidencias.forzado).toBe(true);
      expect(r.evidencias.codigosForzados).toEqual(['PRESCRIPCION_SOLO_PA']);
      expect(r.motivos.map((m) => m.code)).toContain('PRESCRIPCION_SOLO_PA');
    });

    it('forzado que no cubre todos los defectos de forma → sigue NO_CONFORME', () => {
      const otro = incidencia('FIRMA_FALTA' as never, {
        ...POL,
        rules: { ...POL.rules, incidencias: { ...POL.rules.incidencias, FIRMA_FALTA: 'BLOQUEANTE_FORMA' } },
      });
      const r = decidir({
        incidencias: [forma, otro],
        forzado: { codigos: ['PRESCRIPCION_SOLO_PA'], motivo: 'x'.repeat(20) },
      });
      expect(r.decision).toBe('NO_CONFORME');
      expect(r.evidencias.forzable).toBe(true);
    });
  });

  describe('regla de formato y concentración (§4.3.1)', () => {
    const p250 = amoxicilina(250);
    const p1000 = amoxicilina(1000);
    const p200 = amoxicilina(200);

    it('prescrito 500 mg × 10, stock 250 mg × 10 → 2 envases (5.000 mg) con nota de administración', () => {
      const r = decidir({
        candidatos: [cand(p250, '570250')],
        stock: { '570250': [lote({ lote: 'L250' })] },
      });
      expect(r.decision).toBe('DISPENSAR_CON_AVISO');
      expect(r.evidencias.alternativaFormato?.envases).toBe(2);
      expect(r.evidencias.alternativaFormato?.formato.totalPrescrito?.toString()).toBe('5000');
      expect(r.evidencias.alternativaFormato?.nota).toBe(
        'Este envase es de 250 mg: administre 2 comprimidos por cada toma de 500 mg indicada por su veterinario',
      );
      expect(r.motivos.map((m) => m.code)).toEqual(['CAMBIO_CONCENTRACION']);
    });

    it('stock 1.000 mg → descartado (CONCENTRACION_SUPERIOR)', () => {
      const r = decidir({
        candidatos: [cand(p1000, '571000')],
        stock: { '571000': [lote({ lote: 'L1000' })] },
      });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.alternativasDescartadas).toEqual([
        expect.objectContaining({ cn: '571000', motivos: ['CONCENTRACION_SUPERIOR'] }),
      ]);
    });

    it('prescrito 500 mg; stock 200 mg → AVISO de dosis no ajustable con unidades enteras', () => {
      const r = decidir({
        candidatos: [cand(p200, '570200')],
        stock: { '570200': [lote({ lote: 'L200' })] },
      });
      expect(r.decision).toBe('DISPENSAR_CON_AVISO');
      expect(r.motivos.map((m) => m.code)).toEqual(['DOSIS_NO_AJUSTABLE', 'CAMBIO_CONCENTRACION']);
      expect(r.evidencias.alternativaFormato?.envases).toBe(2); // 4.000 mg ≤ 5.000 mg
    });

    it('mismo medicamento con envase de 20 → cantidad superior; envase de 5 → cambio de formato (2 envases)', () => {
      const env20 = {
        medicamento: P500,
        presentacion: pres({ cn: '570020', nregistro: '1000 ESP', contenido: '20' }),
      };
      const env5 = {
        medicamento: P500,
        presentacion: pres({ cn: '570005', nregistro: '1000 ESP', contenido: '5' }),
      };
      const r = decidir({
        candidatos: [env20, env5],
        stock: { '570020': [lote({ lote: 'A' })], '570005': [lote({ lote: 'B' })] },
      });
      expect(r.decision).toBe('DISPENSAR_CON_AVISO');
      expect(r.evidencias.alternativaFormato?.cn).toBe('570005');
      expect(r.evidencias.alternativaFormato?.envases).toBe(2);
      expect(r.motivos.map((m) => m.code)).toEqual(['CAMBIO_FORMATO']);
      expect(r.evidencias.alternativasDescartadas).toEqual([
        expect.objectContaining({ cn: '570020', motivos: ['CANTIDAD_SUPERIOR'] }),
      ]);
    });

    it('se prefiere el cambio de formato al de concentración', () => {
      const env5 = {
        medicamento: P500,
        presentacion: pres({ cn: '570005', nregistro: '1000 ESP', contenido: '5' }),
      };
      const r = decidir({
        candidatos: [cand(p250, '570250'), env5],
        stock: { '570250': [lote({ lote: 'A' })], '570005': [lote({ lote: 'B' })] },
      });
      expect(r.evidencias.alternativaFormato?.cn).toBe('570005');
    });

    it('ALLOW_PACK_SIZE_CHANGE=false → no se propone otro formato', () => {
      const r = decidir({
        candidatos: [cand(p250, '570250')],
        stock: { '570250': [lote({ lote: 'L250' })] },
        config: { allowPackSizeChange: false, modoSustitucion: 'POST' },
      });
      expect(r.decision).toBe('PEDIR');
    });

    it.each([
      ['de otro laboratorio', { nregistro: '4250 ESP', labtitular: 'LABORATORIO C' }],
      [
        'del mismo laboratorio pero otro medicamento',
        { nregistro: '4251 ESP', nombre: 'OTRAMOX 250 mg COMPRIMIDOS' },
      ],
    ])('menor concentración %s → nunca se propone (ni formato ni sustitución): PEDIR', (_n, o) => {
      const otro = amoxicilina(250, o);
      const r = decidir({ candidatos: [cand(otro, '590250')], stock: { '590250': [lote({ lote: 'X' })] } });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.sustitutos).toEqual([]);
      expect(r.evidencias.descartados[0]?.motivos).toContain('CONCENTRACION_DISTINTA');
    });
  });

  describe('sustitución (§4.4)', () => {
    it('sin stock, prescripción excepcional → PEDIR sin evaluar equivalentes', () => {
      const r = decidir({
        ctx: {
          especieId: ESPECIE.PERROS,
          especieProduccion: false,
          clase: 'excepcional',
          indicacion: 'x',
          viaPrescritaId: null,
          duracionDias: null,
        },
        candidatos: [cand(generico(), '580001')],
        stock: { '580001': [lote({ lote: 'G1' })] },
      });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.sustitucionBloqueada).toEqual(['SUSTITUCION_PROHIBIDA_EXCEPCIONAL']);
      expect(r.evidencias.sustitutos).toEqual([]);
      expect(r.evidencias.descartados).toEqual([]);
      expect(r.evidencias.pedido?.equivalentes).toEqual([]);
    });

    it('sin stock, clase no indicada → PEDIR (se bloquea la sustitución)', () => {
      const r = decidir({
        ctx: {
          especieId: ESPECIE.PERROS,
          especieProduccion: false,
          clase: null,
          indicacion: 'x',
          viaPrescritaId: null,
          duracionDias: null,
        },
      });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.sustitucionBloqueada).toEqual(['SUSTITUCION_PROHIBIDA_CLASE_NO_INDICADA']);
    });

    it.each`
      descripcion                 | prescrito                 | exclusiones                                                           | motivo
      ${'inmunológico'}           | ${{ inmunologico: true }} | ${[]}                                                                 | ${'SUSTITUCION_PROHIBIDA_INMUNOLOGICO'}
      ${'biológico'}              | ${{ biologico: true }}    | ${[]}                                                                 | ${'SUSTITUCION_PROHIBIDA_BIOLOGICO'}
      ${'excluido por nregistro'} | ${{}}                     | ${[{ nregistro: '1000 ESP', pa_id: null, motivo: 'm', fuente: 'f' }]} | ${'SUSTITUCION_PROHIBIDA_EXCLUSION'}
      ${'excluido por PA'}        | ${{}}                     | ${[{ nregistro: null, pa_id: 161, motivo: 'm', fuente: 'f' }]}        | ${'SUSTITUCION_PROHIBIDA_EXCLUSION'}
    `('sin stock, $descripcion → PEDIR', ({ prescrito, exclusiones, motivo }) => {
      const r = decidir({
        prescrito: { medicamento: amoxicilina(500, prescrito), presentacion: PRES500, envases: 1 },
        exclusiones,
        candidatos: [cand(generico(), '580001')],
        stock: { '580001': [lote({ lote: 'G1' })] },
      });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.sustitucionBloqueada).toEqual([motivo]);
    });

    it('sin stock, equivalente (composición, forma, vía, especie e indicación) con stock → SUSTITUIR', () => {
      const r = decidir({
        candidatos: [cand(generico(), '580001')],
        stock: { '580001': [lote({ lote: 'G1', caducidad: '2027-05-31' })] },
      });
      expect(r.decision).toBe('SUSTITUIR');
      expect(r.evidencias.sustitutos[0]).toMatchObject({
        cn: '580001',
        origen: 'EQUIVALENTE',
        modo: 'POST',
        caducidadFefo: '2027-05-31',
      });
      expect(r.evidencias.sustitutos[0]?.equivalencia.indicacion).toBe('COINCIDE');
      expect(r.motivos.map((m) => m.code)).toEqual(['SUSTITUCION']);
    });

    // Prescrito: 1 envase de 140. El sustituto puede ser igual o menor, nunca más de lo que falta (specs/033, US6).
    const P140 = pres({ cn: '570140', nregistro: '1000 ESP', contenido: '140' });
    const P14 = pres({ cn: '570014', nregistro: '1000 ESP', contenido: '14' });
    const deOtro = (cn: string, contenido: string | null) => ({
      medicamento: generico(),
      presentacion: pres({ cn, nregistro: '3000 ESP', contenido }),
    });
    const entregado = (medicamento: MedicamentoInfo, presentacion: typeof P14, envases: number) => ({
      cn: presentacion.cn,
      medicamento,
      presentacion,
      envases,
      unidadesForma: 0,
    });
    const G14 = deOtro('580014', '14');
    it.each<[string, EntradaDecision['entregado'], Record<string, number>]>([
      ['sin entregas', [], { '580140': 1, '580014': 10 }],
      ['3 de 14 del mismo laboratorio', [entregado(P500, P14, 3)], { '580014': 7 }],
      [
        '3 de 14 del mismo laboratorio y 5 de 14 de otro',
        [entregado(P500, P14, 3), entregado(G14.medicamento, G14.presentacion, 5)],
        { '580014': 2 },
      ],
    ])('otro laboratorio, %s: caben los envases que faltan', (_n, previas, esperado) => {
      const r = decidir({
        prescrito: { medicamento: P500, presentacion: P140, envases: 1 },
        candidatos: [deOtro('580140', '140'), G14, deOtro('580280', '280')],
        entregado: previas ?? [],
        stock: Object.fromEntries(
          ['580140', '580014', '580280'].map((cn) => [cn, [lote({ lote: cn, disponible: 20 })]]),
        ),
      });
      expect(r.decision).toBe('SUSTITUIR');
      expect(Object.fromEntries(r.evidencias.sustitutos.map((s) => [s.cn, s.envases]))).toEqual(esperado);
      expect(r.evidencias.descartados).toContainEqual(
        expect.objectContaining({ cn: '580280', motivos: ['CANTIDAD_SUPERIOR'] }),
      );
    });

    it('otro laboratorio solo con un envase mayor → PEDIR; sin contenido conocido → revisar a mano', () => {
      const con = (contenido: string | null) =>
        decidir({
          prescrito: { medicamento: P500, presentacion: P14, envases: 1 },
          candidatos: [deOtro('580140', contenido)],
          stock: { '580140': [lote({ lote: 'G' })] },
        });
      expect(con('140').decision).toBe('PEDIR');
      expect(con('140').evidencias.pedido?.equivalentes).toEqual([]);
      expect(con(null).decision).toBe('PEDIR');
      expect(con(null).evidencias.revisarManual).toEqual([
        expect.objectContaining({ cn: '580140', motivos: ['CANTIDAD_NO_NORMALIZABLE'] }),
      ]);
    });

    it('equivalentes ordenados: caducidad FEFO más lejana y después menor precio de coste', () => {
      const r = decidir({
        candidatos: [
          cand(generico({ nregistro: 'G-A' }), '580001', { precioCoste: '9.0000' }),
          cand(generico({ nregistro: 'G-B' }), '580002', { precioCoste: '5.0000' }),
          cand(generico({ nregistro: 'G-C' }), '580003', { precioCoste: '1.0000' }),
          cand(generico({ nregistro: 'G-D' }), '580004'),
        ],
        stock: {
          '580001': [lote({ lote: 'A', caducidad: '2028-01-31' })],
          '580002': [lote({ lote: 'B', caducidad: '2028-01-31' })],
          '580003': [lote({ lote: 'C', caducidad: '2027-01-31' })],
          '580004': [lote({ lote: 'D', caducidad: '2028-01-31' })],
        },
      });
      expect(r.evidencias.sustitutos.map((s) => s.cn)).toEqual(['580002', '580001', '580004', '580003']);
    });

    it('lotes sin caducidad van detrás en el orden de sustitutos', () => {
      const r = decidir({
        candidatos: [
          cand(generico({ nregistro: 'G-A' }), '580001'),
          cand(generico({ nregistro: 'G-B' }), '580002'),
        ],
        stock: {
          '580001': [lote({ lote: 'A', caducidad: null })],
          '580002': [lote({ lote: 'B', caducidad: '2027-01-31' })],
        },
      });
      expect(r.evidencias.sustitutos.map((s) => s.cn)).toEqual(['580002', '580001']);
    });

    it.each`
      descripcion                 | cambio                                                                                                                                        | motivo
      ${'distinta concentración'} | ${{ composicion: { pas: [{ paId: 161, nombre: 'AMOXICILINA', cantidad: '600', unidad: 'mg' }], porCantidad: '1', porUnidad: 'Comprimido' } }} | ${'CONCENTRACION_DISTINTA'}
      ${'distinta forma'}         | ${{ formaId: 99 }}                                                                                                                            | ${'FORMA_DISTINTA'}
      ${'distinta especie'}       | ${{ especieIds: [ESPECIE.GATOS] }}                                                                                                            | ${'ESPECIE_NO_AUTORIZADA'}
      ${'distinta vía'}           | ${{ viaIds: [41] }}                                                                                                                           | ${'VIA_NO_AUTORIZADA'}
      ${'distinta indicación'}    | ${{ indicaciones: [{ especieId: null, texto: 'Mastitis clínica en vacas' }] }}                                                                | ${'INDICACION_NO_COINCIDE'}
      ${'distinta composición'}   | ${{ composicion: { pas: [{ paId: 999, nombre: 'X', cantidad: '500', unidad: 'mg' }], porCantidad: '1', porUnidad: 'Comprimido' } }}           | ${'COMPOSICION_DISTINTA'}
      ${'no comercializado'}      | ${{ comerc: false }}                                                                                                                          | ${'NO_COMERCIALIZADO'}
      ${'suspendido'}             | ${{ estado: 'suspendido' }}                                                                                                                   | ${'NO_AUTORIZADO'}
    `('equivalente con $descripcion → descartado con motivo', ({ cambio, motivo }) => {
      const r = decidir({
        candidatos: [cand(generico(cambio), '580001')],
        stock: { '580001': [lote({ lote: 'G1' })] },
      });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.descartados[0]?.motivos).toContain(motivo);
    });

    it('nunca se sustituye por un medicamento de uso humano', () => {
      const r = decidir({
        candidatos: [cand(generico({ usoHumano: true }), '580001')],
        stock: { '580001': [lote({ lote: 'G1' })] },
      });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.descartados).toEqual([expect.objectContaining({ motivos: ['USO_HUMANO'] })]);
    });

    it('especie productora: equivalente con tiempo de espera mayor → descartado', () => {
      const prescrito = amoxicilina(500, {
        especieIds: [ESPECIE.BOVINO],
        tiemposEspera: [{ especieId: ESPECIE.BOVINO, tejido: 'Carne', dias: 10, noAplica: false }],
      });
      const sustituto = generico({
        especieIds: [ESPECIE.BOVINO],
        tiemposEspera: [{ especieId: ESPECIE.BOVINO, tejido: 'Carne', dias: 14, noAplica: false }],
      });
      const r = decidir({
        prescrito: { medicamento: prescrito, presentacion: PRES500, envases: 1 },
        ctx: {
          especieId: ESPECIE.BOVINO,
          especieProduccion: true,
          clase: 'ordinaria',
          indicacion: 'Infecciones de la piel',
          viaPrescritaId: null,
          duracionDias: null,
        },
        candidatos: [cand(sustituto, '580001')],
        stock: { '580001': [lote({ lote: 'G1' })] },
      });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.descartados[0]?.motivos).toContain('TIEMPO_ESPERA_SUPERIOR');
    });

    it('indicación PROBABLE → se propone con aprobación previa del garante (modo PRE)', () => {
      const r = decidir({
        ctx: {
          especieId: ESPECIE.PERROS,
          especieProduccion: false,
          clase: 'ordinaria',
          indicacion: 'Infecciones de piel y otitis externa',
          viaPrescritaId: null,
          duracionDias: null,
        },
        candidatos: [cand(generico(), '580001')],
        stock: { '580001': [lote({ lote: 'G1' })] },
      });
      expect(r.decision).toBe('SUSTITUIR');
      expect(r.evidencias.sustitutos[0]?.equivalencia.indicacion).toBe('PROBABLE');
      expect(r.evidencias.sustitutos[0]?.modo).toBe('PRE');
    });

    it('cantidades no normalizables → "revisar manualmente", no se propone solo', () => {
      const raro = generico({
        composicion: {
          pas: [{ paId: 161, nombre: 'AMOXICILINA', cantidad: '500', unidad: 'mg' }],
          porCantidad: '1',
          porUnidad: 'Unidad rara',
        },
      });
      const r = decidir({ candidatos: [cand(raro, '580001')], stock: { '580001': [lote({ lote: 'G1' })] } });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.revisarManual).toEqual([expect.objectContaining({ cn: '580001' })]);
    });

    it('equivalentes sin stock → PEDIR con la lista de equivalentes', () => {
      const r = decidir({ candidatos: [cand(generico(), '580001')], stock: {} });
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.pedido?.equivalentes.map((e) => e.cn)).toEqual(['580001']);
      expect(r.evidencias.pedido?.cn).toBe('570016');
    });

    it('sin equivalentes → PEDIR el prescrito', () => {
      const r = decidir();
      expect(r.decision).toBe('PEDIR');
      expect(r.evidencias.pedido).toMatchObject({ cn: '570016', equivalentes: [] });
    });
  });

  it('resumen de la receta = peor estado de sus líneas', () => {
    expect(resumenReceta(['DISPENSAR', 'PEDIR', 'DISPENSAR_CON_AVISO'])).toBe('PEDIR');
    expect(resumenReceta(['DISPENSAR', 'NO_CONFORME'])).toBe('NO_CONFORME');
    expect(resumenReceta([])).toBeNull();
  });

  it('el aviso de stock ilimitado del adaptador acompaña a la decisión', () => {
    const r = decidir({
      avisosStock: [incidencia('STOCK_ILIMITADO_CONFIGURACION', POL, { params: { sku: 'X' } })],
      stock: { '570016': [lote({ lote: 'L' })] },
    });
    expect(r.motivos.map((m) => m.code)).toEqual(['STOCK_ILIMITADO_CONFIGURACION']);
  });

  it('el prescrito ya incluido entre los candidatos no se trata como sustituto', () => {
    const r = decidir({
      candidatos: [
        { medicamento: P500, presentacion: pres({ cn: '570099', nregistro: '1000 ESP', contenido: '100' }) },
      ],
      stock: {},
    });
    expect(r.decision).toBe('PEDIR');
    expect(r.evidencias.sustitutos).toEqual([]);
  });

  it('no se pone el psicótropo como evidencia si no lo es', () => {
    expect(decidir().evidencias.psicotropo).toBe(false);
    expect(
      decidir({ prescrito: { medicamento: med({ psicotropo: true }), presentacion: PRES500, envases: 1 } })
        .evidencias.psicotropo,
    ).toBe(true);
  });
});

describe('fracciones sin envase completo (specs/031)', () => {
  const FRACC = pres({
    ...PRES500,
    fraccionable: true,
    fracciones: '3 fracciones de 10 comprimidos (1 blister)',
    contenido: '30',
  });
  const formato = (o: Partial<LoteStock> = {}, variantId = 11) => ({
    variantId,
    sku: `LAB-0001-CN570016-V${variantId}`,
    formato: variantId === 11 ? 'comprimido' : 'blíster 10 comprimidos',
    contenido: variantId === 11 ? 1 : 10,
    lotes: [lote({ lote: `F${variantId}`, variantId, ...o })],
  });
  const fracciones = (o: Partial<FraccionesStock> = {}): FraccionesStock => ({
    estado: 'OK',
    formatos: [formato(), formato({ disponible: 2 }, 12)],
    porClasificar: 0,
    ...o,
  });
  const prescrito = (presentacion = FRACC, unidadesForma: number | null = null) => ({
    medicamento: P500,
    presentacion,
    envases: 1,
    unidadesForma,
  });
  const codigos = (r: ReturnType<typeof decidir>) => r.motivos.map((m) => m.code);
  const conEquivalente = {
    candidatos: [cand(generico(), '580001')],
    stock: { '580001': [lote({ lote: 'G1' })] },
  };

  it('0 cajas y dos formatos → DISPENSAR_FRACCION, cada formato por separado', () => {
    const r = decidir({ prescrito: prescrito(), fracciones: fracciones() });
    expect(r.decision).toBe('DISPENSAR_FRACCION');
    expect(codigos(r)).toEqual(['FRACCION_SIN_ENVASE_COMPLETO']);
    expect(r.evidencias.fraccion).toMatchObject({
      autorizada: true,
      prescritas: 30,
      unidadesCaja: 30,
      formatos: [
        { variantId: 11, disponible: 5, lotes: { recomendado: { lote: 'F11' } } },
        { variantId: 12, disponible: 2 },
      ],
    });
  });

  it('se propone antes que un equivalente; si el propietario no la quiere, se sustituye', () => {
    const e = { prescrito: prescrito(FRACC, 10), fracciones: fracciones(), ...conEquivalente };
    expect(decidir(e).decision).toBe('DISPENSAR_FRACCION');
    const r = decidir({ ...e, omitirFraccion: true });
    expect(r.decision).toBe('SUSTITUIR');
    expect(r.evidencias.fraccion?.formatos).toHaveLength(2);
    expect(r.evidencias.fraccion?.prescritas).toBe(10);
  });

  it('caducadas o agotadas → no se proponen', () => {
    const r = decidir({
      prescrito: prescrito(),
      fracciones: fracciones({
        formatos: [formato({ caducidad: '2026-10-13' }), formato({ disponible: 0 }, 12)],
      }),
    });
    expect(r.decision).toBe('PEDIR');
    expect(codigos(r)).toEqual([]);
  });

  it.each([
    [false, 'FRACCION_NO_AUTORIZADA'],
    [null, 'FRACCION_AUTORIZACION_NO_CONSTA'],
  ])('autorización %s → no se propone y se explica', (fraccionable, code) => {
    const r = decidir({ prescrito: prescrito({ ...FRACC, fraccionable }), fracciones: fracciones() });
    expect(r.decision).toBe('PEDIR');
    expect(codigos(r)).toEqual([code]);
    expect(r.evidencias.fraccion?.autorizada).toBe(fraccionable);
  });

  it('fracciones no leídas → se avisa y se sigue; cajas no leídas → PENDIENTE_STOCK', () => {
    const noLeidas = fracciones({ estado: 'NO_DISPONIBLE', formatos: [] });
    const r = decidir({ prescrito: prescrito(), fracciones: noLeidas });
    expect(r.decision).toBe('PEDIR');
    expect(codigos(r)).toEqual(['FRACCIONES_NO_COMPROBADAS']);
    expect(
      decidir({ prescrito: prescrito(), fracciones: fracciones(), stock: 'NO_DISPONIBLE' }).decision,
    ).toBe('PENDIENTE_STOCK');
  });

  it('productos por clasificar: se cuentan, no se usan', () => {
    const r = decidir({
      prescrito: prescrito({ ...PRES500 }),
      fracciones: fracciones({ formatos: [], porClasificar: 2 }),
    });
    expect(r.decision).toBe('PEDIR');
    expect(r.evidencias.fraccion).toMatchObject({ porClasificar: 2, prescritas: null });
  });

  it('con cajas, la decisión y los avisos son los de antes', () => {
    const stock = { '570016': [lote({ lote: 'CAJA' })] };
    const antes = decidir({ stock });
    const r = decidir({ stock, prescrito: prescrito(), fracciones: fracciones() });
    expect([r.decision, r.motivos, r.evidencias.lotes]).toEqual([
      antes.decision,
      antes.motivos,
      antes.evidencias.lotes,
    ]);
    expect(antes.evidencias.fraccion).toBeUndefined();
  });

  it('en el resumen de la receta pesa menos que un cambio de formato', () => {
    expect(resumenReceta(['DISPENSAR', 'DISPENSAR_FRACCION'])).toBe('DISPENSAR_FRACCION');
    expect(resumenReceta(['DISPENSAR_FRACCION', 'DISPENSAR_CON_AVISO'])).toBe('DISPENSAR_CON_AVISO');
  });
});

describe('presentaciones que se pueden elegir (specs/033)', () => {
  const env = (contenido: string | null, cn: string, m = P500) => ({
    medicamento: m,
    presentacion: pres({ cn, nregistro: m.nregistro, contenido, nombre: `${m.nombre} × ${contenido}` }),
  });
  const P100 = { ...env('100', '570100'), envases: 1 };
  const e10 = env('10', '570010');
  const e20 = env('20', '570021');
  const e200 = env('200', '570200');
  const stock = { '570100': [lote({ lote: 'GRANDE' })], '570010': [lote({ lote: 'PEQ', disponible: 5 })] };
  const base = { prescrito: P100, candidatos: [e200, e10, e20], stock };
  const lista = (o: Partial<EntradaDecision> = {}) => decidir({ ...base, ...o }).evidencias.presentaciones!;
  const dado = (x: ReturnType<typeof env>, envases: number, unidadesForma = 0) => ({
    cn: x.presentacion.cn,
    ...x,
    envases,
    unidadesForma,
  });
  const defecto = (l: ReturnType<typeof lista>) => l.find((x) => x.porDefecto)?.cn;

  it('con el prescrito en existencias, la decisión no cambia y se ofrecen los demás tamaños', () => {
    const r = decidir(base);
    expect(r.decision).toBe('DISPENSAR');
    expect(r.evidencias.lotes?.recomendado?.lote).toBe('GRANDE');
    const l = r.evidencias.presentaciones!;
    // La prescrita, las válidas de mayor a menor y, al final, la que supera lo recetado.
    expect(l.map((x) => [x.cn, x.tipo, x.restantes, x.disponible])).toEqual([
      ['570100', 'MISMA_PRESENTACION', 1, 5],
      ['570021', 'CAMBIO_FORMATO', 5, 0],
      ['570010', 'CAMBIO_FORMATO', 10, 5],
      ['570200', 'CAMBIO_FORMATO', 0, 0],
    ]);
    expect(defecto(l)).toBe('570100');
    expect(l[2]).toMatchObject({ motivos: [], avisos: ['CAMBIO_FORMATO'], contenido: '10 Comprimido' });
    expect(l[2]!.lotes?.recomendado?.lote).toBe('PEQ');
    expect(l[3]).toMatchObject({ motivos: ['CANTIDAD_SUPERIOR'], avisos: ['CAMBIO_FORMATO'], lotes: null });
  });

  it('entrega pasada: ni existencias ni lotes', () => {
    const l = lista({ entregaPasada: true });
    expect(l.every((x) => x.disponible === null && x.lotes === null)).toBe(true);
  });

  it('sin poder calcular la cantidad, no se puede elegir y dice por qué', () => {
    const l = lista({ candidatos: [env(null, '570000')] });
    expect(l[1]).toMatchObject({ restantes: 0, motivos: ['CANTIDAD_NO_NORMALIZABLE'], contenido: null });
  });

  it('otro laboratorio no aparece; el cambio de formato desactivado deja solo la prescrita', () => {
    expect(lista({ candidatos: [cand(generico(), '580500'), e10] }).map((x) => x.cn)).toEqual([
      '570100',
      '570010',
    ]);
    const solo = lista({ config: { allowPackSizeChange: false, modoSustitucion: 'POST' } });
    expect(solo.map((x) => x.cn)).toEqual(['570100']);
  });

  it('si el prescrito ya no cabe, viene elegida la primera que cabe y tiene existencias', () => {
    const l = lista({ entregado: [dado(e10, 3)] });
    expect(l.map((x) => [x.cn, x.restantes])).toEqual([
      ['570100', 0],
      ['570021', 3],
      ['570010', 7],
      ['570200', 0],
    ]);
    expect(defecto(l)).toBe('570010');
    expect(defecto(lista({ entregado: [dado(P100, 1)] }))).toBeUndefined();
  });

  it('una fracción a medias deja elegido el envase prescrito para seguir fraccionando', () => {
    const fraccionable = {
      ...P100,
      presentacion: { ...P100.presentacion, fraccionable: true },
      unidadesForma: 40,
    };
    const l = lista({ prescrito: fraccionable, entregado: [dado(P100, 0, 20)] });
    expect(l[0]).toMatchObject({ restantes: 0, admiteFraccion: true, porDefecto: true });
  });

  it('sin el prescrito se propone lo de hoy, descontando lo entregado, y se puede elegir otra', () => {
    const s = { '570010': stock['570010'], '570021': [lote({ lote: 'VEINTE' })] };
    const r = decidir({ ...base, stock: s, entregado: [dado(e10, 1)] });
    expect(r.decision).toBe('DISPENSAR_CON_AVISO');
    expect(r.evidencias.alternativaFormato).toMatchObject({ cn: '570010', envases: 5 });
    expect(defecto(r.evidencias.presentaciones!)).toBe('570010');
    expect(r.evidencias.presentaciones!.map((x) => x.cn)).toContain('570021');
  });

  it('una alternativa de la que ya no cabe ningún envase no se propone; pasa a la siguiente', () => {
    const soloVeinte = { ...base, stock: { '570021': [lote({ lote: 'VEINTE' })] } };
    expect(decidir({ ...soloVeinte, entregado: [dado(e10, 9)] }).decision).toBe('PEDIR');
    const ambas = { ...base, stock: { ...soloVeinte.stock, '570010': stock['570010'] } };
    expect(decidir({ ...ambas, entregado: [dado(e10, 9)] }).evidencias.alternativaFormato).toMatchObject({
      cn: '570010',
      envases: 1,
    });
  });

  it('de un psicótropo cabe un solo envase, sea del tamaño que sea', () => {
    const psico = { ...P500, psicotropo: true };
    const conPsico = <T extends { medicamento: typeof P500 }>(x: T): T => ({ ...x, medicamento: psico });
    const o = { prescrito: conPsico(P100), candidatos: [conPsico(e10), conPsico(e20)] };
    expect(lista(o).map((x) => x.restantes)).toEqual([1, 1, 1]);
    const tras = lista({ ...o, entregado: [dado(conPsico(e10), 1)] });
    expect(tras.map((x) => x.restantes)).toEqual([0, 0, 0]);
  });

  it('con todo entregado no se propone pedir ni sustituir', () => {
    const r = decidir({ ...base, stock: { '570010': stock['570010'] }, entregado: [dado(e10, 10)] });
    expect(r.decision).toBe('DISPENSAR_CON_AVISO');
    expect(r.evidencias.alternativaFormato?.envases).toBe(0);
  });

  it('la alternativa de hoy con otro nombre comercial del mismo laboratorio se mantiene', () => {
    const otroNombre = env(
      '10',
      '570777',
      amoxicilina(500, { nregistro: '7777 ESP', nombre: 'OTRONOMBRE 500 mg' }),
    );
    const r = decidir({ ...base, candidatos: [otroNombre], stock: { '570777': [lote({ lote: 'X' })] } });
    expect(r.decision).toBe('DISPENSAR_CON_AVISO');
    expect(r.evidencias.presentaciones!.map((x) => x.cn)).toEqual(['570100', '570777']);
  });

  it('solo hay presentaciones que elegir cuando la línea se puede dispensar', () => {
    expect(decidir({ stock: {} }).evidencias.presentaciones).toBeUndefined();
    expect(decidir({ stock: 'NO_DISPONIBLE' }).evidencias.presentaciones).toBeUndefined();
  });

  it('distingue los avisos que solo valen para la propuesta', () => {
    const lotes = { avisos: [{ code: 'LOTE_CADUCA_ANTES_FIN_TRATAMIENTO' as const, params: {} }] };
    expect(esAvisoDeLaPropuesta('CAMBIO_FORMATO', undefined)).toBe(true);
    expect(esAvisoDeLaPropuesta('LOTE_CADUCA_ANTES_FIN_TRATAMIENTO', lotes)).toBe(true);
    expect(esAvisoDeLaPropuesta('PSICOTROPO', lotes)).toBe(false);
  });
});
