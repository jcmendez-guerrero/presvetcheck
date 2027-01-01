import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { auditEvent, conciliacion, dispensacion, propietario, receta, recetaLinea } from '@mmx/db';
import { RegistrosService } from '@mmx/reports';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, sinAuditoria, type Entorno } from './entorno';

let E: Entorno;
beforeAll(async () => {
  E = await entorno();
}, 180_000);
afterAll(async () => {
  await E.app.close();
});

const envase = {
  lote: 'CLV-2611',
  caducidad: '2026-11-30',
  unidades: 1,
  metodoCaptura: 'manual',
  cnEscaneado: '570016',
};
const dispensar = (recetaId: string, envases = [envase]) =>
  api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
    conReceta: true,
    recetaId,
    lineaOrden: 1,
    cn: '570016',
    envases,
  });
const anular = (id: string) =>
  api(E.app, 'dev-empleado', 'POST', `/api/dispensaciones/${id}/anular`, {
    motivo: 'Lote mal capturado al escanear',
  });

/** Receta evaluada de una línea con `envases` cajas de 570016. */
async function recetaLista(envases: number, registroDiferido = false) {
  const id = await crearReceta(E.app);
  await confirmar(E.app, id, (r) => {
    const c = recetaCorrecta()(r);
    return { ...c, registroDiferido, lineas: c.lineas?.map((l) => ({ ...l, cantidadEnvases: envases })) };
  });
  await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
  return id;
}

async function estados(recetaId: string) {
  const [r] = await E.h.db.select().from(receta).where(eq(receta.id, recetaId));
  const [l] = await E.h.db.select().from(recetaLinea).where(eq(recetaLinea.recetaId, recetaId));
  return { receta: r!.estado, linea: l!.estado };
}

