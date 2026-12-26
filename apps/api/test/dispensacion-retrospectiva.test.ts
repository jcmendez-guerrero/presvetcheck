import { describe, expect, it } from 'vitest';
import { api, confirmar, crearReceta, entorno, recetaCorrecta } from './entorno';
import {
  conciliacion,
  dispensacion,
  evidenciaStockRetrospectiva,
  receta,
  siwebVarianteFormato,
  siwebVariantMap,
  ticketDemo,
} from '@mmx/db';
import { eq, inArray } from 'drizzle-orm';
import type { RecetaConfirmadaInput } from '@mmx/shared';

describe('Dispensación en modo retrospectivo (formación)', () => {
  it('permite consultar movimientos retrospectivos y registrar dispensación con evidencia', async () => {
    const { app, h } = await entorno({
      config: { RETROSPECTIVE_DISPENSATION_MODE: 'enabled' },
    });

    // 1. Consulta de movimientos históricos de stock
    const movRes = await api(app, 'dev-empleado', 'POST', '/api/inventario/movimientos/retrospectivo', {
      cn: '570016',
      fechaOriginal: '2026-09-15',
      unidadesRequeridas: 1,
    });
    expect(movRes.status).toBe(200);
    expect(movRes.json).toMatchObject({
      cn: '570016',
      fechaOriginal: '2026-09-15',
      unidadesRequeridas: 1,
    });
    expect(['OK', 'MOVIMIENTO_PARCIAL', 'SIN_MOVIMIENTO']).toContain(movRes.json.estado);

    // 2. Crear y confirmar una receta para dispensar
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta('R-COMPLETA'));
    await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});

    // 3. Dispensar en modo retrospectivo. Sin Siweb360 no hay venta que lo respalde: la API lo bloquea (no
    // solo la UI) y solo se registra forzándolo con motivo.
    const cuerpo = {
      conReceta: true,
      recetaId: id,
      lineaOrden: 1,
      cn: '570016',
      envases: [
        {
          lote: 'CLV-2611',
          caducidad: '2026-11-30',
          unidades: 1,
          metodoCaptura: 'manual',
          cnEscaneado: '570016',
        },
      ],
      modo: 'retrospectivo',
      // Entre la emisión (13/10, «ayer» en la receta de prueba) y hoy (14/10): specs/017, FR-012.
      fechaOriginal: '2026-10-13',
    };
    const sinForzar = await api(app, 'dev-empleado', 'POST', '/api/dispensaciones', cuerpo);
    expect(sinForzar.status).toBe(422);
    expect(sinForzar.json.error).toMatchObject({
      code: 'DISPENSACION_BLOQUEADA',
      detalles: { forzables: ['SIN_MOVIMIENTO_STOCK_RETROSPECTIVO'] },
    });
    const dispRes = await api(app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      ...cuerpo,
      forzado: {
        codigos: ['SIN_MOVIMIENTO_STOCK_RETROSPECTIVO'],
        motivo: 'Venta de formación sin ticket en Siweb360',
        aceptaRiesgos: true,
      },
    });
    expect(dispRes.status).toBe(201);
    const dispIds = (dispRes.json as { dispensaciones: string[] }).dispensaciones;
    expect(dispIds.length).toBeGreaterThan(0);
    const dispId = dispIds[0]!;

    // 4. Comprobar que en dispensacion se guardaron modo y fechaOriginal
    const [dRow] = await h.db.select().from(dispensacion).where(eq(dispensacion.id, dispId));
    expect(dRow).toBeDefined();
    expect(dRow!.modo).toBe('retrospectivo');
    expect(dRow!.fechaOriginal).toBe('2026-10-13');

    // 5. Comprobar que se guardó la evidencia retrospectiva
    const [evRow] = await h.db
      .select()
      .from(evidenciaStockRetrospectiva)
      .where(eq(evidenciaStockRetrospectiva.dispensacionId, dispId));
    expect(evRow).toBeDefined();
    expect(evRow!.cn).toBe('570016');
    expect(evRow!.fechaOriginal).toBe('2026-10-13');
    // La evidencia es la comprobación real, no un «OK» fijo.
    expect(evRow).toMatchObject({
      unidadesRequeridas: 1,
      unidadesEncontradas: 0,
      resultado: 'SIN_MOVIMIENTO',
      movimientosConsultados: [],
      forzado: true,
      motivoForzado: 'Venta de formación sin ticket en Siweb360',
    });

    await app.close();
  });

  it('rechaza modo retrospectivo si la configuración está deshabilitada', async () => {
    const { app } = await entorno({
      config: { RETROSPECTIVE_DISPENSATION_MODE: 'disabled' },
    });

    const movRes = await api(app, 'dev-empleado', 'POST', '/api/inventario/movimientos/retrospectivo', {
      cn: '570016',
      fechaOriginal: '2026-09-15',
      unidadesRequeridas: 1,
    });
    expect(movRes.status).toBe(403);
    expect((movRes.json as { error: { code: string } }).error.code).toBe('MODO_RETROSPECTIVO_DESHABILITADO');

    // Intentar dispensar con modo retrospectivo debe ser rechazado
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta('R-COMPLETA'));
    await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});

    const dispRes = await api(app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: true,
      recetaId: id,
      lineaOrden: 1,
      cn: '570016',
      envases: [
        {
          lote: 'CLV-2611',
          caducidad: '2026-11-30',
          unidades: 1,
          metodoCaptura: 'manual',
          cnEscaneado: '570016',
        },
      ],
      modo: 'retrospectivo',
      fechaOriginal: '2026-09-15',
    });
    expect(dispRes.status).toBe(403);
    expect((dispRes.json as { error: { code: string } }).error.code).toBe('MODO_RETROSPECTIVO_DESHABILITADO');

    await app.close();
  });

  it('si Siweb360 no responde, lo dice (503) en lugar de dar la venta por inexistente', async () => {
    const { app, deps, h } = await entorno({ config: { RETROSPECTIVE_DISPENSATION_MODE: 'enabled' } });
    await h.db.insert(siwebVariantMap).values({ cn: '570016', variantId: 9001, metodo: 'manual' });
    deps.siweb = {
      ...(deps.siweb ?? {}),
      client: { movements: async () => Promise.reject(new Error('ECONNRESET')) },
    } as never;
    const r = await api(app, 'dev-empleado', 'POST', '/api/inventario/movimientos/retrospectivo', {
      cn: '570016',
      fechaOriginal: '2026-09-15',
      unidadesRequeridas: 1,
    });
    expect(r.status).toBe(503);
    expect(r.json.error.code).toBe('SIWEB_NO_DISPONIBLE');
    await app.close();
  });
});

