import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { loadRules } from '@mmx/shared/node';
import { conRolApp, createTestDb } from '../src/testing';
import { cargarCatalogoEspecies } from '../src/especies';
import { importarMaestras } from '../src/seed/maestras';
import { MIGRATIONS_DIR, type DbHandle } from '../src/client';
import { appendAudit, verifyAuditChain } from '../src/audit';
import { ColumnCipher, maskDni } from '../src/crypto';
import {
  auditEvent,
  cimavetMaestra,
  dispensacion,
  distribuidor,
  especieConciliacion,
  plataformaRecetaElectronica,
  recepcion,
  recepcionLinea,
  reglaVersion,
  MAESTRA,
  movimientoJustificacion,
  siwebMovimiento,
} from '../src/schema';

let h: DbHandle;

/** Drizzle envuelve el error de PostgreSQL: se busca el mensaje en la cadena de `cause`. */
async function expectPgError(p: PromiseLike<unknown>, re: RegExp) {
  try {
    await p;
  } catch (e) {
    const msgs: string[] = [];
    for (let c: unknown = e; c; c = (c as { cause?: unknown }).cause) msgs.push(String((c as Error).message));
    expect(msgs.join(' | ')).toMatch(re);
    return;
  }
  expect.fail('se esperaba un error');
}
beforeAll(async () => {
  h = await createTestDb({ seed: true });
}, 60_000);
afterAll(async () => {
  await h.close();
});

const baseDisp = {
  canal: 'presencial',
  conReceta: true,
  cn: '570016',
  nombreFarmaco: 'CLAVUBAY',
  lote: 'L1',
  unidades: 1,
  metodoCaptura: 'manual',
  empleado: 'dev-empleado',
  fechaVenta: new Date('2026-10-14T10:00:00Z'),
};

it('las migraciones están todas en el diario y en orden: Drizzle se salta sin avisar una más antigua', () => {
  const { entries } = JSON.parse(readFileSync(join(MIGRATIONS_DIR, 'meta/_journal.json'), 'utf8')) as {
    entries: Array<{ idx: number; when: number; tag: string }>;
  };
  expect(entries.map((e) => `${e.tag}.sql`)).toEqual(
    readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort(),
  );
  const cuando = entries.map((e) => e.when);
  expect(cuando).toEqual([...new Set(cuando)].sort((a, b) => a - b));
});

describe('seed de maestros', () => {
  it('carga especies, formas, vías y unidades desde los diccionarios reales', async () => {
    const [esp] = await h.db
      .select()
      .from(cimavetMaestra)
      .where(sql`tipo = ${MAESTRA.ESPECIES} and clave = '14'`);
    expect(esp?.nombre).toBe('Perros');
    const [uni] = await h.db
      .select()
      .from(cimavetMaestra)
      .where(sql`tipo = ${MAESTRA.UNIDADES} and clave = '25'`);
    expect(uni?.nombre).toBe('Comprimido');
    const formas = await h.db.select().from(cimavetMaestra).where(eq(cimavetMaestra.tipo, MAESTRA.FORMAS));
    expect(formas.length).toBeGreaterThan(100);
  });

  it('carga las plataformas del listado del MAPA de 29/07/2026 como reconocidas (D-14)', async () => {
    const plats = await h.db.select().from(plataformaRecetaElectronica);
    expect(plats).toHaveLength(18);
    expect(plats.every((p) => p.reconocidaMapa === true)).toBe(true);
  });

  it('la migración 0030 verifica las pendientes y respeta lo que decidió administración', async () => {
    const poner = (id: string, reconocidaMapa: boolean | null) =>
      h.db
        .update(plataformaRecetaElectronica)
        .set({ reconocidaMapa })
        .where(eq(plataformaRecetaElectronica.id, id));
    await poner('recevet', null);
    const urlVerificacion = 'https://example.com/verificar';
    await h.db
      .update(plataformaRecetaElectronica)
      .set({ urlVerificacion })
      .where(eq(plataformaRecetaElectronica.id, 'recevet'));
    await poner('koolvet', false);
    await h.db.execute(
      sql.raw(readFileSync(new URL('../migrations/0030_plataformas_mapa.sql', import.meta.url), 'utf8')),
    );
    const plats = await h.db.select().from(plataformaRecetaElectronica);
    expect(plats).toHaveLength(18);
    expect(plats.filter((p) => !p.reconocidaMapa).map((p) => p.id)).toEqual(['koolvet']);
    expect(plats.find((p) => p.id === 'recevet')?.urlVerificacion).toBe(urlVerificacion);
    await poner('koolvet', true);
  });

  it('siembra las reglas activas', async () => {
    const reglas = await h.db.select().from(reglaVersion).where(eq(reglaVersion.activa, true));
    expect(reglas).toHaveLength(7);
  });
});

