import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  auditEvent,
  movimientoJustificacion,
  outbox,
  recepcion,
  recepcionAjuste,
  recepcionLinea,
  siwebMovimiento,
  verifyAuditChain,
} from '@mmx/db';
import { RegistrosService } from '@mmx/reports';
import { OutboxService, candidatosVinculo } from '@mmx/siweb';
import { RetiradasService } from '../src/servicios/retiradas';
import { api, entorno, type Entorno } from './entorno';

/** Anular una línea errónea de una recepción ya finalizada. */
let E: Entorno;
let n = 0;
const CN = '570016';
const pedir = (m: 'GET' | 'POST' | 'DELETE', ruta: string, body?: unknown) =>
  api(E.app, 'dev-empleado', m, `/api/recepciones${ruta}`, body as never);
const anular = (rid: string, lid: string, motivo = 'Medicamento equivocado') =>
  pedir('POST', `/${rid}/lineas/${lid}/anular`, { motivo });
const estado = (lid: string, e: string) =>
  E.h.db.update(recepcionLinea).set({ estado: e }).where(eq(recepcionLinea.id, lid));

/** Recepción con una línea buena y otra errónea, del mismo medicamento y distinto lote. */
async function dosLineas(finalizar = true) {
  const rid = (await pedir('POST', '', { distribuidor: 'Distribuidora Test', albaran: `ANU-${++n}` })).json
    .id as string;
  const lotes = { buena: `BUENO-${n}`, mala: `MALO-${n}` };
  for (const lote of [lotes.buena, lotes.mala]) {
    const r = await pedir('POST', `/${rid}/lineas`, {
      cn: CN,
      lote,
      caducidad: '2027-12-31',
      unidades: 2,
      precioNetoCompra: '10',
      ivaPct: 10,
    });
    expect(r.status).toBe(201);
  }
  if (finalizar) expect((await pedir('POST', `/${rid}/finalizar`)).status).toBe(200);
  const det = (await pedir('GET', `/${rid}`)).json;
  const id = (lote: string) => det.lineas.find((l: { lote: string }) => l.lote === lote).id as string;
  return { rid, lotes, buena: id(lotes.buena), mala: id(lotes.mala), total: Number(det.totales.base) };
}

beforeAll(async () => {
  E = await entorno();
});