describe('Registro de salidas con entregas pasadas (specs/011, T043)', () => {
  it('una dispensación retrospectiva cuenta en su fecha original, no en la del registro', async () => {
    const { app, h } = await entorno();
    // Venta retrospectiva sin receta (plantilla B), registrada el 14/10 con fecha original 15/09.
    await h.db.insert(dispensacion).values({
      canal: 'presencial',
      conReceta: false,
      cn: '570016',
      nombreFarmaco: 'CLAVUBAY',
      lote: 'RETRO-B',
      unidades: 1,
      metodoCaptura: 'manual',
      empleado: 'dev-empleado',
      modo: 'retrospectivo',
      fechaOriginal: '2026-09-15',
      fechaVenta: new Date('2026-10-14T09:00:00Z'),
    });
    const filas = async (dia: string) =>
      (
        await api(
          app,
          'dev-veterinaria',
          'GET',
          `/api/registros/salidas?desde=${dia}&hasta=${dia}&plantilla=B`,
        )
      ).json.tablas[0].filas.filter((f: unknown[]) => f.includes('RETRO-B'));
    const [enOriginal] = await filas('2026-09-15');
    expect(enOriginal).toBeDefined();
    expect(enOriginal).toContain('15/09/2026');
    expect(await filas('2026-10-14')).toHaveLength(0);
  });
});

// ── specs/017: el modo formación valora la entrega en su fecha original ──
// Reloj de pruebas: hoy es el 14/10/2026. La receta de prueba (`recetaCorrecta`) se emite el 13/10.
const FORMACION = { config: { RETROSPECTIVE_DISPENSATION_MODE: 'enabled' } } as const;
const FORZAR_SIN_VENTA = {
  codigos: ['SIN_MOVIMIENTO_STOCK_RETROSPECTIVO'],
  motivo: 'Venta de formación sin ticket en Siweb360',
  aceptaRiesgos: true,
};
const envase = (cambios: Record<string, unknown> = {}) => ({
  lote: 'CLV-2611',
  caducidad: '2026-11-30',
  unidades: 1,
  metodoCaptura: 'manual',
  cnEscaneado: '570016',
  ...cambios,
});
/** Entrega en modo formación de la línea 1 (CLAVUBAY). Sin Siweb360 en los tests no hay venta: se fuerza el aviso. */
const entregaFormacion = (
  recetaId: string,
  fechaOriginal: string,
  cambios: Record<string, unknown> = {},
) => ({
  conReceta: true,
  recetaId,
  lineaOrden: 1,
  cn: '570016',
  envases: [envase()],
  modo: 'retrospectivo',
  fechaOriginal,
  forzado: FORZAR_SIN_VENTA,
  ...cambios,
});
const codigoError = (r: { json: unknown }) => (r.json as { error: { code: string } }).error.code;

describe('specs/017 – fecha original en modo formación (FR-012)', () => {
  it('rechaza una fecha original anterior a la emisión, también forzando', async () => {
    const { app } = await entorno(FORMACION);
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const r = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-10'),
    );
    expect(r.status).toBe(422);
    expect(codigoError(r)).toBe('FECHA_ORIGINAL_INVALIDA');
    await app.close();
  });

  it('rechaza una fecha original posterior a hoy', async () => {
    const { app } = await entorno(FORMACION);
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const r = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-20'),
    );
    expect(r.status).toBe(422);
    expect(codigoError(r)).toBe('FECHA_ORIGINAL_INVALIDA');
    await app.close();
  });

  it('la evaluación en modo formación rechaza una fecha original anterior a la emisión', async () => {
    const { app } = await entorno(FORMACION);
    const id = await crearReceta(app);
    await confirmar(app, id, (b) => ({
      ...recetaCorrecta()(b),
      modo: 'retrospectivo',
      fechaOriginal: '2026-10-10',
    }));
    const r = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    expect(r.status).toBe(422);
    expect(codigoError(r)).toBe('FECHA_ORIGINAL_INVALIDA');
    const r2 = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {
      retrospectivo: true,
      fechaReferencia: '2026-10-12',
    });
    expect(codigoError(r2)).toBe('FECHA_ORIGINAL_INVALIDA');
    await app.close();
  });

  it('una venta sin receta en modo formación no admite una fecha futura', async () => {
    const { app } = await entorno(FORMACION);
    const r = await api(app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: false,
      canal: 'presencial',
      cn: '570016',
      envases: [envase()],
      modo: 'retrospectivo',
      fechaOriginal: '2026-10-20',
    });
    expect(r.status).toBe(422);
    expect(codigoError(r)).toBe('FECHA_ORIGINAL_INVALIDA');
    await app.close();
  });
});

