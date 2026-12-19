import { beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  cimavetMedicamento,
  cimavetPresentacion,
  distribuidor,
  entradaImportada,
  importacion,
  movimientoJustificacion,
  recepcion,
  recepcionLinea,
  salidaImportada,
  siwebMovimiento,
} from '@mmx/db';
import { FichaMedicamento } from '@mmx/shared';
import { api, entorno, type Entorno } from './entorno';

/** Ficha del medicamento desde Registros (specs/020). Periodo propio para no mezclarse con la demostración. */
const P = 'desde=2025-03-01&hasta=2025-03-31';
const FUERA = '123456'; // no está en el catálogo
let E: Entorno;

const ver = (cn: string, q = P) => api(E.app, 'dev-empleado', 'GET', `/api/registros/medicamento/${cn}?${q}`);

async function salida(o: { cn: string; lote: string; unidades: number; anula?: string }) {
  const r = await E.deps.db.execute(sql`
    insert into dispensacion (id, canal, con_receta, cn, nombre_farmaco, lote, unidades, metodo_captura, empleado,
      fecha_venta, anula_dispensacion_id)
    values (gen_random_uuid(), 'presencial', false, ${o.cn}, 'Med', ${o.lote}, ${o.unidades}, 'manual', 'e',
      '2025-03-10T10:00:00Z'::timestamptz, ${o.anula ?? null}::uuid)
    returning id`);
  const filas = (Array.isArray(r) ? r : (r as unknown as { rows: unknown[] }).rows) as { id: string }[];
  return filas[0]!.id;
}

async function baja(id: number, cn: string, quantity: number) {
  await E.deps.db.insert(siwebMovimiento).values({
    id,
    cn,
    variantId: 1,
    warehouseId: 1,
    quantity,
    batchNumber: 'FI-A',
    reason: 'manual',
    createdAtSiweb: new Date('2025-03-12T10:00:00Z'),
    leidoAt: new Date('2025-03-12T11:00:00Z'),
  });
  await E.deps.db.insert(movimientoJustificacion).values({
    movimientoId: id,
    tipo: 'MOTIVO',
    motivo: 'ROTURA',
    nota: 'nota libre',
    actor: 'e',
    at: new Date('2025-03-12T12:00:00Z'),
  });
}

beforeAll(async () => {
  E = await entorno();
  const db = E.deps.db;
  const [dist] = await db.insert(distribuidor).values({ nombre: 'Distribuidora Ficha' }).returning();
  const [rec] = await db
    .insert(recepcion)
    .values({
      distribuidorId: dist!.id,
      albaran: 'FI-1',
      fechaCompra: '2025-03-02',
      fechaRecepcion: '2025-03-03',
      empleado: 'e',
    })
    .returning();
  await db.insert(recepcionLinea).values([
    {
      recepcionId: rec!.id,
      numero: 1,
      cn: '570016',
      nombreFarmaco: 'Med',
      lote: 'FI-A',
      caducidad: '2027-06-30',
      unidades: 10,
      origenDatos: 'manual',
      empleado: 'e',
    },
    {
      recepcionId: rec!.id,
      numero: 2,
      cn: FUERA,
      nombreFarmaco: 'Descatalogado',
      lote: 'X',
      unidades: 1,
      origenDatos: 'manual',
      empleado: 'e',
    },
  ] as (typeof recepcionLinea.$inferInsert)[]);
  await db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, rec!.id));
  await salida({ cn: '570016', lote: 'FI-A', unidades: 3 });
  const anulada = await salida({ cn: '570016', lote: 'FI-A', unidades: 5 });
  await salida({ cn: '570016', lote: 'FI-A', unidades: 5, anula: anulada });
  await salida({ cn: '999901', lote: 'OTRO', unidades: 1 });
  await baja(990001, '570016', -1);

  // Importaciones: una vigente, con propietario, y otra anulada.
  const imps = await db
    .insert(importacion)
    .values([
      { tipo: 'salidas', fichero: 'a.csv', sha256: 'ficha-a', filas: 1, creadaPor: 'e' },
      {
        tipo: 'entradas',
        fichero: 'b.csv',
        sha256: 'ficha-b',
        filas: 1,
        creadaPor: 'e',
        anuladaAt: new Date('2025-04-01T00:00:00Z'),
      },
    ])
    .returning();
  const c = E.deps.cipher;
  await db.insert(salidaImportada).values({
    importacionId: imps[0]!.id,
    fila: 1,
    fecha: '2025-03-20',
    plantilla: 'A',
    nombreFarmaco: 'Med',
    cn: '570016',
    lote: 'FI-B',
    unidades: 2,
    numeroReceta: 'R-IMP',
    propietarioNombreEnc: c.encrypt('Propietaria Inventada'),
    propietarioMovilEnc: c.encrypt('600111222'),
    propietarioDniEnc: c.encrypt('12345678Z'),
    propietarioDireccionEnc: c.encrypt('Calle Inventada 1'),
  });
  await db.insert(entradaImportada).values({
    importacionId: imps[1]!.id,
    fila: 1,
    fecha: '2025-03-04',
    distribuidor: 'D',
    nombreFarmaco: 'Med',
    cn: '570016',
    lote: 'FI-ANULADA',
    unidades: 99,
  });
});