describe('anular una línea de una recepción finalizada', () => {
  it('la conserva con su contramovimiento y auditoría, y deja de contar en totales, registros y retiradas', async () => {
    const { rid, lotes, mala, total } = await dosLineas();
    const r = await anular(rid, mala);
    expect(r.status).toBe(200);
    expect(r.json.lineas).toHaveLength(2);
    expect(r.json.lineas.find((l: { id: string }) => l.id === mala)).toMatchObject({
      estado: 'ANULADA',
      unidades: 2,
      anulacion: { motivo: 'Medicamento equivocado', empleado: 'dev-empleado' },
    });
    expect(Number(r.json.totales.base)).toBe(total / 2);

    const ajustes = await E.h.db
      .select()
      .from(recepcionAjuste)
      .where(eq(recepcionAjuste.recepcionLineaId, mala));
    expect(ajustes).toMatchObject([{ unidades: -2, motivo: 'Medicamento equivocado' }]);
    expect(
      await E.h.db
        .select()
        .from(auditEvent)
        .where(and(eq(auditEvent.accion, 'recepcion_linea_anular'), eq(auditEvent.entidadId, mala))),
    ).toHaveLength(1);
    expect((await verifyAuditChain(E.h.db)).ok).toBe(true);

    const reg = new RegistrosService({ db: E.h.db, cipher: E.deps.cipher, rules: E.deps.rules.bundle });
    const entradas = (await reg.entradas('2026-01-01', '2026-12-31')).map((e) => e.lote);
    expect(entradas).toContain(lotes.buena);
    expect(entradas).not.toContain(lotes.mala);
    expect((await reg.buscarLotes({ q: lotes.buena })).lotes).toHaveLength(1);
    expect((await reg.buscarLotes({ q: lotes.mala })).lotes).toEqual([]);
    const conocidos = [...(await new RetiradasService(E.deps).lotesConocidos(CN)).values()].map(
      (l) => l.lote,
    );
    expect(conocidos).toContain(lotes.buena);
    expect(conocidos).not.toContain(lotes.mala);

    // Una sola vez.
    expect((await anular(rid, mala)).json.error.code).toBe('CONFLICTO');
  });

  it('pide motivo, y con la recepción abierta la línea se quita sin más', async () => {
    const { rid, mala } = await dosLineas(false);
    expect((await anular(rid, mala)).json.error.code).toBe('VALIDACION');
    expect((await pedir('DELETE', `/${rid}/lineas/${mala}`)).status).toBe(204);
    const otra = await dosLineas();
    expect((await anular(otra.rid, otra.mala, ' x ')).json.error.detalles).toMatchObject({ campo: 'motivo' });
    // La línea tiene que ser de esa recepción.
    expect((await anular(rid, otra.mala)).status).toBe(404);
  });

  it.each(['ENCOLADA', 'SINCRONIZADA', 'ERROR'])('no anula una línea con stock %s', async (e) => {
    const { rid, mala } = await dosLineas();
    await estado(mala, e);
    expect((await anular(rid, mala)).json.error.code).toBe('CONFLICTO');
    expect(
      await E.h.db.select().from(recepcionAjuste).where(eq(recepcionAjuste.recepcionLineaId, mala)),
    ).toEqual([]);
  });

  it('no anula una línea vinculada a un movimiento de Siweb360; anulada, ya no se ofrece para vincular', async () => {
    const { rid, buena, mala } = await dosLineas();
    const [r] = await E.h.db.select().from(recepcion).where(eq(recepcion.id, rid));
    const at = new Date(`${r!.fechaRecepcion ?? r!.fechaCompra}T10:00:00Z`);
    await E.h.db.insert(siwebMovimiento).values({
      id: 990001,
      variantId: 1,
      cn: CN,
      warehouseId: 21,
      quantity: 2,
      reason: 'purchase_receipt',
      createdAtSiweb: at,
      leidoAt: at,
    });
    await anular(rid, mala);
    const ids = (await candidatosVinculo(E.h.db, 990001)).map((c) => c.id);
    expect(ids).toContain(buena);
    expect(ids).not.toContain(mala);
    await E.h.db.insert(movimientoJustificacion).values({
      movimientoId: 990001,
      tipo: 'VINCULO_RECEPCION',
      recepcionLineaId: buena,
      nota: 'Entrada dada a mano',
      actor: 'dev-empleado',
      at,
    });
    expect((await anular(rid, buena)).json.error.code).toBe('CONFLICTO');
  });

  it('pendiente de alta: un alta posterior no le da stock, no se envía lo que tenía en cola y la recepción se cierra', async () => {
    const { rid, buena, mala } = await dosLineas();
    const servicio = new OutboxService(E.h.db, null as never, {
      modo: 'entries_only',
      almacenId: async () => 21,
      pruebaVigente: async () => null,
    });
    const previo = E.deps.siweb;
    E.deps.siweb = { outbox: servicio } as never;
    try {
      await estado(buena, 'SINCRONIZADA');
      await estado(mala, 'PENDIENTE_ALTA_SIWEB');
      await E.h.db.insert(outbox).values({
        operation: 'siweb_actualizar_coste_proveedor',
        payload: {},
        idempotencyKey: `MMX-PRV-${rid}-L2`,
        entidad: 'recepcion_linea',
        entidadId: mala,
        status: 'needs_supplier',
      });
      const r = await anular(rid, mala);
      expect(r.status).toBe(200);
      expect(r.json.estado).toBe('SINCRONIZADA');
      await servicio.reencolarPendientesAlta(CN, 77);
      await E.h.db.transaction((tx) => servicio.encolarRecepcion(tx, rid));
      const envios = await E.h.db.select().from(outbox).where(eq(outbox.entidadId, mala));
      expect(envios.map((f) => f.status)).toEqual(['superseded']);
      const [l] = await E.h.db.select().from(recepcionLinea).where(eq(recepcionLinea.id, mala));
      expect(l!.estado).toBe('ANULADA');
    } finally {
      E.deps.siweb = previo;
    }
  });
});