/** Decisión de la línea 1 tras evaluar. */
const decisionLinea1 = (r: { json: unknown }) =>
  (r.json as { lineas: { orden: number; resultado: { decision: string } }[] }).lineas.find(
    (l) => l.orden === 1,
  )!.resultado.decision;
const SIN_STOCK_HOY = { stock: { '570016': [] } };

describe('specs/017 – US1: modo formación sin stock actual', () => {
  it('con la receta en modo formación, el stock de hoy no decide la línea', async () => {
    const { app } = await entorno({ ...FORMACION, ...SIN_STOCK_HOY });
    const id = await crearReceta(app);
    await confirmar(app, id, (b) => ({
      ...recetaCorrecta()(b),
      modo: 'retrospectivo',
      fechaOriginal: '2026-10-13',
    }));
    const r = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    expect(r.status).toBe(200);
    expect(decisionLinea1(r)).toBe('DISPENSAR');
    await app.close();
  });

  it('también si el modo formación se marca al dispensar (retrospectivo: true)', async () => {
    const { app } = await entorno({ ...FORMACION, ...SIN_STOCK_HOY });
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const r = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {
      retrospectivo: true,
      fechaReferencia: '2026-10-13',
    });
    expect(decisionLinea1(r)).toBe('DISPENSAR');
    await app.close();
  });

  it('en vivo, sin stock hoy, la línea no se puede dispensar (sin cambios)', async () => {
    const { app } = await entorno({ ...FORMACION, ...SIN_STOCK_HOY });
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const r = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    expect(decisionLinea1(r)).not.toBe('DISPENSAR');
    await app.close();
  });

  it('con el modo formación apagado, pedir retrospectivo no salta el stock', async () => {
    const { app } = await entorno({
      config: { RETROSPECTIVE_DISPENSATION_MODE: 'disabled' },
      ...SIN_STOCK_HOY,
    });
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const r = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, { retrospectivo: true });
    expect(decisionLinea1(r)).not.toBe('DISPENSAR');
    await app.close();
  });

  it('la vista previa en modo formación no cambia la evaluación guardada de la receta', async () => {
    const { app, h } = await entorno({ ...FORMACION, ...SIN_STOCK_HOY });
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    const [antes] = await h.db
      .select({ evaluacion: receta.evaluacion })
      .from(receta)
      .where(eq(receta.id, id));
    const r = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {
      retrospectivo: true,
      fechaReferencia: '2026-10-13',
    });
    expect(decisionLinea1(r)).toBe('DISPENSAR');
    const [despues] = await h.db
      .select({ evaluacion: receta.evaluacion })
      .from(receta)
      .where(eq(receta.id, id));
    expect(despues!.evaluacion).toEqual(antes!.evaluacion);
    await app.close();
  });

  it('se dispensa sin stock hoy y se concilia con el ticket de la fecha original (FR-006)', async () => {
    // Día propio (14/10): la base de datos es compartida y otros casos dejan entregas del 13/10 sin conciliar.
    const { app, h } = await entorno({ ...FORMACION, ...SIN_STOCK_HOY });
    await h.db.insert(ticketDemo).values({
      numero: 'TKT-FORMACION-1',
      cn: '570016',
      unidades: 1,
      fecha: new Date('2026-10-14T08:00:00Z'),
      creadoPor: 'dev-empleado',
    });
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const d = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-14'),
    );
    expect(d.status).toBe(201);
    const dispId = (d.json as { dispensaciones: string[] }).dispensaciones[0]!;
    const [fila] = await h.db.select().from(dispensacion).where(eq(dispensacion.id, dispId));
    expect(fila).toMatchObject({ modo: 'retrospectivo', fechaOriginal: '2026-10-14' });
    const c = await api(app, 'dev-empleado', 'POST', '/api/conciliacion', { fecha: '2026-10-14' });
    expect(c.status).toBe(200);
    const [enlace] = await h.db.select().from(conciliacion).where(eq(conciliacion.dispensacionId, dispId));
    expect(enlace).toBeDefined();
    await app.close();
  });
});

describe('specs/017 – US2: lote entregado sin lote recomendado', () => {
  const HAY_STOCK_HOY = { stock: { '570016': [{ lote: 'L-HOY' }] } };

  it('registra un lote que hoy no está en el almacén sin pedir motivo', async () => {
    const { app, h } = await entorno({ ...FORMACION, ...HAY_STOCK_HOY });
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const d = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-13', { envases: [envase({ lote: 'L-PASADO' })] }),
    );
    expect(d.status).toBe(201);
    const dispId = (d.json as { dispensaciones: string[] }).dispensaciones[0]!;
    const [fila] = await h.db.select().from(dispensacion).where(eq(dispensacion.id, dispId));
    expect(fila).toMatchObject({ lote: 'L-PASADO', loteFefoRecomendado: null, motivoLoteDistinto: null });
    await app.close();
  });

  it('valora la caducidad del envase en la fecha original, no hoy', async () => {
    const { app } = await entorno({ ...FORMACION, ...HAY_STOCK_HOY });
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    // Caducó el 13/10: válido el día de la entrega (13/10), caducado hoy (14/10).
    const d = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-13', { envases: [envase({ caducidad: '2026-10-13' })] }),
    );
    expect(d.status).toBe(201);
    await app.close();
  });

  it('admite un envase sin caducidad, igual que en vivo', async () => {
    const { app } = await entorno({ ...FORMACION, ...HAY_STOCK_HOY });
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const d = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-13', { envases: [envase({ caducidad: null })] }),
    );
    expect(d.status).toBe(201);
    await app.close();
  });

  it('en vivo, un lote distinto del recomendado sigue pidiendo motivo (sin cambios)', async () => {
    const { app } = await entorno({ ...FORMACION, ...HAY_STOCK_HOY });
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const d = await api(app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: true,
      recetaId: id,
      lineaOrden: 1,
      cn: '570016',
      envases: [envase({ lote: 'L-PASADO' })],
    });
    expect(d.status).toBe(422);
    expect(codigoError(d)).toBe('MOTIVO_LOTE_OBLIGATORIO');
    await app.close();
  });
});