describe('dispensación concurrente y anulación', () => {
  it('otra salida entre las comprobaciones y el guardado (doble clic) → CONFLICTO, sin pasar de lo prescrito', async () => {
    const id = await recetaLista(1);
    // PGlite ejecuta una consulta cada vez: se fuerza el cruce colando la otra petición justo al abrir la
    // transacción de la primera (la primera transacción de una dispensación es la de guardado).
    const db = E.deps.db;
    const original = db.transaction;
    let colada: Awaited<ReturnType<typeof dispensar>> | null = null;
    db.transaction = (async (...args: Parameters<typeof original>) => {
      db.transaction = original;
      colada = await dispensar(id);
      return original.apply(db, args);
    }) as typeof original;
    let r: Awaited<ReturnType<typeof dispensar>>;
    try {
      r = await dispensar(id);
    } finally {
      db.transaction = original;
    }
    expect(colada!.status).toBe(201);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('CONFLICTO');
    expect(await E.h.db.select().from(dispensacion).where(eq(dispensacion.recetaId, id))).toHaveLength(1);
  });

  it('un borrador no da por completo el registro pendiente de una receta entregada en parte (specs/027)', async () => {
    const id = await recetaLista(2, true);
    const r = await dispensar(id, [envase]);
    expect(r.status).toBe(201);
    expect((await estados(id)).receta).toBe('DISPENSADA_PARCIAL');
    const guardar = async (comprobadoConOriginal: boolean) => {
      const base = (await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`)).json.confirmacion;
      return api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${id}/confirmacion`, {
        ...base,
        comprobadoConOriginal,
        registroDiferido: false,
      });
    };
    const pendientes = async () =>
      ((await api(E.app, 'dev-empleado', 'GET', '/api/pendientes')).json.registros as { id: string }[]).map(
        (x) => x.id,
      );
    const registro = async () =>
      (
        await new RegistrosService({ ...E.deps, rules: E.deps.rules.bundle }).salidas(
          '2020-01-01',
          '2030-12-31',
          {
            incluirPropietario: false,
            dniCompleto: false,
          },
        )
      ).find((s) => s.recetaId === id)?.registro;
    expect((await guardar(false)).status).toBe(200);
    expect(await pendientes()).toContain(id);
    expect(await registro()).toBe('pendiente');
  });

  it('anular recalcula la línea y la receta: parcial, luego pendiente y editable', async () => {
    const id = await recetaLista(2);
    const r = await dispensar(id, [envase, envase]);
    expect(r.status).toBe(201);
    expect(await estados(id)).toEqual({ receta: 'DISPENSADA', linea: 'DISPENSADA' });
    const [a, b] = r.json.dispensaciones as string[];

    expect((await anular(a!)).status).toBe(200);
    expect(await estados(id)).toEqual({ receta: 'DISPENSADA_PARCIAL', linea: 'PENDIENTE_ENTREGA' });

    expect((await anular(b!)).status).toBe(200);
    expect(await estados(id)).toEqual({ receta: 'EVALUADA', linea: 'PENDIENTE' });
    // Ya no consta como dispensada: se puede corregir y volver a dispensar.
    const c = await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`);
    expect(c.json.estado).toBe('EVALUADA');
    expect((await dispensar(id)).status).toBe(201);
  });

  it('el ticket multi-receta no cuenta las salidas anuladas', async () => {
    const t = await api(E.app, 'dev-empleado', 'POST', '/api/demo/tpv', { cn: '570016', unidades: 1 });
    const numero = (t.json as { numero: string }).numero;
    const busq = await api(E.app, 'dev-empleado', 'GET', `/api/conciliacion/tickets?search=${numero}`);
    const ticketId = String((busq.json as { tickets: { id: number }[] }).tickets[0]!.id);

    const id = await recetaLista(2);
    const r = await dispensar(id, [envase, envase]);
    const [anulada, vigente] = r.json.dispensaciones as string[];
    expect((await anular(anulada!)).status).toBe(200);
    await api(E.app, 'dev-empleado', 'POST', '/api/conciliacion/tickets/vincular', {
      ticketId,
      ticketNumero: numero,
      recetaId: id,
    });

    const det = await api(E.app, 'dev-empleado', 'GET', `/api/conciliacion/tickets/${ticketId}`);
    expect(det.json.puedeConfirmar).toBe(true);
    expect(det.json.conciliacionLineas.find((l: { cn: string }) => l.cn === '570016')).toMatchObject({
      unidadesTicket: 1,
      unidadesDispensadasTotal: 1,
    });
    expect(
      (await api(E.app, 'dev-empleado', 'POST', `/api/conciliacion/tickets/${ticketId}/confirmar`)).status,
    ).toBe(200);
    const conc = await E.h.db.select().from(conciliacion).where(eq(conciliacion.ticket, numero));
    expect(conc.map((c) => c.dispensacionId)).toEqual([vigente]);
  });
});

describe('anulación de entregas en fracción (specs/031)', () => {
  const formato = (variantId: number, contenido: number | null) => ({
    variantId,
    sku: `PRUEBA-0002-CN570361-V${variantId}`,
    formato: contenido === 1 ? 'comprimido' : 'blíster',
    contenido,
    lotes: [{ lote: `F${variantId}`, disponible: 30 }],
  });
  const parte = (variante: number, unidades: number) => ({
    ...envase,
    lote: `F${variante}`,
    unidades,
    cnEscaneado: null,
    varianteFraccion: variante,
  });
  const entregar = (recetaId: string, envases: object[], confirmaNoSupera = false) =>
    api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: true,
      recetaId,
      lineaOrden: 1,
      cn: '570361',
      envases,
      fraccion: { motivo: 'tratamiento', acuerdoPropietario: true, confirmaNoSupera },
    });
  /** Receta de 20 comprimidos de BENAZECARE (caja de 28, sin cajas en el almacén). */
  async function recetaDe20(contenidoBlister: number | null) {
    E.stock.formatos['570361'] = [formato(1, 1), formato(2, contenidoBlister)];
    const id = await crearReceta(E.app);
    await confirmar(E.app, id, (r) => {
      const c = recetaCorrecta()(r);
      return {
        ...c,
        indicacion: 'Insuficiencia renal crónica',
        lineas: c.lineas?.map((l) => ({
          ...l,
          cn: '570361',
          nregistro: '1865 ESP',
          cantidadEnvases: null,
          unidadesForma: 20,
        })),
      };
    });
    return id;
  }

  it('anular la única salida reabre la línea', async () => {
    const id = await recetaDe20(14);
    const r = await entregar(id, [parte(2, 1)]);
    expect(await estados(id)).toEqual({ receta: 'DISPENSADA', linea: 'DISPENSADA' });
    expect((await anular(r.json.dispensaciones[0])).status).toBe(200);
    expect(await estados(id)).toEqual({ receta: 'EVALUADA', linea: 'PENDIENTE' });
    expect((await entregar(id, [parte(1, 20)])).status).toBe(201);
  });

  it('anular una de dos la deja a medias y lo que queda cuenta para el tope', async () => {
    const id = await recetaDe20(14);
    const r = await entregar(id, [parte(2, 1), parte(1, 6)]);
    expect((await anular(r.json.dispensaciones[1])).status).toBe(200);
    expect(await estados(id)).toEqual({ receta: 'DISPENSADA_PARCIAL', linea: 'PENDIENTE_ENTREGA' });
    expect((await entregar(id, [parte(1, 7)])).json.error.detalles.motivo).toBe('SUPERA_PRESCRITAS');
    expect((await entregar(id, [parte(1, 6)])).status).toBe(201);
    expect((await estados(id)).linea).toBe('DISPENSADA');
  });

  it('si no se sabe cuántas unidades tiene lo que queda, hay que confirmarlo', async () => {
    const id = await recetaDe20(null);
    const r = await entregar(id, [parte(2, 1), parte(1, 6)], true);
    expect(r.status).toBe(201);
    expect((await anular(r.json.dispensaciones[1])).status).toBe(200);
    expect((await entregar(id, [parte(1, 2)])).json.error.detalles.motivo).toBe('CONFIRMAR_CANTIDAD');
    expect((await entregar(id, [parte(1, 2)], true)).status).toBe(201);
  });
});

describe('recepción: doble envío al finalizar', () => {
  it('la segunda petición que llega a la vez se rechaza y no se finaliza dos veces', async () => {
    const r = await api(E.app, 'dev-empleado', 'POST', '/api/recepciones', {
      distribuidor: 'Distribuidora Test',
      albaran: 'ALB-DOBLE-1',
    });
    const rid = (r.json as { id: string }).id;
    const l = await api(E.app, 'dev-empleado', 'POST', `/api/recepciones/${rid}/lineas`, {
      cn: '570016',
      lote: 'L-2026-01',
      caducidad: '2027-12-31',
      unidades: 5,
      precioNetoCompra: '18.5000',
      precioCoste: '18.5000',
    });
    expect(l.status).toBe(201);
    const finalizar = () => api(E.app, 'dev-empleado', 'POST', `/api/recepciones/${rid}/finalizar`);
    // La otra petición termina justo cuando la primera abre su transacción (tras comprobar que estaba abierta).
    const db = E.deps.db;
    const original = db.transaction;
    let colada: Awaited<ReturnType<typeof finalizar>> | null = null;
    db.transaction = (async (...args: Parameters<typeof original>) => {
      db.transaction = original;
      colada = await finalizar();
      return original.apply(db, args);
    }) as typeof original;
    let fin: Awaited<ReturnType<typeof finalizar>>;
    try {
      fin = await finalizar();
    } finally {
      db.transaction = original;
    }
    expect(colada!.status).toBe(200);
    expect(fin.json.error.code).toBe('RECEPCION_NO_EDITABLE');
    const audits = await E.h.db
      .select()
      .from(auditEvent)
      .where(and(eq(auditEvent.entidadId, rid), eq(auditEvent.accion, 'recepcion_finalizar')));
    expect(audits).toHaveLength(1);
  });
});

describe('contacto voluntario de la venta sin receta en la tienda (specs/036)', () => {
  const CONTACTO = { nombre: 'Clienta Inventada', movil: '600333444' };
  const vender = (o: object = {}, lotes = ['ADQ-1']) =>
    api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: false,
      canal: 'presencial',
      cn: '570025',
      envases: lotes.map((lote) => ({ ...envase, lote, caducidad: '2027-03-31', cnEscaneado: '570025' })),
      ...o,
    });
  const borrar = (id: string, u: Parameters<typeof api>[1] = 'dev-admin') =>
    api(E.app, u, 'DELETE', `/api/dispensaciones/${id}/contacto`);
  const venta = async (id: string) =>
    (await E.h.db.select().from(dispensacion).where(eq(dispensacion.id, id)))[0]!;
  const contactoDe = async (id: string) =>
    (
      await E.h.db
        .select()
        .from(propietario)
        .where(eq(propietario.id, (await venta(id)).propietarioId!))
    )[0]!;

  it('sin datos no se guarda ninguna persona; con los dos, van cifrados', async () => {
    for (const p of [null, { nombre: '', movil: ' ' }]) {
      const r = await vender({ propietario: p });
      expect(r.status).toBe(201);
      expect((await venta(r.json.dispensaciones[0])).propietarioId).toBeNull();
    }
    const r = await vender({ propietario: CONTACTO });
    expect(r.status).toBe(201);
    const p = await contactoDe(r.json.dispensaciones[0]);
    expect(E.deps.cipher.decrypt(p.nombreEnc)).toBe(CONTACTO.nombre);
    expect(E.deps.cipher.decrypt(p.movilEnc)).toBe(CONTACTO.movil);
    expect(p).toMatchObject({ dniEnc: null, dniHash: null, direccionEnc: null });
  });

  it.each([
    ['solo el nombre', { nombre: CONTACTO.nombre }],
    ['solo el teléfono', { movil: CONTACTO.movil }],
    ['con dirección', { ...CONTACTO, direccion: 'Calle Inventada 9' }],
    ['con documento', { ...CONTACTO, dni: '12345678Z' }],
  ])('%s → 400 sin repetir el dato', async (_n, p) => {
    const r = await vender({ propietario: p });
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('VALIDACION');
    for (const x of Object.values(p)) expect(r.res.body).not.toContain(x);
  });

  it('borrarlo vacía todos los datos, no toca la venta y deja un apunte sin ellos', async () => {
    const ids: string[] = (await vender({ propietario: CONTACTO }, ['ADQ-1', 'ADQ-1'])).json.dispensaciones;
    expect(ids).toHaveLength(2);
    // Como una venta anterior a este cambio, con dirección y documento.
    const c = E.deps.cipher;
    await E.h.db
      .update(propietario)
      .set({
        direccionEnc: c.encrypt('Calle 9'),
        dniEnc: c.encrypt('12345678Z'),
        dniHash: c.blindIndex('12345678Z'),
      })
      .where(eq(propietario.id, (await venta(ids[0]!)).propietarioId!));
    const antes = await Promise.all(ids.map(venta));

    expect((await borrar(ids[0]!, 'dev-empleado')).status).toBe(403);
    expect((await borrar(ids[0]!, null)).status).toBe(401);
    const roto = await sinAuditoria(E, () => borrar(ids[0]!));
    expect(roto.status).toBe(500);
    expect((await contactoDe(ids[0]!)).nombreEnc).not.toBeNull();

    expect((await borrar(ids[0]!, 'dev-veterinaria')).status).toBe(204);
    expect(await contactoDe(ids[1]!)).toMatchObject({
      nombreEnc: null,
      movilEnc: null,
      direccionEnc: null,
      dniEnc: null,
      dniHash: null,
    });
    expect(await Promise.all(ids.map(venta))).toEqual(antes);
    const [a] = await E.h.db
      .select()
      .from(auditEvent)
      .where(and(eq(auditEvent.accion, 'contacto_voluntario_borrar'), eq(auditEvent.entidadId, ids[0]!)));
    expect(a).toMatchObject({ actor: 'dev-veterinaria', antes: null, despues: { cn: '570025' } });
    expect((a!.despues as { dispensaciones: string[] }).dispensaciones.sort()).toEqual([...ids].sort());
    expect((await borrar(ids[0]!)).status).toBe(404);

    const { consultas } = (
      await api(
        E.app,
        'dev-admin',
        'GET',
        '/api/trazabilidad/destinatarios/consultas?desde=2026-10-14&hasta=2026-10-14',
      )
    ).json;
    expect(consultas[0]).toMatchObject({ accion: 'borrado', cn: '570025', lote: null, entregas: 2 });
  });

  it('no se borra el de una receta o un pedido online, ni lo que no existe', async () => {
    const online = await vender({
      canal: 'online',
      propietario: { ...CONTACTO, direccion: 'Calle 1', dni: '12345678Z' },
    });
    expect((await borrar(online.json.dispensaciones[0])).status).toBe(400);
    const conReceta = await dispensar(await recetaLista(1));
    expect((await borrar(conReceta.json.dispensaciones[0])).status).toBe(400);
    expect((await borrar('00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});