describe('dispensacion es append-only', () => {
  it('permite INSERT y rechaza UPDATE y DELETE', async () => {
    const [d] = await h.db.insert(dispensacion).values(baseDisp).returning();
    await expectPgError(
      h.db.update(dispensacion).set({ unidades: 2 }).where(eq(dispensacion.id, d!.id)),
      /solo inserción/,
    );
    await expectPgError(h.db.delete(dispensacion).where(eq(dispensacion.id, d!.id)), /solo inserción/);
  });

  it('la anulación es un contramovimiento y la vista deriva anulada_por', async () => {
    const [d] = await h.db
      .insert(dispensacion)
      .values({ ...baseDisp, lote: 'L2' })
      .returning();
    const [a] = await h.db
      .insert(dispensacion)
      .values({ ...baseDisp, lote: 'L2', anulaDispensacionId: d!.id, motivoAnulacion: 'error de captura' })
      .returning();
    const res = await h.db.execute(sql`select anulada_por from v_dispensacion where id = ${d!.id}`);
    const rows = (res as unknown as { rows: Array<{ anulada_por: string }> }).rows;
    expect(rows[0]?.anulada_por).toBe(a!.id);
    // Una dispensación no se anula dos veces.
    await expectPgError(
      h.db
        .insert(dispensacion)
        .values({ ...baseDisp, anulaDispensacionId: d!.id, motivoAnulacion: 'otra vez' }),
      /duplicate key|unique/,
    );
  });
});

describe('recepcion_linea es append-only tras finalizar', () => {
  it('se edita en ABIERTA y se bloquea al finalizar, salvo campos de sincronización', async () => {
    const [dist] = await h.db.select().from(distribuidor).limit(1);
    const [r] = await h.db
      .insert(recepcion)
      .values({ distribuidorId: dist!.id, fechaCompra: '2026-10-14', empleado: 'dev-empleado' })
      .returning();
    const [l] = await h.db
      .insert(recepcionLinea)
      .values({
        recepcionId: r!.id,
        numero: 1,
        cn: '570016',
        nombreFarmaco: 'CLAVUBAY',
        lote: 'A1',
        caducidad: '2027-12-31',
        unidades: 3,
        origenDatos: 'cimavet',
        empleado: 'dev-empleado',
      })
      .returning();
    await h.db.update(recepcionLinea).set({ unidades: 4 }).where(eq(recepcionLinea.id, l!.id));
    await h.db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, r!.id));
    await expectPgError(
      h.db.update(recepcionLinea).set({ unidades: 5 }).where(eq(recepcionLinea.id, l!.id)),
      /no se pueden modificar/,
    );
    await expectPgError(
      h.db.delete(recepcionLinea).where(eq(recepcionLinea.id, l!.id)),
      /no se puede borrar/,
    );
    await h.db.update(recepcionLinea).set({ estado: 'ENCOLADA' }).where(eq(recepcionLinea.id, l!.id));
    await expectPgError(
      h.db.insert(recepcionLinea).values({
        recepcionId: r!.id,
        numero: 2,
        nombreFarmaco: 'X',
        unidades: 1,
        origenDatos: 'manual',
        empleado: 'dev-empleado',
      }),
      /no admite líneas nuevas/,
    );
    await expectPgError(
      h.db.update(recepcion).set({ estado: 'ABIERTA' }).where(eq(recepcion.id, r!.id)),
      /reabrir/,
    );
  });

  // Retención (migración 0004): la purga borra las líneas finalizadas de más de 5 años, y solo esas.
  const lineaFinalizada = async (createdAt: Date) => {
    const [dist] = await h.db.select().from(distribuidor).limit(1);
    const [r] = await h.db
      .insert(recepcion)
      .values({ distribuidorId: dist!.id, fechaCompra: '2020-01-10', empleado: 'dev-empleado', createdAt })
      .returning();
    const [l] = await h.db
      .insert(recepcionLinea)
      .values({
        recepcionId: r!.id,
        numero: 1,
        nombreFarmaco: 'X',
        unidades: 1,
        origenDatos: 'manual',
        empleado: 'dev-empleado',
        createdAt,
      })
      .returning();
    await h.db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, r!.id));
    return l!.id;
  };
  const borrarConPurga = (id: string) =>
    h.db.transaction(async (tx) => {
      await tx.execute(sql`set local mmx.purga_retencion = 'on'`);
      await tx.delete(recepcionLinea).where(eq(recepcionLinea.id, id));
    });

  it('la purga de retención borra una línea finalizada de más de 5 años', async () => {
    const id = await lineaFinalizada(new Date('2020-01-10T10:00:00Z'));
    await borrarConPurga(id);
    expect(await h.db.select().from(recepcionLinea).where(eq(recepcionLinea.id, id))).toEqual([]);
  });

  it('ni con la marca de purga se borra una línea finalizada reciente', async () => {
    const id = await lineaFinalizada(new Date());
    await expectPgError(borrarConPurga(id), /no se puede borrar/);
  });

  it('sin la marca de purga no se borra una línea finalizada antigua', async () => {
    const id = await lineaFinalizada(new Date('2020-01-10T10:00:00Z'));
    await expectPgError(h.db.delete(recepcionLinea).where(eq(recepcionLinea.id, id)), /no se puede borrar/);
  });
});