describe('specs/017 – US4: validez de la receta en la fecha original', () => {
  /** Antimicrobiano emitido el 01/10 (plazo de 5 días): válido el 04/10, caducado el 08/10 y hoy (14/10). */
  const antimicrobiano =
    (cambios: Partial<RecetaConfirmadaInput> = {}) =>
    (b: RecetaConfirmadaInput): RecetaConfirmadaInput => {
      const r = recetaCorrecta()(b);
      return {
        ...r,
        fechaEmision: '2026-10-01',
        lineas: (r.lineas ?? []).map((l) => ({
          ...l,
          declaracionAntimicrobiano: { declarada: true, finalidad: 'tratamiento' },
        })),
        ...cambios,
      } as RecetaConfirmadaInput;
    };
  const caducada = (r: { json: unknown }) => JSON.stringify(r.json).includes('RECETA_CADUCADA');

  it('confirmada en formación pero dispensada en vivo: la validez es la de hoy, no la de la fecha original', async () => {
    const { app } = await entorno(FORMACION);
    const id = await crearReceta(app);
    await confirmar(app, id, antimicrobiano({ modo: 'retrospectivo', fechaOriginal: '2026-10-04' }));
    const d = await api(app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: true,
      recetaId: id,
      lineaOrden: 1,
      cn: '570016',
      envases: [envase()],
      motivoLoteDistinto: 'Otro lote',
      modo: 'en_vivo',
    });
    expect(codigoError(d)).toBe('DISPENSACION_BLOQUEADA');
    expect(caducada(d)).toBe(true);
    await app.close();
  });

  // La evaluación sin indicar el modo usa el de la confirmación (pantallas de revisión y resultado).
  it('en plazo el día de la entrega: se evalúa y se dispensa aunque hoy esté caducada', async () => {
    const { app, h } = await entorno(FORMACION);
    const id = await crearReceta(app);
    await confirmar(app, id, antimicrobiano({ modo: 'retrospectivo', fechaOriginal: '2026-10-04' }));
    const ev = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    expect(ev.status).toBe(200);
    expect(caducada(ev)).toBe(false);
    const d = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-04'),
    );
    expect(d.status).toBe(201);
    // La primera dispensación queda en la fecha original: lo que se evalúe después cuenta desde ese día.
    const [r] = await h.db.select().from(receta).where(eq(receta.id, id));
    const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(
      r!.primeraDispensacionAt!,
    );
    expect(dia).toBe('2026-10-04');
    const despues = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    expect(caducada(despues)).toBe(false);
    await app.close();
  });

  it('fuera de plazo el día de la entrega: bloquea como en vivo y solo pasa forzándolo con motivo', async () => {
    const { app, h } = await entorno(FORMACION);
    const id = await crearReceta(app);
    await confirmar(app, id, antimicrobiano({ modo: 'retrospectivo', fechaOriginal: '2026-10-08' }));
    const ev = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    expect(caducada(ev)).toBe(true);
    // «Receta caducada» es un defecto de forma: sin forzarlo, no se dispensa.
    const sin = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-08', { forzado: null }),
    );
    expect(sin.status).toBe(422);
    expect(codigoError(sin)).toBe('DISPENSACION_BLOQUEADA');
    const con = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-08', {
        forzado: { ...FORZAR_SIN_VENTA, codigos: ['SIN_MOVIMIENTO_STOCK_RETROSPECTIVO', 'RECETA_CADUCADA'] },
      }),
    );
    expect(con.status).toBe(201);
    const [d] = await h.db.select().from(dispensacion).where(eq(dispensacion.recetaId, id));
    expect(d!.defectosForzados).toContain('RECETA_CADUCADA');
    await app.close();
  });

  it('en vivo, la misma receta sale caducada hoy (sin cambios)', async () => {
    const { app } = await entorno(FORMACION);
    const id = await crearReceta(app);
    await confirmar(app, id, antimicrobiano());
    const ev = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    expect(caducada(ev)).toBe(true);
    await app.close();
  });

  it('el aviso de validez de la revisión usa la fecha original', async () => {
    const { app } = await entorno(FORMACION);
    const id = await crearReceta(app);
    const base = (await api(app, 'dev-empleado', 'GET', `/api/recetas/${id}`)).json
      .confirmacion as RecetaConfirmadaInput;
    const r = await api(
      app,
      'dev-empleado',
      'POST',
      `/api/recetas/${id}/validez`,
      antimicrobiano({ modo: 'retrospectivo', fechaOriginal: '2026-10-04' })(base),
    );
    expect(r.status).toBe(200);
    expect(r.json.validez).toMatchObject({ caducada: false, fechaReferencia: '2026-10-04' });
    await app.close();
  });
});

