import { beforeEach, describe, expect, it } from 'vitest';
import { and, desc, eq } from 'drizzle-orm';
import {
  auditEvent,
  cimavetPresentacion,
  conciliacion,
  dispensacion,
  outbox,
  pedidoPendiente,
  receta,
  recetaLinea,
  siwebVariantMap,
  ticketDemo,
} from '@mmx/db';
import type { RecetaConfirmadaInput } from '@mmx/shared';
import {
  ACTIVA,
  altaManual,
  api,
  confirmar,
  crearReceta,
  datosManuales,
  entorno,
  recetaCorrecta,
} from './entorno';

/**
 * Entregar otro tamaño del mismo medicamento (specs/033). CLAVUBAY (1868 ESP) tiene envases de 10 (570016), 20 (570017),
 * 25 (570018) y 100 comprimidos (570019): recetar 1 de 100 y entregar de 10 repite el caso de 1 de 140 y de 14.
 */
const DE10 = '570016';
const DE20 = '570017';
const DE100 = '570019';
const EN_STOCK = Object.fromEntries(
  [DE10, DE20, '570018', DE100].map((cn) => [
    cn,
    [
      { lote: `T-${cn}`, caducidad: '2028-06-30', disponible: 10 },
      { lote: `P-${cn}`, caducidad: '2027-06-30', disponible: 10 },
    ],
  ]),
);
const FORMACION = { RETROSPECTIVE_DISPENSATION_MODE: 'enabled' };
const FORZAR_SIN_VENTA = {
  codigos: ['SIN_MOVIMIENTO_STOCK_RETROSPECTIVO'],
  motivo: 'Venta de formación sin ticket en Siweb360',
  aceptaRiesgos: true,
};

type E = Awaited<ReturnType<typeof entorno>>;
type Linea = Partial<RecetaConfirmadaInput['lineas'][number]>;
let e: E;
const vivo = async (o: Parameters<typeof entorno>[0] = {}) => (e = await entorno({ stock: EN_STOCK, ...o }));
const formacion = async (stock: Record<string, never[]> = {}) =>
  (e = await entorno({ config: FORMACION, stock }));

/** Receta confirmada con 1 envase de 100, salvo cambios en la línea. */
async function recetaDe(linea: Linea = {}, dosLineas = false) {
  const id = await crearReceta(e.app);
  await confirmar(e.app, id, (r) => {
    const c = recetaCorrecta()(r);
    const l = { ...c.lineas[0]!, cn: DE100, ...linea };
    return { ...c, lineas: dosLineas ? [l, { ...l, orden: 2 }] : [l] };
  });
  return id;
}
const envases = (cn: string, unidades: number, lote = `P-${cn}`) => [
  { lote, caducidad: '2027-06-30', unidades, metodoCaptura: 'manual', cnEscaneado: cn },
];
const entregar = (id: string, cn: string, unidades: number, o: Record<string, unknown> = {}) =>
  api(e.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
    conReceta: true,
    recetaId: id,
    lineaOrden: 1,
    cn,
    envases: envases(cn, unidades),
    confirmaCambioFormato: true,
    ...o,
  });
const entregarPasada = (id: string, cn: string, unidades: number, o: Record<string, unknown> = {}) =>
  entregar(id, cn, unidades, {
    modo: 'retrospectivo',
    fechaOriginal: '2026-10-13',
    forzado: FORZAR_SIN_VENTA,
    ...o,
  });
const estados = async (id: string) =>
  (
    await e.h.db
      .select({ estado: recetaLinea.estado })
      .from(recetaLinea)
      .where(eq(recetaLinea.recetaId, id))
      .orderBy(recetaLinea.orden)
  ).map((x) => x.estado);
const estadoReceta = async (id: string) =>
  (await e.h.db.select({ estado: receta.estado }).from(receta).where(eq(receta.id, id)))[0]!.estado;
const salida = async (r: { json: { dispensaciones: string[] } }) =>
  (await e.h.db.select().from(dispensacion).where(eq(dispensacion.id, r.json.dispensaciones[0]!)))[0]!;