describe('auditoría con cadena de hashes', () => {
  it('encadena eventos y detecta manipulación', async () => {
    await h.db.transaction(async (tx) => {
      await appendAudit(tx, {
        actor: 'dev-empleado',
        accion: 'crear',
        entidad: 'receta',
        entidadId: 'r1',
        despues: { b: 1, a: [1, 'x'] },
      });
      await appendAudit(tx, {
        actor: 'dev-empleado',
        accion: 'firmar',
        entidad: 'sustitucion',
        entidadId: 's1',
        antes: { e: 'A' },
        despues: { e: 'B' },
      });
    });
    expect(await verifyAuditChain(h.db)).toMatchObject({ ok: true, total: 2 });
    await expectPgError(h.db.update(auditEvent).set({ actor: 'x' }), /solo inserción/);
    // Manipulación saltándose el trigger (como haría un superusuario).
    await h.db.execute(sql`alter table audit_event disable trigger audit_event_append_only`);
    await h.db.execute(
      sql`update audit_event set actor = 'intruso' where seq = (select min(seq) from audit_event)`,
    );
    await h.db.execute(sql`alter table audit_event enable trigger audit_event_append_only`);
    const res = await verifyAuditChain(h.db);
    expect(res.ok).toBe(false);
    expect(res.roturaEn).toBeDefined();
  });
});

describe('cifrado de columnas', () => {
  const cipher = new ColumnCipher(Buffer.alloc(32, 7).toString('base64'));
  it('cifra y descifra, con IV aleatorio', () => {
    const a = cipher.encrypt('12345678Z');
    const b = cipher.encrypt('12345678Z');
    expect(a).not.toBe(b);
    expect(cipher.decrypt(a)).toBe('12345678Z');
    expect(cipher.encrypt(null)).toBeNull();
    expect(cipher.decrypt(null)).toBeNull();
    expect(() => cipher.decrypt('v0:xx')).toThrow();
  });
  it('índice ciego determinista y máscara de DNI', () => {
    expect(cipher.blindIndex('12345678z')).toBe(cipher.blindIndex(' 12345678Z '));
    expect(cipher.blindIndex(null)).toBeNull();
    expect(maskDni('12345678Z')).toBe('****5678Z');
    expect(maskDni('AB1234')).toBe('****234');
    expect(maskDni(null)).toBeNull();
    expect(() => new ColumnCipher('corta')).toThrow();
  });
});

describe('conciliación de movimientos de Siweb360 (specs/011)', () => {
  const mov = {
    id: 990001,
    variantId: 9001,
    cn: '570016',
    warehouseId: 21,
    quantity: -1,
    reason: 'damage',
    createdAtSiweb: new Date('2026-11-04T08:00:00Z'),
    leidoAt: new Date('2026-11-04T20:00:00Z'),
  };
  it('un movimiento leído dos veces no se duplica y no se puede editar ni borrar', async () => {
    await h.db.insert(siwebMovimiento).values(mov).onConflictDoNothing();
    await h.db
      .insert(siwebMovimiento)
      .values({ ...mov, quantity: -9 })
      .onConflictDoNothing();
    const filas = await h.db.select().from(siwebMovimiento).where(eq(siwebMovimiento.id, mov.id));
    expect(filas).toHaveLength(1);
    expect(filas[0]?.quantity).toBe(-1);
    await expectPgError(
      h.db.update(siwebMovimiento).set({ quantity: 0 }).where(eq(siwebMovimiento.id, mov.id)),
      /solo inserción/,
    );
    await expectPgError(h.db.delete(siwebMovimiento).where(eq(siwebMovimiento.id, mov.id)), /solo inserción/);
  });

  it('las justificaciones son append-only, exigen sus campos y solo se sustituyen una vez', async () => {
    const base = { movimientoId: mov.id, actor: 'empleado-1', at: new Date('2026-11-05T09:00:00Z') };
    const [j1] = await h.db
      .insert(movimientoJustificacion)
      .values({ ...base, tipo: 'MOTIVO', motivo: 'ROTURA', nota: 'Caja rota' })
      .returning();
    if (!j1) throw new Error('sin fila');
    await expectPgError(
      h.db
        .update(movimientoJustificacion)
        .set({ motivo: 'CADUCADO' })
        .where(eq(movimientoJustificacion.id, j1.id)),
      /solo inserción/,
    );
    await expectPgError(
      h.db.delete(movimientoJustificacion).where(eq(movimientoJustificacion.id, j1.id)),
      /solo inserción/,
    );
    // MOTIVO sin motivo, o justificación manual sin nota → CHECK.
    await expectPgError(
      h.db.insert(movimientoJustificacion).values({ ...base, tipo: 'MOTIVO', nota: 'sin motivo' }),
      /check/i,
    );
    await expectPgError(
      h.db.insert(movimientoJustificacion).values({ ...base, tipo: 'MOTIVO', motivo: 'ROTURA', nota: 'x' }),
      /check/i,
    );
    await h.db
      .insert(movimientoJustificacion)
      .values({ ...base, tipo: 'MOTIVO', motivo: 'CADUCADO', nota: 'Era caducado', sustituyeA: j1.id });
    await expectPgError(
      h.db
        .insert(movimientoJustificacion)
        .values({ ...base, tipo: 'MOTIVO', motivo: 'OTRO', nota: 'Otra vez', sustituyeA: j1.id }),
      /unique|duplicate/i,
    );
  });
});