describe('specs/017 – US3: sustitución y venta sin receta en modo formación', () => {
  it('una sustitución aprobada se registra en modo formación aunque hoy no quede el sustituto', async () => {
    const e = await entorno({
      ...FORMACION,
      stock: { '999901': [{ lote: 'GEN-1', caducidad: '2027-09-30', disponible: 3 }] },
    });
    const { app, h } = e;
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    const ev = await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    expect(decisionLinea1(ev)).toBe('SUSTITUIR');
    const sid = (
      await api(app, 'dev-empleado', 'POST', '/api/sustituciones', {
        recetaId: id,
        lineaOrden: 1,
        cn: '999901',
      })
    ).json.id as string;
    await api(app, 'dev-empleado', 'POST', `/api/sustituciones/${sid}/consentimiento`, {
      consiente: true,
      medio: 'presencial',
    });
    await api(app, 'dev-empleado', 'POST', `/api/sustituciones/${sid}/aviso-veterinario`, {
      medio: 'teléfono',
      resultado: 'conforme',
    });
    e.stock.datos = {}; // Hoy ya no queda el sustituto.
    const d = await api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, '2026-10-14', {
        cn: '999901',
        sustitucionId: sid,
        envases: [envase({ lote: 'GEN-PASADO', cnEscaneado: '999901' })],
      }),
    );
    expect(d.status).toBe(201);
    const [fila] = await h.db.select().from(dispensacion).where(eq(dispensacion.recetaId, id));
    expect(fila).toMatchObject({ cn: '999901', lote: 'GEN-PASADO', loteFefoRecomendado: null });
    await app.close();
  });

  it('una venta sin receta se registra con un lote que hoy no está y sin motivo', async () => {
    const { app, h } = await entorno({ ...FORMACION, stock: { '570025': [{ lote: 'L-HOY' }] } });
    const d = await api(app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: false,
      canal: 'presencial',
      cn: '570025',
      envases: [envase({ lote: 'L-PASADO', cnEscaneado: '570025' })],
      modo: 'retrospectivo',
      fechaOriginal: '2026-10-14',
      forzado: FORZAR_SIN_VENTA,
    });
    expect(d.status).toBe(201);
    const dispId = (d.json as { dispensaciones: string[] }).dispensaciones[0]!;
    const [fila] = await h.db.select().from(dispensacion).where(eq(dispensacion.id, dispId));
    expect(fila).toMatchObject({ lote: 'L-PASADO', loteFefoRecomendado: null, motivoLoteDistinto: null });
    await app.close();
  });
});