const auditoria = async (id: string) => {
  const [l] = await e.h.db
    .select({ id: recetaLinea.id })
    .from(recetaLinea)
    .where(and(eq(recetaLinea.recetaId, id), eq(recetaLinea.orden, 1)));
  const [a] = await e.h.db
    .select()
    .from(auditEvent)
    .where(and(eq(auditEvent.accion, 'dispensar'), eq(auditEvent.entidadId, l!.id)))
    .orderBy(desc(auditEvent.seq))
    .limit(1);
  return a!.despues as Record<string, unknown>;
};
const evaluar = async (id: string, cuerpo: object = {}) =>
  (await api(e.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, cuerpo)).json.lineas[0].resultado;
const opcion = (r: { evidencias: { presentaciones: { cn: string }[] } }, cn: string) =>
  r.evidencias.presentaciones.find((p) => p.cn === cn);

const EXCESO = {
  code: 'DISPENSACION_BLOQUEADA',
  detalles: { codigos: ['UNIDADES_SUPERAN_PRESCRITAS'] },
};

describe('specs/033 – US2: nunca más de lo recetado, sumando todos los tamaños', () => {
  beforeEach(async () => void (await vivo()));

  it('11 de 10 supera 1 de 100 y no se puede forzar; 10 de 10 completa el medicamento', async () => {
    const id = await recetaDe();
    const r = await entregar(id, DE10, 11);
    expect(r.status).toBe(422);
    expect(r.json.error).toMatchObject(EXCESO);
    const forzado = await entregar(id, DE10, 11, {
      forzado: { ...FORZAR_SIN_VENTA, codigos: ['UNIDADES_SUPERAN_PRESCRITAS'] },
    });
    expect(forzado.status).toBe(422);
    expect((await entregar(id, DE10, 10)).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
    expect((await entregar(id, DE10, 1)).json.error).toMatchObject(EXCESO);
  });

  it('tras 3 de 10 quedan 7 de 10 y ya no cabe el de 100', async () => {
    const id = await recetaDe();
    expect((await entregar(id, DE10, 3)).status).toBe(201);
    expect(await estados(id)).toEqual(['PENDIENTE_ENTREGA']);
    const r = await evaluar(id);
    expect(opcion(r, DE10)).toMatchObject({ restantes: 7, porDefecto: false });
    expect(opcion(r, DE100)).toMatchObject({ restantes: 0, porDefecto: false });
    expect(opcion(r, '570018')).toMatchObject({ restantes: 2, porDefecto: true });
    expect((await entregar(id, DE100, 1)).json.error).toMatchObject(EXCESO);
    expect((await entregar(id, DE10, 8)).json.error).toMatchObject(EXCESO);
    expect((await entregar(id, DE10, 7)).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
  });

  it('2 de 100 con 1 ya entregado: caben 10 de 10, no 19', async () => {
    const id = await recetaDe({ cantidadEnvases: 2 });
    expect((await entregar(id, DE100, 1)).status).toBe(201);
    expect((await entregar(id, DE10, 11)).json.error).toMatchObject(EXCESO);
    expect((await entregar(id, DE10, 10)).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
  });

  it('mezcla de tamaños y anulación: cuenta la cantidad que sigue vigente', async () => {
    const id = await recetaDe();
    const primera = await entregar(id, DE20, 1);
    expect(primera.status).toBe(201);
    expect((await entregar(id, DE10, 8)).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
    const a = await api(
      e.app,
      'dev-empleado',
      'POST',
      `/api/dispensaciones/${primera.json.dispensaciones[0]}/anular`,
      { motivo: 'El cliente devuelve el envase' },
    );
    expect(a.status).toBe(200);
    expect(opcion(await evaluar(id), DE10)).toMatchObject({ restantes: 2 });
  });

  it('si la receta indica 40 comprimidos, de otro tamaño solo caben 40', async () => {
    const id = await recetaDe({ unidadesForma: 40 });
    expect((await entregar(id, DE10, 5)).json.error).toMatchObject(EXCESO);
    expect((await entregar(id, DE10, 4)).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
  });

  it('rechaza una presentación mayor que lo recetado y una de otro medicamento', async () => {
    const id = await recetaDe({ cn: DE10 });
    const mayor = await entregar(id, DE100, 1);
    expect(mayor.status).toBe(400);
    expect(mayor.json.error).toMatchObject({
      code: 'VALIDACION',
      detalles: { cnPermitidos: [DE10], motivos: ['CANTIDAD_SUPERIOR'] },
    });
    const ajena = await entregar(id, '999901', 1);
    expect(ajena.json.error).toMatchObject({ code: 'VALIDACION', detalles: { cnPermitidos: [DE10] } });
    expect(ajena.json.error.detalles.motivos).toBeUndefined();
  });

  it('una sustitución tras entregar otro tamaño se limita a lo que falta', async () => {
    const id = await recetaDe({ cn: DE20 });
    expect((await entregar(id, DE10, 1)).status).toBe(201);
    // Hoy solo queda el genérico (sintético, de 10).
    e.stock.datos = { '999901': [{ lote: 'GEN-1', caducidad: '2027-09-30', disponible: 5 }] };
    const s = await api(e.app, 'dev-empleado', 'POST', '/api/sustituciones', {
      recetaId: id,
      lineaOrden: 1,
      cn: '999901',
    });
    expect(s.status).toBe(201);
    const sid = s.json.id;
    await api(e.app, 'dev-empleado', 'POST', `/api/sustituciones/${sid}/consentimiento`, {
      consiente: true,
      medio: 'presencial',
    });
    await api(e.app, 'dev-empleado', 'POST', `/api/sustituciones/${sid}/aviso-veterinario`, {
      medio: 'teléfono',
      resultado: 'conforme',
    });
    const conSust = { sustitucionId: sid, envases: envases('999901', 1, 'GEN-1') };
    const dos = await entregar(id, '999901', 2, { ...conSust, envases: envases('999901', 2, 'GEN-1') });
    expect(dos.json.error).toMatchObject(EXCESO);
    expect((await entregar(id, '999901', 1, conSust)).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
  });
});

describe('specs/033 – US2: fracciones, que cierran el medicamento (specs/031)', () => {
  // BENAZECARE 5 mg (1865 ESP, 570361): 28 comprimidos, fracción de 14.
  const BNZ = '570361';
  beforeEach(
    async () =>
      void (await vivo({ stock: { [BNZ]: [{ lote: 'BNZ', caducidad: '2027-09-30', disponible: 9 }] } })),
  );
  const benazecare = async (unidadesForma: number, cantidadEnvases: number | null, ordenes = [1]) => {
    const id = await crearReceta(e.app);
    await confirmar(e.app, id, (r) => {
      const c = recetaCorrecta()(r);
      return {
        ...c,
        indicacion: 'Insuficiencia renal crónica',
        lineas: ordenes.map((orden) => ({
          ...c.lineas[0]!,
          orden,
          cn: BNZ,
          nregistro: '1865 ESP',
          cantidadEnvases,
          unidadesForma,
        })),
      };
    });
    return id;
  };
  const fraccion = (cn: string, unidades: number, lote = `P-${cn}`) => ({
    fraccion: { motivo: 'tratamiento', acuerdoPropietario: true },
    envases: envases(cn, unidades, lote),
  });

  it('una fracción cierra la línea aunque falte cantidad: ni otra fracción ni un envase', async () => {
    const id = await benazecare(28, 1);
    expect((await entregar(id, BNZ, 1, fraccion(BNZ, 14, 'BNZ'))).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
    for (const o of [fraccion(BNZ, 14, 'BNZ'), { envases: envases(BNZ, 1, 'BNZ') }])
      expect((await entregar(id, BNZ, 1, o)).json.error.code).toBe('CONFLICTO');
  });

  it('con lo demás marcado como «no lo quiere» (specs/032), la fracción cierra la receta', async () => {
    const id = await benazecare(28, 1, [1, 2]);
    const r = await api(e.app, 'dev-empleado', 'PUT', `/api/recetas/${id}/lineas/2/no-querida`, {
      noQuerida: true,
    });
    expect(r.status).toBe(200);
    expect((await entregar(id, BNZ, 1, fraccion(BNZ, 14, 'BNZ'))).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA', 'NO_QUERIDA']);
    expect(await estadoReceta(id)).toBe('DISPENSADA');
  });

  it('tras un envase entero solo se fracciona lo que falta', async () => {
    const id = await benazecare(42, 2);
    expect((await entregar(id, BNZ, 1, { envases: envases(BNZ, 1, 'BNZ') })).status).toBe(201);
    expect(await estados(id)).toEqual(['PENDIENTE_ENTREGA']);
    expect((await entregar(id, BNZ, 1, fraccion(BNZ, 15, 'BNZ'))).json.error).toMatchObject({
      code: 'FRACCION_NO_VALIDA',
      detalles: { motivo: 'SUPERA_PRESCRITAS' },
    });
    expect((await entregar(id, BNZ, 1, fraccion(BNZ, 14, 'BNZ'))).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
  });

  it('tras envases más pequeños, la fracción se limita por comprimidos y no por envases', async () => {
    await vivo();
    const autorizar = (dispensacionFraccionada: boolean, fraccionesAutorizadas: string | null) =>
      e.h.db
        .update(cimavetPresentacion)
        .set({ dispensacionFraccionada, fraccionesAutorizadas })
        .where(eq(cimavetPresentacion.cn, DE100));
    await autorizar(true, '10 fracciones de 1 blister de 10 comprimidos');
    try {
      const id = await recetaDe();
      expect((await entregar(id, DE10, 3)).status).toBe(201);
      expect((await entregar(id, DE100, 1, fraccion(DE100, 80))).json.error).toMatchObject({
        code: 'FRACCION_NO_VALIDA',
        detalles: { motivo: 'SUPERA_PRESCRITAS' },
      });
      expect((await entregar(id, DE100, 1, fraccion(DE100, 70))).status).toBe(201);
      expect(await estados(id)).toEqual(['DISPENSADA']);
    } finally {
      await autorizar(false, null);
    }
  });

  it('solo se fracciona la presentación prescrita', async () => {
    await vivo();
    const id = await recetaDe();
    const r = await entregar(id, DE10, 1, fraccion(DE10, 5));
    expect(r.json.error).toMatchObject({
      code: 'FRACCION_NO_VALIDA',
      detalles: { motivo: 'SOLO_PRESCRITA' },
    });
  });
});

describe('specs/033 – US1: registrar en formación el envase pequeño que se entregó', () => {
  const PASADA = { retrospectivo: true, fechaReferencia: '2026-10-13' };

  it('ofrece los demás tamaños sin mirar las existencias de hoy y guarda lo entregado y lo recetado', async () => {
    await formacion();
    const id = await recetaDe();
    const r = await evaluar(id, PASADA);
    expect(r.decision).toBe('DISPENSAR');
    expect(opcion(r, DE100)).toMatchObject({ porDefecto: true, restantes: 1, disponible: null });
    expect(opcion(r, DE10)).toMatchObject({ restantes: 10, disponible: null, lotes: null, motivos: [] });

    const sin = await entregarPasada(id, DE10, 3, { confirmaCambioFormato: false });
    expect(sin.json.error).toMatchObject({
      code: 'VALIDACION',
      detalles: { requiere: 'confirmaCambioFormato' },
    });
    const antes = await e.h.db.select().from(outbox);
    const d = await entregarPasada(id, DE10, 3);
    expect(d.status).toBe(201);
    expect(d.json.apartarReceta.motivo).toMatch(/garante/);
    const fila = await salida(d);
    expect(fila).toMatchObject({
      cn: DE10,
      unidades: 3,
      cnPrescrito: DE100,
      cambioFormato: true,
      cambioConcentracion: false,
      esSustitucion: false,
      modo: 'retrospectivo',
    });
    expect(fila.nombrePrescrito).toMatch(/CLAVUBAY/);
    expect(fila.avisos).toContain('CAMBIO_FORMATO');
    expect(await auditoria(id)).toMatchObject({ cn: DE10, cnPrescrito: DE100 });
    // Nunca se escribe stock en Siweb360 por una entrega (FR-014).
    expect(await e.h.db.select().from(outbox)).toHaveLength(antes.length);
    expect((await entregarPasada(id, DE10, 8)).json.error).toMatchObject(EXCESO);
  });

  it('comprueba las ventas del envase entregado y se concilia con su ticket', async () => {
    await formacion();
    // De 25: la base de datos es compartida y otras pruebas entregan ese día los demás tamaños.
    const pedidas: number[] = [];
    await e.h.db.insert(siwebVariantMap).values([
      { cn: '570018', variantId: 9010, metodo: 'manual' },
      { cn: DE100, variantId: 9100, metodo: 'manual' },
    ]);
    e.deps.siweb = {
      client: {
        movements: async (f: { variant_id: number }) => {
          pedidas.push(f.variant_id);
          return [];
        },
      },
    } as never;
    await e.h.db.insert(ticketDemo).values({
      numero: 'TKT-FORMATO-1',
      cn: '570018',
      unidades: 3,
      fecha: new Date('2026-10-14T08:00:00Z'),
      creadoPor: 'dev-empleado',
    });
    const id = await recetaDe();
    const d = await entregarPasada(id, '570018', 3, { fechaOriginal: '2026-10-14' });
    expect(d.status).toBe(201);
    expect(new Set(pedidas)).toEqual(new Set([9010]));
    await api(e.app, 'dev-empleado', 'POST', '/api/conciliacion', { fecha: '2026-10-14' });
    const enlaces = await e.h.db
      .select()
      .from(conciliacion)
      .where(eq(conciliacion.dispensacionId, d.json.dispensaciones[0]));
    expect(enlaces).toHaveLength(1);
    await e.h.db.delete(siwebVariantMap);
  });

  it('el envase prescrito se registra como hoy, sin confirmaciones ni cambio de formato', async () => {
    await formacion();
    const id = await recetaDe();
    const d = await entregarPasada(id, DE100, 1, { confirmaCambioFormato: false });
    expect(d.status).toBe(201);
    expect(d.json.apartarReceta.motivo).toMatch(/defecto forzado/);
    expect(await salida(d)).toMatchObject({ cn: DE100, cambioFormato: false, nombrePrescrito: null });
    expect(await auditoria(id)).not.toHaveProperty('cnPrescrito');
  });
});

describe('specs/033 – US4: elegir en vivo otro tamaño aunque quede el recetado', () => {
  it('entrega 3 de 10 con su lote FEFO y pide motivo si es otro', async () => {
    await vivo();
    const id = await recetaDe();
    const r = await evaluar(id);
    expect(r.decision).toBe('DISPENSAR');
    expect(r.evidencias.lotes.recomendado.lote).toBe(`P-${DE100}`);
    expect(opcion(r, DE10)).toMatchObject({ disponible: 20, lotes: { recomendado: { lote: `P-${DE10}` } } });

    const otro = { envases: envases(DE10, 3, `T-${DE10}`) };
    expect((await entregar(id, DE10, 3, otro)).json.error.code).toBe('MOTIVO_LOTE_OBLIGATORIO');
    const antes = await e.h.db.select().from(outbox);
    const d = await entregar(id, DE10, 3);
    expect(d.status).toBe(201);
    expect(await salida(d)).toMatchObject({ loteFefoRecomendado: `P-${DE10}`, cambioFormato: true });
    expect(await e.h.db.select().from(outbox)).toHaveLength(antes.length);
  });

  it('no admite más envases de los que hay ni un tamaño sin existencias', async () => {
    await vivo({
      stock: {
        [DE100]: [{ lote: `P-${DE100}` }],
        [DE10]: [{ lote: `P-${DE10}`, disponible: 5 }],
        [DE20]: [{ lote: 'CADUCADO', caducidad: '2026-10-01' }],
      },
    });
    const id = await recetaDe();
    expect((await entregar(id, DE10, 6)).json.error).toMatchObject({
      code: 'VALIDACION',
      detalles: { disponible: 5 },
    });
    expect((await entregar(id, DE20, 1)).json.error).toMatchObject({
      code: 'VALIDACION',
      detalles: { cnPermitidos: [DE100, DE10], motivos: [] },
    });
    expect((await entregar(id, DE10, 5)).status).toBe(201);
  });

  it('sin el recetado, se puede elegir otra que la propuesta', async () => {
    const { [DE100]: _sin, ...resto } = EN_STOCK;
    await vivo({ stock: resto });
    const id = await recetaDe();
    const r = await evaluar(id);
    expect(r.decision).toBe('DISPENSAR_CON_AVISO');
    const propuesta = r.evidencias.alternativaFormato.cn as string;
    expect(opcion(r, propuesta)).toMatchObject({ porDefecto: true });
    const otra = [DE10, DE20].find((cn) => cn !== propuesta)!;
    const d = await entregar(id, otra, 1);
    expect(d.status).toBe(201);
    const fila = await salida(d);
    expect(fila).toMatchObject({ cn: otra, cambioFormato: true });
    expect((fila.avisos as string[]).filter((a) => a === 'CAMBIO_FORMATO')).toHaveLength(1);
    expect((await entregar(id, DE100, 1)).json.error.code).toBe('VALIDACION');
  });

  it('con el cambio de formato desactivado solo se admite el recetado', async () => {
    await vivo({ config: { ALLOW_PACK_SIZE_CHANGE: 'false' } });
    const id = await recetaDe();
    expect((await evaluar(id)).evidencias.presentaciones).toHaveLength(1);
    expect((await entregar(id, DE10, 3)).json.error.code).toBe('VALIDACION');
    expect((await entregar(id, DE100, 1)).status).toBe(201);
  });
});

describe('specs/033 – US3: alta manual', () => {
  const manual = async (linea: Linea, config: Record<string, string> = {}) => {
    e = await entorno({ config: { ...ACTIVA.config, ...config }, stock: {} });
    const id = await altaManual(e.app);
    const datos = datosManuales(`RM-${Math.random().toString(36).slice(2, 8)}`);
    const r = await api(e.app, 'dev-veterinaria', 'PUT', `/api/recetas/${id}/confirmacion`, {
      ...datos,
      lineas: datos.lineas.map((l) => ({ ...l, ...linea })),
    });
    expect(r.status).toBe(200);
    return id;
  };
  const registrar = (id: string, cn: string, unidades: number, o: Record<string, unknown> = {}) =>
    api(e.app, 'dev-veterinaria', 'POST', '/api/dispensaciones', {
      conReceta: true,
      recetaId: id,
      lineaOrden: 1,
      cn,
      envases: envases(cn, unidades),
      fechaOriginal: '2026-10-04',
      ...o,
    });

  it('registra 3 de 10 sobre 1 de 100 sin confirmaciones, con el aviso', async () => {
    const id = await manual({ cn: DE100 });
    const d = await registrar(id, DE10, 3);
    expect(d.status).toBe(201);
    expect(d.json.avisos).toContain('CAMBIO_FORMATO');
    expect(d.json.avisos).not.toContain('UNIDADES_SUPERAN_PRESCRITAS');
    expect(await salida(d)).toMatchObject({ cn: DE10, cnPrescrito: DE100, cambioFormato: true });
  });

  it('lo que supera lo recetado se registra con aviso: más envases o un envase mayor', async () => {
    const id = await manual({ cn: DE100 });
    const mas = await registrar(id, DE10, 11);
    expect(mas.status).toBe(201);
    expect(mas.json.avisos).toEqual(
      expect.arrayContaining(['CAMBIO_FORMATO', 'UNIDADES_SUPERAN_PRESCRITAS']),
    );
    const mayor = await registrar(await manual({ cn: DE10 }), DE100, 1);
    expect(mayor.status).toBe(201);
    expect(mayor.json.avisos).toEqual(
      expect.arrayContaining(['CAMBIO_FORMATO', 'UNIDADES_SUPERAN_PRESCRITAS']),
    );
  });

  it('también con el cambio de formato desactivado, pero no otro medicamento', async () => {
    const id = await manual({ cn: DE100 }, { ALLOW_PACK_SIZE_CHANGE: 'false' });
    expect((await registrar(id, '999901', 1)).json.error.code).toBe('VALIDACION');
    expect((await registrar(id, DE10, 3)).status).toBe(201);
  });

  it('se puede cerrar el resto', async () => {
    const id = await manual({ cn: DE100 });
    expect((await registrar(id, DE10, 3, { cerrarResto: true })).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
  });
});

describe('specs/033 – US5: el cliente no quiere el resto', () => {
  it('cierra la línea, lo anota y no admite más; anular la entrega la reabre', async () => {
    await vivo();
    const id = await recetaDe();
    const d = await entregar(id, DE10, 3, { cerrarResto: true });
    expect(d.status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
    expect(await estadoReceta(id)).toBe('DISPENSADA');
    expect(await auditoria(id)).toMatchObject({ cerrarResto: true, restantes: 7 });
    expect((await entregar(id, DE10, 1)).json.error.code).toBe('CONFLICTO');
    await api(e.app, 'dev-empleado', 'POST', `/api/dispensaciones/${d.json.dispensaciones[0]}/anular`, {
      motivo: 'El cliente vuelve a por todo',
    });
    expect(await estados(id)).toEqual(['PENDIENTE']);
    expect((await entregar(id, DE10, 10)).status).toBe(201);
  });

  it('no cambia los demás medicamentos de la receta', async () => {
    await vivo();
    const id = await recetaDe({}, true);
    expect((await entregar(id, DE10, 3, { cerrarResto: true })).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA', 'PENDIENTE']);
    expect(await estadoReceta(id)).toBe('DISPENSADA_PARCIAL');
  });

  it('si la entrega lo cubre todo no anota nada; con una fracción se rechaza', async () => {
    await vivo();
    const id = await recetaDe();
    const f = await entregar(id, DE100, 1, {
      cerrarResto: true,
      fraccion: { motivo: 'tratamiento', acuerdoPropietario: true },
    });
    expect(f.json.error.code).toBe('VALIDACION');
    expect((await entregar(id, DE100, 1, { cerrarResto: true })).status).toBe(201);
    expect(await auditoria(id)).not.toHaveProperty('cerrarResto');
  });

  it('también en modo formación', async () => {
    await formacion();
    const id = await recetaDe();
    expect((await entregarPasada(id, DE10, 3, { cerrarResto: true })).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
  });
});

describe('specs/033 – US6: otro laboratorio, del mismo tamaño o menor', () => {
  const OTRO10 = '999901';
  const OTRO100 = '999902';
  const hay = (cn: string, disponible = 20) => ({
    [cn]: [{ lote: `G-${cn}`, caducidad: '2027-06-30', disponible }],
  });
  const iniciar = (id: string, cn: string) =>
    api(e.app, 'dev-empleado', 'POST', '/api/sustituciones', { recetaId: id, lineaOrden: 1, cn });
  const aprobada = async (id: string, cn: string) => {
    const s = await iniciar(id, cn);
    expect(s.status).toBe(201);
    const accion = (a: string, cuerpo: object) =>
      api(e.app, 'dev-empleado', 'POST', `/api/sustituciones/${s.json.id}/${a}`, cuerpo);
    await accion('consentimiento', { consiente: true, medio: 'presencial' });
    await accion('aviso-veterinario', { medio: 'teléfono', resultado: 'conforme' });
    return s.json.id as string;
  };
  const deOtro = (id: string, cn: string, unidades: number, sustitucionId: string) =>
    entregar(id, cn, unidades, { sustitucionId, envases: envases(cn, unidades, `G-${cn}`) });
  const restantes = async (sid: string) =>
    (await api(e.app, 'dev-empleado', 'GET', `/api/sustituciones/${sid}`)).json.restantes;

  beforeEach(async () => void (await vivo()));

  it('combina 3 de 10 del recetado y 7 de 10 de otro laboratorio en varias entregas, sin pasar de 100', async () => {
    const id = await recetaDe();
    expect((await entregar(id, DE10, 3)).status).toBe(201);
    e.stock.datos = hay(OTRO10);
    const primera = await aprobada(id, OTRO10);
    expect(await restantes(primera)).toBe(7);
    expect((await deOtro(id, OTRO10, 8, primera)).json.error).toMatchObject(EXCESO);
    expect((await deOtro(id, OTRO10, 5, primera)).status).toBe(201);
    expect(await estados(id)).toEqual(['PENDIENTE_ENTREGA']);
    const segunda = await aprobada(id, OTRO10);
    expect((await deOtro(id, OTRO10, 3, segunda)).json.error).toMatchObject(EXCESO);
    expect((await deOtro(id, OTRO10, 2, segunda)).status).toBe(201);
    expect(await estados(id)).toEqual(['DISPENSADA']);
  });

  it('del mismo tamaño cabe 1; lo de otro laboratorio cuenta después para el recetado', async () => {
    const id = await recetaDe({ cantidadEnvases: 2 });
    e.stock.datos = hay(OTRO100);
    const sid = await aprobada(id, OTRO100);
    expect(await restantes(sid)).toBe(2);
    expect((await deOtro(id, OTRO100, 1, sid)).status).toBe(201);
    e.stock.datos = EN_STOCK as never;
    expect(opcion(await evaluar(id), DE10)).toMatchObject({ restantes: 10 });
    expect(opcion(await evaluar(id), DE100)).toMatchObject({ restantes: 1 });
  });

  it('nunca un envase mayor que lo recetado: 1 de 10 no se sustituye por 1 de 100', async () => {
    const id = await recetaDe({ cn: DE10 });
    e.stock.datos = hay(OTRO100);
    const r = await evaluar(id);
    expect(r.decision).toBe('PEDIR');
    expect(r.evidencias.descartados).toContainEqual(
      expect.objectContaining({ cn: OTRO100, motivos: ['CANTIDAD_SUPERIOR'] }),
    );
    expect((await iniciar(id, OTRO100)).status).not.toBe(201);
  });

  it('si hay menos existencias que lo que cabe, se entrega lo que hay y queda pendiente el resto', async () => {
    const id = await recetaDe();
    e.stock.datos = hay(OTRO10, 4);
    const sid = await aprobada(id, OTRO10);
    expect((await deOtro(id, OTRO10, 5, sid)).json.error).toMatchObject({
      code: 'VALIDACION',
      detalles: { disponible: 4 },
    });
    expect((await deOtro(id, OTRO10, 4, sid)).status).toBe(201);
    expect(await estados(id)).toEqual(['PENDIENTE_ENTREGA']);
  });

  it('en formación, un sustituto buscado a mano también cuenta por cantidad', async () => {
    await formacion();
    const buscado = async (cnPrescrito: string, cn: string) => {
      const id = await recetaDe({ cn: cnPrescrito });
      const s = await api(e.app, 'dev-empleado', 'POST', `/api/recetas/${id}/lineas/1/sustituir-manual`, {
        cn,
        motivo: 'Se entregó el de otro laboratorio',
      });
      return { id, sustitucionId: s.json.sustitucionId as string };
    };
    const mayor = await buscado(DE10, OTRO100);
    expect((await entregarPasada(mayor.id, OTRO100, 1, mayor)).json.error).toMatchObject(EXCESO);
    const menor = await buscado(DE100, OTRO10);
    expect((await entregarPasada(menor.id, OTRO10, 3, menor)).status).toBe(201);
    expect(await estados(menor.id)).toEqual(['PENDIENTE_ENTREGA']);
  });

  it('en formación, la sustitución aprobada respeta el máximo y consta como sustitución', async () => {
    e = await entorno({ config: FORMACION, stock: hay(OTRO10) });
    const id = await recetaDe();
    const sid = await aprobada(id, OTRO10);
    e.stock.datos = {};
    const pasada = (n: number) =>
      entregarPasada(id, OTRO10, n, { sustitucionId: sid, envases: envases(OTRO10, n, 'G-1') });
    expect((await pasada(11)).json.error).toMatchObject(EXCESO);
    const d = await pasada(3);
    expect(d.status).toBe(201);
    expect(d.json.apartarReceta.motivo).toMatch(/firma del garante/);
    const fila = await salida(d);
    expect(fila).toMatchObject({ esSustitucion: true, cn: OTRO10, cnPrescrito: DE100 });
    expect(fila.nombrePrescrito).toMatch(/CLAVUBAY/);
  });
});

it('specs/033 y 024 – cerrar el resto cierra también el pedido de la receta', async () => {
  await vivo();
  const id = await recetaDe();
  const lineaId = (await api(e.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {})).json.lineas[0]
    .lineaId;
  const pedido = async () =>
    (
      await e.h.db
        .select({ estado: pedidoPendiente.estado })
        .from(pedidoPendiente)
        .where(eq(pedidoPendiente.recetaLineaId, lineaId))
    ).map((x) => x.estado);
  await api(e.app, 'dev-empleado', 'POST', '/api/pedidos', { cn: DE100, recetaLineaId: lineaId });
  expect((await entregar(id, DE10, 3)).status).toBe(201);
  expect(await pedido()).toEqual(['pendiente']);
  expect((await entregar(id, DE10, 1, { cerrarResto: true })).status).toBe(201);
  expect(await pedido()).toEqual(['entregado']);
});
