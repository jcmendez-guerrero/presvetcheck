import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { receta, recetaLinea, sustitucion } from '@mmx/db';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';

/** Lo que las respuestas dejaron de llevar, o toleran, al describirlas (specs/028, US1). */
let E: Entorno;
let id: string;
beforeAll(async () => {
  E = await entorno();
  id = await crearReceta(E.app);
  await confirmar(E.app, id, recetaCorrecta('R-RESP-1'));
}, 180_000);
afterAll(async () => {
  await E.app.close();
});

describe('respuestas descritas', () => {
  it('la receta no lleva la lectura en bruto de la imagen, solo su texto y el modelo', async () => {
    const { json } = await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`);
    // La pantalla solo necesita saber cuántos medicamentos se detectaron (specs/032).
    expect(json.extraido).toEqual({ especie: { texto: 'Perro' }, lineas: [{ orden: 1 }] });
    expect(Object.keys(json.extraccion).sort()).toEqual(['modelo', 'ocrTexto']);
  });

  it('una evaluación guardada con códigos que ya no existen no impide abrir la receta', async () => {
    await E.h.db
      .update(receta)
      .set({ evaluacion: { incidencias: [{ code: 'CODIGO_ANTIGUO' }] } as never })
      .where(eq(receta.id, id));
    const { status, json } = await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`);
    expect(status).toBe(200);
    expect(json.evaluacion).toBeNull();
  });

  it('una sustitución con un estado retirado en su historial se puede abrir', async () => {
    const [linea] = await E.h.db.select().from(recetaLinea).where(eq(recetaLinea.recetaId, id));
    const [s] = await E.h.db
      .insert(sustitucion)
      .values({
        recetaLineaId: linea!.id,
        cnPropuesto: '570016',
        equivalencia: { cn: '570016', nregistro: '1', nombre: 'N', labtitular: null, modo: 'POST' } as never,
        estado: 'FIRMADA_GARANTE',
        modo: 'POST',
        historial: [{ estado: 'VALIDADA', por: 'dev-empleado', at: '2026-01-01T00:00:00Z' }] as never,
      })
      .returning();
    const { status, json } = await api(E.app, 'dev-empleado', 'GET', `/api/sustituciones/${s!.id}`);
    expect(status).toBe(200);
    expect(json.historial[0].estado).toBe('VALIDADA');
  });

  it('los tickets llegan sin observaciones ni datos de la empresa', async () => {
    const cobro = await api(E.app, 'dev-empleado', 'POST', '/api/demo/tpv', { cn: '570016', unidades: 2 });
    const { json } = await api(
      E.app,
      'dev-empleado',
      'GET',
      `/api/conciliacion/tickets?search=${cobro.json.numero}`,
    );
    expect(Object.keys(json.tickets[0]).sort()).toEqual(
      ['estado', 'fecha', 'hora', 'id', 'items', 'numero', 'total'].sort(),
    );
    expect(json.tickets[0].items[0]).toMatchObject({ cantidad: 2, subtotal: expect.any(Number) });
  });
});