describe('specs/021 – lotes vendidos en la fecha original', () => {
  const DIA = '2026-10-13';
  const CAD = '2027-06-30';
  const venta = (cambios: Record<string, unknown> = {}) => ({
    id: 1,
    variant_id: 9001,
    quantity: -1,
    reason: 'sale_shipment',
    reference_number: 'T-2026-000101',
    reference_id: null,
    batch_number: 'B2026',
    expiry_date: CAD,
    ...cambios,
  });
  /** Entorno en formación con las ventas indicadas en Siweb360 (simulado) para CLAVUBAY. */
  async function conVentas(ventas: unknown[], relacionado = true, stock: object = SIN_STOCK_HOY) {
    const e = await entorno({ ...FORMACION, ...stock });
    // La base de datos se comparte entre las pruebas del fichero.
    await e.h.db.delete(siwebVariantMap).where(eq(siwebVariantMap.cn, '570016'));
    if (relacionado)
      await e.h.db.insert(siwebVariantMap).values({ cn: '570016', variantId: 9001, metodo: 'manual' });
    e.deps.siweb = {
      ...(e.deps.siweb ?? {}),
      client: {
        // Como Siweb360, filtra: si se pidiera otro día u otro tipo de movimiento, no habría ventas.
        movements: async (f: { variant_id: number; date_from: string; date_to: string; reason: string }) =>
          f.date_from === DIA && f.date_to === DIA && f.reason === 'sale_shipment'
            ? (ventas as { variant_id: number }[]).filter((v) => v.variant_id === f.variant_id)
            : [],
      },
    } as never;
    return e;
  }
  type App = Awaited<ReturnType<typeof entorno>>['app'];
  const consultar = (app: App) =>
    api(app, 'dev-empleado', 'POST', '/api/inventario/movimientos/retrospectivo', {
      cn: '570016',
      fechaOriginal: DIA,
      unidadesRequeridas: 1,
    });
  const deVentas = (cambios: Record<string, unknown> = {}) =>
    envase({ lote: 'B2026', caducidad: CAD, metodoCaptura: 'ventas_dia', cnEscaneado: null, ...cambios });
  async function registrar(app: App, envases: unknown[], cambios: Record<string, unknown> = {}) {
    const id = await crearReceta(app);
    await confirmar(app, id, (r) => {
      const c = recetaCorrecta()(r);
      return { ...c, lineas: c.lineas.map((l) => ({ ...l, cantidadEnvases: 2 })) };
    });
    return api(
      app,
      'dev-empleado',
      'POST',
      '/api/dispensaciones',
      entregaFormacion(id, DIA, { envases, forzado: null, ...cambios }),
    );
  }

  it('la consulta propone el único lote vendido', async () => {
    const { app } = await conVentas([venta()]);
    const r = await consultar(app);
    const lote = { lote: 'B2026', caducidad: CAD, unidades: 1, documentos: ['T-2026-000101'] };
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({
      lotes: [lote],
      propuesto: lote,
      unidadesSinLote: 0,
      motivoSinLotes: null,
      movimientos: [{ batch_number: 'B2026', expiry_date: CAD }],
    });
    await app.close();
  });

  it('con dos artículos del TPV para el mismo producto cuentan las ventas de ambos', async () => {
    const enSegundo = venta({ id: 2, variant_id: 9005, batch_number: 'A2026' });
    for (const [ventas, lotes, propuesto] of [
      [[enSegundo], ['A2026'], 'A2026'],
      [[venta(), enSegundo], ['A2026', 'B2026'], undefined],
    ] as const) {
      const { app, h } = await conVentas([...ventas]);
      await h.db.insert(siwebVariantMap).values({ cn: '570016', variantId: 9005, metodo: 'manual' });
      const r = await consultar(app);
      expect(r.json.lotes.map((l: { lote: string }) => l.lote)).toEqual(lotes);
      expect(r.json.propuesto?.lote).toBe(propuesto);
      await app.close();
    }
  });

  it('una venta sin número de documento no muestra el identificador interno', async () => {
    const { app } = await conVentas([venta({ reference_number: null, reference_id: '45120' })]);
    const r = await consultar(app);
    expect(r.json.propuesto).toMatchObject({ lote: 'B2026', documentos: [] });
    // La evidencia sigue guardando la referencia de la venta.
    expect(r.json.movimientos).toMatchObject([{ reference_number: '45120' }]);
    await app.close();
  });

  it('con dos lotes los devuelve ambos y no propone ninguno', async () => {
    const { app } = await conVentas([venta(), venta({ id: 2, batch_number: 'A2026' })]);
    const r = await consultar(app);
    expect(r.json.lotes.map((l: { lote: string }) => l.lote)).toEqual(['A2026', 'B2026']);
    expect(r.json.propuesto).toBeNull();
    await app.close();
  });

  it.each([
    ['SIN_VENTAS', [], true],
    ['VENTAS_SIN_LOTE', [venta({ batch_number: null, expiry_date: null })], true],
    ['PRODUCTO_SIN_RELACION', [venta()], false],
  ])('sin lotes explica la causa: %s', async (motivo, ventas, relacionado) => {
    const { app } = await conVentas(ventas, relacionado);
    const r = await consultar(app);
    expect(r.json).toMatchObject({ lotes: [], propuesto: null, motivoSinLotes: motivo });
    await app.close();
  });

  it('sin Siweb360 configurado la causa es CONSULTA_NO_DISPONIBLE', async () => {
    const { app } = await entorno(FORMACION);
    expect((await consultar(app)).json.motivoSinLotes).toBe('CONSULTA_NO_DISPONIBLE');
    await app.close();
  });

  it('registra el lote confirmado y guarda de dónde salió', async () => {
    const { app, h } = await conVentas([venta()]);
    const r = await registrar(app, [deVentas()]);
    expect(r.status).toBe(201);
    const dispId = (r.json as { dispensaciones: string[] }).dispensaciones[0]!;
    const [fila] = await h.db.select().from(dispensacion).where(eq(dispensacion.id, dispId));
    expect(fila).toMatchObject({ lote: 'B2026', caducidad: CAD, metodoCaptura: 'ventas_dia' });
    const [ev] = await h.db
      .select()
      .from(evidenciaStockRetrospectiva)
      .where(eq(evidenciaStockRetrospectiva.dispensacionId, dispId));
    expect(ev!.movimientosConsultados).toMatchObject([{ batch_number: 'B2026', expiry_date: CAD }]);
    await app.close();
  });

  it('admite completar la caducidad que la venta no trae', async () => {
    const { app } = await conVentas([venta({ expiry_date: null })]);
    expect((await registrar(app, [deVentas()])).status).toBe(201);
    await app.close();
  });

  it.each([
    ['lote no vendido', [deVentas({ lote: 'C2026' })]],
    ['caducidad distinta', [deVentas({ caducidad: '2028-01-31' })]],
    ['más envases que los vendidos', [deVentas({ unidades: 2 })]],
    ['más envases que los vendidos, en dos filas', [deVentas(), deVentas()]],
  ])('rechaza ventas_dia con %s, también forzando', async (_caso, envases) => {
    const { app } = await conVentas([venta()]);
    for (const forzado of [null, FORZAR_SIN_VENTA]) {
      const r = await registrar(app, envases, { forzado });
      expect(r.status).toBe(400);
      expect(codigoError(r)).toBe('VALIDACION');
    }
    await app.close();
  });

  it('el envase que excede lo vendido se registra como escrito a mano, con el aviso de siempre', async () => {
    const { app } = await conVentas([venta()]);
    const envases = [deVentas(), deVentas({ metodoCaptura: 'manual' })];
    expect(codigoError(await registrar(app, envases))).toBe('DISPENSACION_BLOQUEADA');
    expect((await registrar(app, envases, { forzado: FORZAR_SIN_VENTA })).status).toBe(201);
    await app.close();
  });

  it('en vivo no se admite', async () => {
    const { app } = await conVentas([venta()], true, {
      stock: { '570016': [{ lote: 'B2026', caducidad: CAD, disponible: 5 }] },
    });
    const r = await registrar(app, [deVentas()], { modo: 'en_vivo', fechaOriginal: null });
    expect(codigoError(r)).toBe('VALIDACION');
    await app.close();
  });

  it('un lote caducado en la fecha original se bloquea igual que escaneado', async () => {
    const { app } = await conVentas([venta({ expiry_date: '2026-10-01' })]);
    const codigosDe = async (metodoCaptura: string) => {
      const r = await registrar(app, [deVentas({ caducidad: '2026-10-01', metodoCaptura })]);
      expect(codigoError(r)).toBe('DISPENSACION_BLOQUEADA');
      return r.json.error.detalles;
    };
    const confirmado = await codigosDe('ventas_dia');
    expect(JSON.stringify(confirmado)).toContain('ENVASE_CADUCADO');
    expect(confirmado).toEqual(await codigosDe('scanner'));
    await app.close();
  });

  it('dos envases de lotes distintos se guardan cada uno con el suyo', async () => {
    const { app, h } = await conVentas([venta(), venta({ id: 2, batch_number: 'A2026' })]);
    const r = await registrar(app, [deVentas({ lote: 'A2026' }), deVentas()]);
    expect(r.status).toBe(201);
    const ids = (r.json as { dispensaciones: string[] }).dispensaciones;
    const filas = await h.db.select().from(dispensacion).where(inArray(dispensacion.id, ids));
    expect(filas.map((x) => [x.lote, x.metodoCaptura]).sort()).toEqual([
      ['A2026', 'ventas_dia'],
      ['B2026', 'ventas_dia'],
    ]);
    await app.close();
  });

  it.each(['scanner', 'manual'])(
    'otro lote (%s) se registra sin motivo y la evidencia guarda el vendido',
    async (m) => {
      const { app, h } = await conVentas([venta()]);
      const r = await registrar(app, [deVentas({ lote: 'C2026', metodoCaptura: m })]);
      expect(r.status).toBe(201);
      const dispId = (r.json as { dispensaciones: string[] }).dispensaciones[0]!;
      const [fila] = await h.db.select().from(dispensacion).where(eq(dispensacion.id, dispId));
      expect(fila).toMatchObject({ lote: 'C2026', metodoCaptura: m, motivoLoteDistinto: null });
      const [ev] = await h.db
        .select()
        .from(evidenciaStockRetrospectiva)
        .where(eq(evidenciaStockRetrospectiva.dispensacionId, dispId));
      expect(ev!.movimientosConsultados).toMatchObject([{ batch_number: 'B2026' }]);
      await app.close();
    },
  );

  it('en una sustitución solo valen los lotes vendidos del sustituto', async () => {
    const e = await conVentas([venta(), venta({ id: 2, variant_id: 9002, batch_number: 'GEN-1' })], true, {
      stock: { '999901': [{ lote: 'GEN-HOY', caducidad: CAD, disponible: 3 }] },
    });
    const { app, h } = e;
    await h.db
      .insert(siwebVariantMap)
      .values({ cn: '999901', variantId: 9002, metodo: 'manual' })
      .onConflictDoNothing();
    const id = await crearReceta(app);
    await confirmar(app, id, recetaCorrecta());
    await api(app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    const sustitucionId = (
      await api(app, 'dev-empleado', 'POST', '/api/sustituciones', {
        recetaId: id,
        lineaOrden: 1,
        cn: '999901',
      })
    ).json.id as string;
    await api(app, 'dev-empleado', 'POST', `/api/sustituciones/${sustitucionId}/consentimiento`, {
      consiente: true,
      medio: 'presencial',
    });
    await api(app, 'dev-empleado', 'POST', `/api/sustituciones/${sustitucionId}/aviso-veterinario`, {
      medio: 'teléfono',
      resultado: 'conforme',
    });
    const entregar = (lote: string) =>
      api(
        app,
        'dev-empleado',
        'POST',
        '/api/dispensaciones',
        entregaFormacion(id, DIA, {
          cn: '999901',
          sustitucionId,
          envases: [deVentas({ lote })],
          forzado: null,
        }),
      );
    expect(codigoError(await entregar('B2026'))).toBe('VALIDACION');
    expect((await entregar('GEN-1')).status).toBe(201);
    await app.close();
  });

  it('en una venta sin receta se comprueba igual', async () => {
    const { app, h } = await conVentas([venta({ variant_id: 9003, batch_number: 'SR-1' })]);
    await h.db
      .insert(siwebVariantMap)
      .values({ cn: '570025', variantId: 9003, metodo: 'manual' })
      .onConflictDoNothing();
    const vender = (lote: string) =>
      api(app, 'dev-empleado', 'POST', '/api/dispensaciones', {
        conReceta: false,
        canal: 'presencial',
        cn: '570025',
        envases: [deVentas({ lote })],
        modo: 'retrospectivo',
        fechaOriginal: DIA,
      });
    expect(codigoError(await vender('INVENTADO'))).toBe('VALIDACION');
    expect((await vender('SR-1')).status).toBe(201);
    await app.close();
  });
});

describe('specs/031 – fracción en modo formación', () => {
  const [CAJA, COMPRIMIDO, BLISTER] = [9201, 9202, 9203] as const;
  const venta = (variantId: number, quantity: number, lote: string) => ({
    id: variantId * 10,
    variant_id: variantId,
    quantity: -quantity,
    reason: 'sale_shipment',
    reference_number: `T-${variantId}`,
    batch_number: lote,
    expiry_date: '2027-06-30',
  });
  /** BENAZECARE (CN 570361) con sus ventas del día, por producto. */
  async function preparar(ventas: Record<number, object[]>) {
    const e = await entorno(FORMACION);
    await e.h.db.delete(siwebVariantMap);
    await e.h.db.delete(siwebVarianteFormato);
    await e.h.db.insert(siwebVariantMap).values({ cn: '570361', variantId: CAJA, metodo: 'manual' });
    await e.h.db.insert(siwebVarianteFormato).values(
      [COMPRIMIDO, BLISTER].map((variantId) => ({
        cn: '570361',
        variantId,
        tipo: 'fraccion' as const,
        formato: variantId === BLISTER ? 'blíster' : 'comprimido',
        contenido: variantId === BLISTER ? 14 : 1,
        metodo: 'auto' as const,
        verificadoPor: 'sistema',
        verificadoAt: new Date('2026-10-14T06:00:00Z'),
      })),
    );
    e.stock.formatos['570361'] = [
      { variantId: COMPRIMIDO, sku: 'V1', formato: 'comprimido', contenido: 1, lotes: [] },
      { variantId: BLISTER, sku: 'V2', formato: 'blíster', contenido: 14, lotes: [] },
    ];
    const consultas: number[] = [];
    e.deps.siweb = {
      ...(e.deps.siweb ?? {}),
      client: {
        movements: async (q: { variant_id: number }) => {
          consultas.push(q.variant_id);
          return ventas[q.variant_id] ?? [];
        },
      },
    } as never;
    const id = await crearReceta(e.app);
    await confirmar(e.app, id, (r) => {
      const c = recetaCorrecta()(r);
      return {
        ...c,
        indicacion: 'Insuficiencia renal crónica',
        lineas: c.lineas?.map((l) => ({
          ...l,
          cn: '570361',
          nregistro: '1865 ESP',
          cantidadEnvases: 1,
          unidadesForma: 20,
        })),
      };
    });
    const entregar = (envases: object[]) =>
      api(
        e.app,
        'dev-empleado',
        'POST',
        '/api/dispensaciones',
        entregaFormacion(id, '2026-10-13', {
          cn: '570361',
          envases: envases.map((x) => envase({ cnEscaneado: null, caducidad: '2027-06-30', ...x })),
          fraccion: { motivo: 'tratamiento', acuerdoPropietario: true },
          forzado: null,
        }),
      );
    return { ...e, id, entregar, consultas };
  }

  it('dos formatos: cada uno se comprueba con sus ventas y guarda su evidencia', async () => {
    const { h, entregar, consultas } = await preparar({
      [COMPRIMIDO]: [venta(COMPRIMIDO, 6, 'C-1')],
      [BLISTER]: [venta(BLISTER, 1, 'B-1')],
    });
    const r = await entregar([
      { varianteFraccion: BLISTER, unidades: 1, lote: 'B-1', metodoCaptura: 'ventas_dia' },
      { varianteFraccion: COMPRIMIDO, unidades: 6, lote: 'C-1' },
    ]);
    expect(r.status).toBe(201);
    expect(consultas.sort()).toEqual([COMPRIMIDO, BLISTER]);
    const evidencias = await h.db
      .select()
      .from(evidenciaStockRetrospectiva)
      .where(inArray(evidenciaStockRetrospectiva.dispensacionId, r.json.dispensaciones));
    expect(evidencias.sort((a, b) => a.variantId! - b.variantId!)).toMatchObject([
      { variantId: COMPRIMIDO, unidadesRequeridas: 6, unidadesEncontradas: 6, resultado: 'OK' },
      { variantId: BLISTER, unidadesRequeridas: 1, unidadesEncontradas: 1, resultado: 'OK' },
    ]);
  });

  it('sin venta de uno de los formatos, bloquea', async () => {
    const { entregar } = await preparar({ [BLISTER]: [venta(BLISTER, 1, 'B-1')] });
    const r = await entregar([
      { varianteFraccion: BLISTER, unidades: 1 },
      { varianteFraccion: COMPRIMIDO, unidades: 6 },
    ]);
    expect(r.status).toBe(422);
    expect(r.json.error.detalles.forzables).toEqual(['SIN_MOVIMIENTO_STOCK_RETROSPECTIVO']);
  });

  it.each([
    ['la venta de la caja', CAJA],
    ['la venta de una fracción', COMPRIMIDO],
  ])('tomada de una caja: basta %s, sin comparar cantidades', async (_c, variante) => {
    const { entregar } = await preparar({ [variante]: [venta(variante, 1, 'X-1')] });
    expect((await entregar([{ varianteFraccion: null, unidades: 14 }])).status).toBe(201);
  });

  it('en formación, lo que supera lo recetado se rechaza', async () => {
    const { entregar } = await preparar({ [BLISTER]: [venta(BLISTER, 2, 'B-1')] });
    const r = await entregar([{ varianteFraccion: BLISTER, unidades: 2 }]);
    expect(r.json.error.detalles.motivo).toBe('SUPERA_PRESCRITAS');
  });

  it('la consulta de ventas admite solo productos de fracción de ese medicamento', async () => {
    const { app } = await preparar({ [BLISTER]: [venta(BLISTER, 1, 'B-1')] });
    const consulta = (variantId?: number) =>
      api(app, 'dev-empleado', 'POST', '/api/inventario/movimientos/retrospectivo', {
        cn: '570361',
        fechaOriginal: '2026-10-13',
        unidadesRequeridas: 1,
        ...(variantId ? { variantId } : {}),
      });
    expect((await consulta(BLISTER)).json).toMatchObject({ estado: 'OK', unidadesEncontradas: 1 });
    // Sin formato cuentan solo las cajas: la venta de una fracción no es la de un envase.
    expect((await consulta()).json).toMatchObject({ estado: 'SIN_MOVIMIENTO' });
    expect((await consulta(4242)).status).toBe(400);
  });
});
