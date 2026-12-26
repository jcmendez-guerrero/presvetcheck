import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, desc, eq } from 'drizzle-orm';
import { auditEvent, cimavetPresentacion, sustitucion } from '@mmx/db';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';

let E: Entorno;
beforeAll(async () => {
  E = await entorno();
}, 180_000);

afterAll(async () => {
  await E.app.close();
});

describe('POST /api/recetas/:id/lineas/:orden/sustituir-manual (FR-017)', () => {
  it('rechaza si el motivo tiene menos de 5 caracteres', async () => {
    const recetaId = await crearReceta(E.app);
    await confirmar(E.app, recetaId, recetaCorrecta('R-SUST-01'));
    await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${recetaId}/evaluar`, {});

    const res = await api(
      E.app,
      'dev-empleado',
      'POST',
      `/api/recetas/${recetaId}/lineas/1/sustituir-manual`,
      {
        cn: '999901',
        motivo: 'abc', // < 5 chars
      },
    );

    expect(res.status).toBe(400);
  });

  it('rechaza sustitución manual si existe un BLOQUEANTE_DURO (ej. prescripción excepcional)', async () => {
    const recetaId = await crearReceta(E.app);
    // Prescripción en cascada / excepcional: RD 1157/2021 no admite sustitución por dispensador
    await confirmar(E.app, recetaId, (r) => ({
      ...recetaCorrecta('R-SUST-02')(r),
      clasePrescripcion: 'excepcional',
    }));
    await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${recetaId}/evaluar`, {});

    const res = await api(
      E.app,
      'dev-empleado',
      'POST',
      `/api/recetas/${recetaId}/lineas/1/sustituir-manual`,
      {
        cn: '999901',
        motivo: 'Falta de stock del prescrito; intento sustituir',
      },
    );

    expect(res.status).toBe(422);
    expect(res.json).toMatchObject({
      error: { code: 'SUSTITUCION_BLOQUEO_DURO' },
    });
  });

  it('permite sustitución manual con motivo válido, genera sustitución y registra evento de auditoría', async () => {
    const recetaId = await crearReceta(E.app);
    await confirmar(E.app, recetaId, recetaCorrecta('R-SUST-03'));
    await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${recetaId}/evaluar`, {});

    const motivo =
      'Falta de stock en almacén del prescrito Clavubay; sustituido por Genériclav con acuerdo del tutor';
    const res = await api(
      E.app,
      'dev-empleado',
      'POST',
      `/api/recetas/${recetaId}/lineas/1/sustituir-manual`,
      {
        cn: '999901',
        motivo,
      },
    );

    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      ok: true,
      sustitucionId: expect.any(String),
    });

    const sustitucionId = res.json.sustitucionId;

    // Verificar en BD la fila de sustitucion
    const [sust] = await E.deps.db.select().from(sustitucion).where(eq(sustitucion.id, sustitucionId));
    expect(sust).toBeDefined();
    expect(sust?.cnPropuesto).toBe('999901');
    expect(sust?.modo).toBe('POST');

    // Verificar que se registró el evento inmutable de auditoría
    const eventos = await E.deps.db
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.accion, 'SUSTITUCION_SOBREESCRITA'));
    expect(eventos.length).toBeGreaterThan(0);
    const ev = eventos.find(
      (e) => (e.despues as { sustitucionId?: string })?.sustitucionId === sustitucionId,
    );
    expect(ev).toBeDefined();
    expect(ev?.actor).toBe('dev-empleado');
    expect((ev?.despues as { motivo?: string })?.motivo).toBe(motivo);
  });
});

describe('fracción sin envases completos (specs/031)', () => {
  const formato = (variantId: number, nombre: string, contenido: number, disponible: number) => ({
    variantId,
    sku: `PRUEBA-0001-CN570016-V${variantId}`,
    formato: nombre,
    contenido,
    lotes: [{ disponible }],
  });
  /** CLAVUBAY fraccionable, sin cajas, con dos formatos y un equivalente con existencias. */
  beforeAll(async () => {
    await E.h.db
      .update(cimavetPresentacion)
      .set({ dispensacionFraccionada: true, fraccionesAutorizadas: '2 fracciones de 5 comprimidos' })
      .where(eq(cimavetPresentacion.cn, '570016'));
    E.stock.datos = { '999901': [{ lote: 'GEN-1' }] };
    E.stock.formatos = {
      '570016': [formato(1, 'comprimido', 1, 8), formato(2, 'blíster 5 comprimidos', 5, 2)],
    };
  });
  const receta = async () => {
    const id = await crearReceta(E.app);
    await confirmar(E.app, id, recetaCorrecta());
    return id;
  };
  const evaluar = async (id: string, body: object = {}) =>
    (await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, body)).json.lineas[0].resultado;
  const auditoria = async (accion: string, entidadId: string) =>
    (
      await E.h.db
        .select()
        .from(auditEvent)
        .where(and(eq(auditEvent.accion, accion), eq(auditEvent.entidadId, entidadId)))
        .orderBy(desc(auditEvent.seq))
    )[0]?.despues;

  it('se propone, con cada formato por separado, antes que el equivalente', async () => {
    const r = await evaluar(await receta());
    expect(r.decision).toBe('DISPENSAR_FRACCION');
    expect(r.evidencias.fraccion).toMatchObject({
      autorizada: true,
      prescritas: 10,
      formatos: [
        { variantId: 1, disponible: 8 },
        { variantId: 2, disponible: 2 },
      ],
    });
  });

  it('si el propietario no la quiere, se sustituye y queda anotado', async () => {
    const id = await receta();
    expect((await evaluar(id, { sinFraccion: [1] })).decision).toBe('SUSTITUIR');
    expect(await auditoria('receta_evaluar', id)).toMatchObject({ lineas: [{ fraccionRechazada: true }] });
    const s = await api(E.app, 'dev-empleado', 'POST', '/api/sustituciones', {
      recetaId: id,
      lineaOrden: 1,
      cn: '999901',
    });
    expect(s.status).toBeLessThan(300);
    expect(await auditoria('sustitucion_crear', s.json.id)).toMatchObject({ fraccionRechazada: true });
  });

  it('sin fracciones que ofrecer no se anota ningún rechazo', async () => {
    const formatos = E.stock.formatos;
    E.stock.formatos = {};
    try {
      const id = await receta();
      await evaluar(id, { sinFraccion: [1] });
      const [linea] = ((await auditoria('receta_evaluar', id)) as { lineas: object[] }).lineas;
      expect(linea).not.toHaveProperty('fraccionRechazada');
    } finally {
      E.stock.formatos = formatos;
    }
  });

  it('la revisión recibe las fracciones aparte de las cajas', async () => {
    const r = await api(E.app, 'dev-empleado', 'GET', '/api/stock/570016/fefo?unidades=1');
    expect(r.json).toMatchObject({
      estado: 'OK',
      propuesta: { disponibleTotal: 0 },
      fracciones: {
        estado: 'OK',
        formatos: [
          { formato: 'comprimido', disponible: 8, primerLote: { lote: 'F1-0' } },
          { formato: 'blíster 5 comprimidos', disponible: 2 },
        ],
      },
    });
    const otro = await api(E.app, 'dev-empleado', 'GET', '/api/stock/999901/fefo?unidades=1');
    expect(otro.json.fracciones).toBeNull();
    // Sin poder leerlas, la revisión lo sabe y no dice que no hay.
    E.stock.fraccionesNoDisponibles = true;
    try {
      const sin = await api(E.app, 'dev-empleado', 'GET', '/api/stock/570016/fefo?unidades=1');
      expect(sin.json.fracciones).toEqual({ estado: 'NO_DISPONIBLE', formatos: [] });
    } finally {
      E.stock.fraccionesNoDisponibles = false;
    }
  });
});