describe('GET /api/registros/medicamento/:cn', () => {
  it('reúne catálogo y movimientos por lote, sin lo anulado en los totales', async () => {
    const r = await ver('570016');
    expect(r.status).toBe(200);
    const f = FichaMedicamento.parse(r.json);
    expect(f.catalogo).toMatchObject({ nregistro: '1868 ESP', receta: true, psicotropo: false });
    expect(f.catalogo!.forma).toBeTruthy();
    expect(f.lotes.map((l) => l.lote)).toEqual(['FI-A', 'FI-B']);
    expect(f.lotes[0]!.totales).toMatchObject({ entradas: 10, salidas: 3, bajas: 1, altas: 0 });
    expect(f.lotes[1]!.movimientos[0]).toMatchObject({
      tipo: 'salida_con_receta',
      importado: true,
      referencia: 'R-IMP',
    });
  });

  it('coincide con los registros de entradas, salidas y bajas (SC-005)', async () => {
    const f = FichaMedicamento.parse((await ver('570016')).json);
    const sumar = async (tipo: string, col: string) => {
      const t = (await api(E.app, 'dev-empleado', 'GET', `/api/registros/${tipo}?${P}`)).json.tablas[0] as {
        columnas: string[];
        filas: (string | number)[][];
      };
      const i = (n: string) => t.columnas.indexOf(n);
      return t.filas
        .filter((x) => x[i('CÓDIGO NACIONAL')] === '570016' && x[i('LOTE')] === 'FI-A')
        .filter((x) => i('ANULADA (S/N)') < 0 || x[i('ANULADA (S/N)')] === 'N')
        .reduce((s, x) => s + Number(x[i(col)]), 0);
    };
    const a = f.lotes.find((l) => l.lote === 'FI-A')!.totales;
    expect(await sumar('entradas', 'UNIDADES')).toBe(a.entradas);
    expect(await sumar('todas-salidas', 'UNIDADES DISPENSADAS')).toBe(a.salidas);
    expect(await sumar('bajas', 'UNIDADES')).toBe(a.bajas);
  });

  it('nunca devuelve datos del propietario ni notas, aunque se pidan (FR-020)', async () => {
    const r = await ver('570016', `${P}&incluirPropietario=1&dniCompleto=1`);
    expect(r.status).toBe(200);
    for (const dato of ['Propietaria', '600111222', '5678', 'Inventada', 'nota libre'])
      expect(r.res.body).not.toContain(dato);
  });

  it('fuera del catálogo: datos de los movimientos', async () => {
    const r = await ver(FUERA);
    expect(r.json).toMatchObject({ nombre: 'Descatalogado', catalogo: null });
    expect(r.json.lotes).toHaveLength(1);
  });

  it('en el catálogo y sin movimientos: sin lotes', async () => {
    const r = await ver('570016', 'desde=2024-01-01&hasta=2024-01-31');
    expect(r.status).toBe(200);
    expect(r.json.lotes).toEqual([]);
  });

  it('las altas justificadas solo salen en un psicótropo', async () => {
    const db = E.deps.db;
    await baja(990002, '570016', 4);
    expect((await ver('570016')).json.totales.altas).toBe(0);
    const [p] = await db
      .select({ cn: cimavetPresentacion.cn })
      .from(cimavetPresentacion)
      .innerJoin(cimavetMedicamento, eq(cimavetMedicamento.nregistro, cimavetPresentacion.nregistro))
      .where(eq(cimavetMedicamento.psicotropo, true))
      .limit(1);
    await baja(990003, p!.cn, 4);
    expect((await ver(p!.cn)).json).toMatchObject({
      catalogo: { psicotropo: true },
      totales: { altas: 4, entradas: 0 },
    });
  });

  it.each([
    ['sin catálogo ni movimientos', '111111', P, 404],
    ['código no válido', 'abc', P, 400],
    ['sin fechas', '570016', '', 400],
    ['fecha mal formada', '570016', 'desde=01/03/2025&hasta=2025-03-31', 400],
  ])('%s → %i', async (_n, cn, q, status) => {
    expect((await ver(cn, q)).status).toBe(status);
  });

  it.each([
    [null, 401],
    ['dev-empleado', 200],
    ['dev-veterinaria', 200],
    ['dev-admin', 200],
  ] as const)('permisos: %s → %i', async (u, status) => {
    expect((await api(E.app, u, 'GET', `/api/registros/medicamento/570016?${P}`)).status).toBe(status);
  });
});