describe('especies de CIMAVet (specs/037)', () => {
  const rules = loadRules(resolve(__dirname, '../../../config/rules')).bundle;
  const asignar = (textoNorm: string, especieId: number | null) =>
    h.db
      .insert(especieConciliacion)
      .values({ textoNorm, especieId, creadoPor: 'dev-veterinaria', createdAt: new Date() });

  it('el catálogo sale del diccionario real y vale la última asignación de cada texto', async () => {
    const c = await cargarCatalogoEspecies(h.db, rules);
    expect(c.ofrecidas[0]).toEqual({ id: 14, nombre: 'Perros', habitual: true, produccion: false });
    expect(c.ofrecidas.filter((e) => e.nombre === 'Pavos')).toHaveLength(1);
    expect(c.resolver('conejillo')).toBeNull();
    await asignar('conejillo', 14);
    await asignar('conejillo', 16);
    expect((await cargarCatalogoEspecies(h.db, rules)).resolver('Conejillo')).toBe(16);
    await asignar('conejillo', null);
    expect((await cargarCatalogoEspecies(h.db, rules)).resolver('Conejillo')).toBeNull();
  });

  it('las reglas solo nombran especies que existen en el diccionario', async () => {
    const c = await cargarCatalogoEspecies(h.db, rules);
    const { sinonimos, excluidas, genericas, produccion, habituales } = rules.especies;
    for (const id of [
      ...Object.values(sinonimos),
      ...excluidas,
      ...genericas,
      ...Object.keys(produccion).map(Number),
      ...habituales,
    ])
      expect(c.nombre(id), String(id)).not.toBeNull();
  });

  it('la app puede asignar, pero no cambiar ni borrar asignaciones', async () => {
    await conRolApp(h, async () => {
      await asignar('minino', 15);
      await expectPgError(h.db.update(especieConciliacion).set({ especieId: 14 }), /permission denied/);
      await expectPgError(h.db.delete(especieConciliacion), /permission denied/);
    });
    await expectPgError(h.db.delete(especieConciliacion), /solo inserción/);
    await expectPgError(h.db.execute(sql`truncate especie_conciliacion`), /solo inserción/);
  });

  it('una especie que desaparece del diccionario deja de estar vigente y puede volver', async () => {
    const dir = mkdtempSync(resolve(tmpdir(), 'especies-'));
    const original = readFileSync(
      resolve(__dirname, '../../../fixtures/nomenclator/DICCIONARIO_ESPECIES_DESTINO.xml'),
      'utf8',
    );
    const vigente = async () =>
      (
        await h.db
          .select({ v: cimavetMaestra.vigente })
          .from(cimavetMaestra)
          .where(sql`tipo = ${MAESTRA.ESPECIES} and clave = '14'`)
      )[0]?.v;
    const importar = (xml: string) => {
      writeFileSync(resolve(dir, 'DICCIONARIO_ESPECIES_DESTINO.xml'), xml);
      return importarMaestras(h.db, dir, { solo: [MAESTRA.ESPECIES] });
    };
    // Sin fichero o sin registros no se retira nada.
    await importarMaestras(h.db, dir, { solo: [MAESTRA.ESPECIES] });
    await importar('<vacio></vacio>');
    expect(await vigente()).toBe(true);
    await importar(original.replace('<cod_espdes>14</cod_espdes>', '<cod_espdes></cod_espdes>'));
    expect(await vigente()).toBe(false);
    await importar(original);
    expect(await vigente()).toBe(true);
  });
});
