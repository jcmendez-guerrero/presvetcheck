import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { desc, eq, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import {
  accesoApi,
  appendAudit,
  auditEvent,
  dispensacion,
  distribuidor,
  importacion,
  movimientoJustificacion,
  pedidoPendiente,
  propietario,
  receta,
  recepcion,
  recetaLinea,
  retirada,
  retiradaLinea,
  salidaImportada,
  siwebMovimiento,
  sustitucion,
  sustitucionExclusion,
  usuario,
  verifyAuditChain,
} from '@mmx/db';
import { RegistrosService, generarReporteSemanal } from '@mmx/reports';
import { listarMovimientos } from '@mmx/siweb';
import { buildApp } from '../src/app';
import { usuarioDesdeClaims } from '../src/plugins/auth';
import { ConsultaDniService } from '../src/servicios/consulta-dni';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';

/** Consulta justificada del DNI completo (specs/023). DNI sintéticos. */
const TITULAR = '12345678Z';
const RETIRA = 'X1234567L';
const IMPORTADO = '87654321X';
const JUSTIFICACION = {
  motivo: 'INSPECCION_SANITARIA',
  referencia: 'Oficio 12345678/2026',
  destinatario: 'Inspección de Farmacia',
};
const PERIODO = { desde: '2026-10-14', hasta: '2026-10-14' };

let E: Entorno;
let psico: string;
let sinDni: string;
let importada: string;

const admin = (url: string, body: object) => api(E.app, 'dev-admin', 'POST', url, body, { mfa: true });
const consulta = (salidaId: string, o: object = {}) =>
  admin('/api/registros/dni/consulta', { salidaId, ...JUSTIFICACION, ...o });
const exportar = (o: object = {}) =>
  admin('/api/registros/dni/exportacion', { ...PERIODO, ...JUSTIFICACION, formato: 'csv', ...o });
const previa = (o: object = {}) => admin('/api/registros/dni/exportacion/vista-previa', { ...PERIODO, ...o });
const apuntes = () => E.h.db.select().from(auditEvent).orderBy(desc(auditEvent.seq));
const listar = (u: Parameters<typeof api>[1] = 'dev-admin', q = 'desde=2026-10-14&hasta=2026-10-14') =>
  api(E.app, u, 'GET', `/api/registros/dni/consultas?${q}`);

/** Ejecuta `f` con la auditoría rota: toda inserción en `audit_event` falla. */
async function sinAuditoria<T>(f: () => Promise<T>): Promise<T> {
  await E.h.db.execute(
    sql`create or replace function falla_audit() returns trigger as $$ begin raise exception 'sin auditoría'; end $$ language plpgsql`,
  );
  await E.h.db.execute(
    sql`create trigger falla_audit before insert on audit_event for each row execute function falla_audit()`,
  );
  try {
    return await f();
  } finally {
    await E.h.db.execute(sql`drop trigger falla_audit on audit_event`);
  }
}

beforeAll(async () => {
  E = await entorno();
  E.stock.datos['570681'] = [{ lote: 'DOL-2704', caducidad: '2027-04-30', disponible: 2 }];
  const id = await crearReceta(E.app);
  await confirmar(E.app, id, (r) => {
    const b = recetaCorrecta('R-PSICO')(r);
    return {
      ...b,
      indicacion: 'Eutanasia',
      titular: { ...b.titular, nombre: 'Titular de prueba', dni: TITULAR },
      lineas: b.lineas.map((l) => ({ ...l, cn: '570681', nregistro: '737 ESP', cantidadEnvases: 1 })),
    };
  });
  await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
  const r = await api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
    conReceta: true,
    recetaId: id,
    lineaOrden: 1,
    cn: '570681',
    envases: [
      {
        lote: 'DOL-2704',
        caducidad: '2027-04-30',
        unidades: 1,
        metodoCaptura: 'camara',
        cnEscaneado: '570681',
      },
    ],
    dniRetira: RETIRA,
  });
  expect(r.status).toBe(201);
  psico = r.json.dispensaciones[0];

  const [d] = await E.h.db
    .insert(dispensacion)
    .values({
      canal: 'presencial',
      conReceta: false,
      cn: '570025',
      nombreFarmaco: 'SIN DNI',
      lote: 'L1',
      unidades: 1,
      metodoCaptura: 'manual',
      empleado: 'dev-empleado',
      fechaVenta: new Date('2026-10-14T08:00:00Z'),
    })
    .returning();
  sinDni = d!.id;

  const [imp] = await E.h.db
    .insert(importacion)
    .values({ tipo: 'salidas', fichero: 'x.xlsx', sha256: 'dni', filas: 1, creadaPor: 'dev-empleado' })
    .returning();
  const [s] = await E.h.db
    .insert(salidaImportada)
    .values({
      importacionId: imp!.id,
      fila: 1,
      fecha: '2026-10-14',
      plantilla: 'C',
      nombreFarmaco: 'IMPORTADO',
      cn: '570016',
      lote: 'imp-1',
      unidades: 1,
      propietarioDniEnc: E.deps.cipher.encrypt(IMPORTADO),
    })
    .returning();
  importada = s!.id;
}, 180_000);
afterAll(async () => {
  await E.app.close();
});

describe('ver el DNI completo de una salida', () => {
  it('distingue titular y quien retira, sin caché y con apunte sin DNI', async () => {
    const r = await consulta(psico);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ propietario: TITULAR, retira: RETIRA });
    expect(r.res.headers['cache-control']).toBe('no-store');
    const [a] = await apuntes();
    expect(a).toMatchObject({
      actor: 'dev-admin',
      accion: 'dni_consulta',
      entidad: 'salida',
      entidadId: psico,
      despues: { ...JUSTIFICACION, explicacion: null, numDni: 2 },
    });
    expect((a!.despues as { motivoVersion: string }).motivoVersion).toMatch(/^motivos-dni\.v1@[0-9a-f]{8}$/);
  });

  it('verlo o exportarlo queda también en el rastro de acceso; el recuento y los rechazos, no (specs/028)', async () => {
    const operaciones = async () =>
      (await E.h.db.select().from(accesoApi).orderBy(accesoApi.id)).map((a) => a.operacion);
    const antes = (await operaciones()).length;
    await consulta(psico);
    await previa();
    await exportar();
    await consulta(psico, { motivo: 'NO_EXISTE' });
    expect((await operaciones()).slice(antes)).toEqual([
      'postRegistrosDniConsulta',
      'postRegistrosDniExportacion',
    ]);
  });

  it('salida importada', async () => {
    expect((await consulta(importada)).json).toEqual({ propietario: IMPORTADO, retira: null });
  });

  it.each([
    ['dev-empleado', true, 'rol'],
    ['dev-veterinaria', true, 'rol'],
    ['dev-admin', false, 'mfa'],
  ] as const)('%s (MFA %s) → 403 y apunte con causa %s', async (u, mfa, causa) => {
    const r = await api(
      E.app,
      u,
      'POST',
      '/api/registros/dni/consulta',
      { salidaId: psico, ...JUSTIFICACION },
      { mfa },
    );
    expect(r.status).toBe(403);
    expect(r.json.error.code).toBe('PROHIBIDO');
    const [a] = await apuntes();
    expect(a).toMatchObject({ actor: u, accion: 'dni_denegado', entidadId: psico, despues: { causa } });
  });

  it('sin permiso y con el formulario mal → 403 y apunte, sin guardar un id que no lo es', async () => {
    const r = await api(E.app, 'dev-empleado', 'POST', '/api/registros/dni/consulta', { salidaId: TITULAR });
    expect(r.status).toBe(403);
    expect((await apuntes())[0]).toMatchObject({ accion: 'dni_denegado', entidadId: null });
  });

  it.each([
    ['sin motivo', { motivo: undefined }],
    ['motivo desconocido', { motivo: 'CURIOSIDAD' }],
    ['sin referencia', { referencia: '  ' }],
    ['sin destinatario', { destinatario: undefined }],
    ['explicación obligatoria que falta', { motivo: 'OTRA_OBLIGACION' }],
    ['DNI pegado a una palabra', { referencia: `Oficio DNI${TITULAR}` }],
    ['DNI en la referencia', { referencia: `Oficio sobre ${TITULAR}` }],
    ['DNI en el destinatario', { destinatario: `Titular ${TITULAR}` }],
    ['NIE en la explicación', { explicacion: `Lo pide ${RETIRA}` }],
  ])('%s → 400 sin repetir lo escrito ni apuntar', async (_n, o) => {
    const antes = (await apuntes()).length;
    const r = await consulta(psico, o);
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('VALIDACION');
    expect(r.res.body).not.toContain('12345678');
    expect(r.res.body).not.toContain(RETIRA);
    expect(await apuntes()).toHaveLength(antes);
  });

  it('salida inexistente → 404; sin DNI → DNI_NO_CONSTA; cifrado dañado → DNI_ILEGIBLE', async () => {
    const antes = (await apuntes()).length;
    const falta = await consulta('00000000-0000-4000-8000-000000000000');
    expect(falta.status).toBe(404);
    expect(falta.json.error.mensaje).toContain('ya no se conservan');
    const no = await consulta(sinDni);
    expect([no.status, no.json.error.code]).toEqual([422, 'DNI_NO_CONSTA']);
    const [bien] = await E.h.db.select().from(salidaImportada).where(eq(salidaImportada.id, importada));
    const { id: _id, ...resto } = bien!;
    const [danada] = await E.h.db
      .insert(salidaImportada)
      .values({
        ...resto,
        fecha: '2026-01-01',
        propietarioDniEnc: `v1:${Buffer.alloc(40).toString('base64')}`,
      })
      .returning();
    const mal = await consulta(danada!.id);
    expect([mal.status, mal.json.error.code]).toEqual([422, 'DNI_ILEGIBLE']);
    expect(await apuntes()).toHaveLength(antes);
  });

  it('si el apunte no se puede guardar, no se entrega nada; una denegación sigue siendo 403', async () => {
    const [c, e, no] = await sinAuditoria(async () => [
      await consulta(psico),
      await exportar(),
      await api(E.app, 'dev-empleado', 'POST', '/api/registros/dni/consulta', {
        salidaId: psico,
        ...JUSTIFICACION,
      }),
    ]);
    for (const r of [c!, e!]) {
      expect(r.status).toBe(500);
      expect(r.res.body).not.toContain(TITULAR);
      expect(r.res.body).not.toContain(RETIRA);
    }
    expect(no!.status).toBe(403);
  });
});

it('las filas con DNI solo se señalan a administración', async () => {
  for (const ruta of ['todas-salidas', 'salidas']) {
    const url = `/api/registros/${ruta}?desde=${PERIODO.desde}&hasta=${PERIODO.hasta}&plantilla=A`;
    const [t] = (await api(E.app, 'dev-admin', 'GET', url)).json.tablas;
    const i = t.salidasConDni.indexOf(psico);
    expect(t.filas[i][t.columnas.indexOf('CÓDIGO NACIONAL')]).toBe('570681');
    expect(t.salidasConDni).not.toContain(sinDni);
    for (const u of ['dev-empleado', 'dev-veterinaria'] as const)
      expect((await api(E.app, u, 'GET', url)).json.tablas[0]).not.toHaveProperty('salidasConDni');
  }
});

it('el registro sabe qué salidas tienen DNI sin pedir los datos del propietario', async () => {
  const salidas = await new RegistrosService({ ...E.deps, rules: E.deps.rules.bundle }).salidas(
    PERIODO.desde,
    PERIODO.hasta,
    {
      incluirPropietario: false,
      dniCompleto: false,
    },
  );
  const de = (id: string) => salidas.find((s) => s.id === id);
  expect(de(psico)).toMatchObject({ tieneDni: true, dniRetira: null, propietario: null });
  expect(de(importada)).toMatchObject({ tieneDni: true, propietario: null });
  expect(de(sinDni)).toMatchObject({ tieneDni: false });
});

describe('exportar los DNI de un requerimiento', () => {
  it('el recuento previo no lleva datos ni apunte; una salida con dos DNI cuenta dos', async () => {
    const antes = (await apuntes()).length;
    expect((await previa()).json).toEqual({ salidas: 3, dnis: 3 });
    expect((await previa({ cn: '570681' })).json).toEqual({ salidas: 1, dnis: 2 });
    // El mismo medicamento puede constar con 6 o con 7 cifras.
    expect((await previa({ cn: '5706819' })).json).toEqual({ salidas: 1, dnis: 2 });
    expect((await previa({ lote: ' IMP-1 ' })).json).toEqual({ salidas: 1, dnis: 1 });
    expect(await apuntes()).toHaveLength(antes);
  });

  it('CSV acotado por código nacional, con quien retira al final y apunte con el alcance', async () => {
    const r = await exportar({ cn: '570681' });
    expect(r.status).toBe(200);
    expect(r.res.headers['cache-control']).toBe('no-store');
    expect(r.res.body).toContain('DNI DE QUIEN RETIRA');
    expect(r.res.body).toContain(TITULAR);
    expect(r.res.body).toContain(RETIRA);
    expect(r.res.body).not.toContain(IMPORTADO);
    const [a] = await apuntes();
    expect(a).toMatchObject({
      accion: 'dni_exportacion',
      entidad: 'registro_salidas',
      entidadId: null,
      despues: {
        ...JUSTIFICACION,
        ...PERIODO,
        cn: '570681',
        lote: null,
        formato: 'csv',
        numSalidas: 1,
        numDni: 2,
      },
    });
  });

  it('XLSX de todo el periodo: la salida sin DNI lleva las celdas vacías', async () => {
    const r = await exportar({ formato: 'xlsx' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(r.res.rawPayload as never);
    const h = wb.worksheets[0]!;
    const filas: string[][] = [];
    h.eachRow((f) => filas.push((f.values as unknown[]).slice(1).map((v) => String(v ?? ''))));
    const cab = filas.findIndex((f) => f.includes('DNI DE QUIEN RETIRA'));
    const [dni, retira] = ['DNI', 'DNI DE QUIEN RETIRA'].map((c) => filas[cab]!.indexOf(c));
    const de = (nombre: string) => filas.find((f) => f.includes(nombre))!;
    expect(de('IMPORTADO')[dni!]).toBe(IMPORTADO);
    expect([de('SIN DNI')[dni!] ?? '', de('SIN DNI')[retira!] ?? '']).toEqual(['', '']);
  });

  it('sin DNI que exportar → DNI_NO_CONSTA; sin motivo o periodo al revés → 400; nada queda apuntado', async () => {
    const antes = (await apuntes()).length;
    const no = await exportar({ cn: '570025' });
    expect([no.status, no.json.error.code]).toEqual([422, 'DNI_NO_CONSTA']);
    expect((await exportar({ motivo: undefined })).status).toBe(400);
    expect((await exportar({ referencia: '' })).status).toBe(400);
    expect((await exportar({ desde: '2026-10-15' })).status).toBe(400);
    expect(await apuntes()).toHaveLength(antes);
  });

  it('sin permiso, ni recuento ni fichero, y queda apuntado', async () => {
    for (const ruta of ['exportacion', 'exportacion/vista-previa']) {
      const r = await api(E.app, 'dev-empleado', 'POST', `/api/registros/dni/${ruta}`, {
        ...PERIODO,
        ...JUSTIFICACION,
        formato: 'csv',
      });
      expect(r.status).toBe(403);
      const [a] = await apuntes();
      expect(a).toMatchObject({
        accion: 'dni_denegado',
        entidad: 'registro_salidas',
        despues: { causa: 'rol' },
      });
    }
  });
});

describe('un DNI guardado que no se puede leer', () => {
  const DANADO = `v1:${Buffer.alloc(40).toString('base64')}`;
  const DIA = 'desde=2026-02-02&hasta=2026-02-02';
  const dia = { desde: '2026-02-02', hasta: '2026-02-02' };
  let danada: string;
  beforeAll(async () => {
    const [bien] = await E.h.db.select().from(salidaImportada).where(eq(salidaImportada.id, importada));
    const { id: _id, ...resto } = bien!;
    const filas = await E.h.db
      .insert(salidaImportada)
      .values([
        { ...resto, fila: 21, fecha: dia.desde },
        { ...resto, fila: 22, fecha: dia.desde, cn: '570681', propietarioDniEnc: DANADO },
      ])
      .returning();
    danada = filas[1]!.id;
  });

  it.each([
    [`/api/registros/todas-salidas?${DIA}`, false],
    [`/api/registros/todas-salidas?${DIA}&incluirPropietario=1`, true],
    [`/api/registros/salidas?${DIA}&plantilla=C`, false],
    [`/api/registros/salidas?${DIA}&plantilla=C&incluirPropietario=1`, true],
  ])('el registro carga entero y deja pedir la consulta: %s', async (url, conPropietario) => {
    const r = await api(E.app, 'dev-admin', 'GET', url);
    expect(r.status).toBe(200);
    expect(r.json.tablas[0].filas).toHaveLength(2);
    expect(r.json.tablas[0].salidasConDni).toContain(danada);
    expect(r.res.body.includes('no se puede leer')).toBe(conPropietario);
    expect(r.res.body).not.toContain(IMPORTADO);
    expect((await consulta(danada)).json.error.code).toBe('DNI_ILEGIBLE');
  });

  it('el recuento y la exportación avisan solo si la salida dañada cumple los filtros', async () => {
    const antes = (await apuntes()).length;
    for (const r of [await previa(dia), await exportar(dia), await exportar({ ...dia, cn: '570681' })])
      expect([r.status, r.json.error.code]).toEqual([422, 'DNI_ILEGIBLE']);
    expect(await apuntes()).toHaveLength(antes);
    expect((await previa({ ...dia, cn: '570016' })).json).toEqual({ salidas: 1, dnis: 1 });
    const bien = await exportar({ ...dia, cn: '570016' });
    expect(bien.status).toBe(200);
    expect(bien.res.body).toContain(IMPORTADO);
  });
});

describe('un DNI escrito en otro dato del propietario', () => {
  const dia = { desde: '2026-02-03', hasta: '2026-02-03' };
  const DIA = 'desde=2026-02-03&hasta=2026-02-03';
  const DNIS = [IMPORTADO, TITULAR, RETIRA];
  beforeAll(async () => {
    const enc = (t: string) => E.deps.cipher.encrypt(t);
    const [bien] = await E.h.db.select().from(salidaImportada).where(eq(salidaImportada.id, importada));
    const { id: _id, ...resto } = bien!;
    await E.h.db.insert(salidaImportada).values({
      ...resto,
      fila: 31,
      fecha: dia.desde,
      propietarioNombreEnc: enc(`Ana DNI ${IMPORTADO}`),
      propietarioMovilEnc: enc('+34 699 111 222'),
      propietarioDireccionEnc: enc('Calle Mayor 5, 28013 Madrid'),
    });
    const venta = {
      canal: 'presencial',
      cn: '570025',
      nombreFarmaco: 'CON DNI EN OTRO DATO',
      lote: 'L1',
      unidades: 1,
      metodoCaptura: 'manual',
      empleado: 'dev-empleado',
      fechaVenta: new Date('2026-02-03T08:00:00Z'),
    };
    const [r] = await E.h.db
      .insert(receta)
      .values({
        tipo: 'papel',
        estado: 'DISPENSADA',
        creadaPor: 'dev-empleado',
        confirmacion: {
          _cifrado: true,
          titular: { nombre: enc(`Luis ${TITULAR}`), dni: enc(TITULAR) },
        } as never,
      })
      .returning();
    const [p] = await E.h.db
      .insert(propietario)
      .values({ nombreEnc: enc('Eva'), direccionEnc: enc(`Recoge ${RETIRA}`), createdBy: 'dev-empleado' })
      .returning();
    await E.h.db.insert(dispensacion).values([
      { ...venta, conReceta: true, recetaId: r!.id },
      { ...venta, conReceta: false, propietarioId: p!.id, dniRetiraEnc: enc(RETIRA) },
    ]);
  });

  it.each([
    [`/api/registros/todas-salidas?${DIA}`, ['Ana DNI ****', 'Luis ****', 'Recoge ****']],
    [`/api/registros/todas-salidas?${DIA}&formato=csv`, ['Ana DNI ****', 'Luis ****', 'Recoge ****']],
    [`/api/registros/salidas?${DIA}&plantilla=A`, ['Luis ****']],
    [`/api/registros/salidas?${DIA}&plantilla=B`, ['CON DNI EN OTRO DATO']], // sin columnas del propietario
    [
      `/api/registros/salidas?${DIA}&plantilla=C`,
      ['Ana DNI ****', '+34 699 111 222', 'Calle Mayor 5, 28013 Madrid'],
    ],
  ])('los registros normales lo ocultan y respetan lo demás: %s', async (url, esperados) => {
    const r = await api(E.app, 'dev-empleado', 'GET', `${url}&incluirPropietario=1`);
    expect(r.status).toBe(200);
    for (const d of DNIS) expect(r.res.body).not.toContain(d);
    for (const t of esperados) expect(r.res.body).toContain(t);
  });

  it('la exportación controlada no cambia', async () => {
    const r = await exportar(dia);
    expect(r.status).toBe(200);
    for (const t of [`Ana DNI ${IMPORTADO}`, `Luis ${TITULAR}`, `Recoge ${RETIRA}`])
      expect(r.res.body).toContain(t);
  });
});

describe('un DNI escrito en un texto del personal', () => {
  const DIA = '2026-03-10';
  let sustitucionId: string;
  beforeAll(async () => {
    const at = new Date(`${DIA}T08:00:00Z`);
    const [r] = await E.h.db
      .insert(receta)
      .values({
        tipo: 'papel',
        origen: 'manual',
        estado: 'DISPENSADA',
        creadaPor: 'dev-veterinaria',
        createdAt: at,
        motivoAlta: `Alta de ${TITULAR}`,
        custodiaPapel: `Carpeta de ${TITULAR}`,
      })
      .returning();
    await E.h.db.insert(dispensacion).values({
      canal: 'presencial',
      conReceta: true,
      recetaId: r!.id,
      cn: '570016',
      nombreFarmaco: 'FORZADO',
      lote: '12345678A',
      unidades: 1,
      metodoCaptura: 'manual',
      empleado: 'dev-empleado',
      fechaVenta: at,
      forzado: true,
      defectosForzados: ['X'],
      motivoForzado: `Forzado por ${TITULAR}`,
    });
    const [ret] = await E.h.db
      .insert(retirada)
      .values({
        anio: 2026,
        secuencia: 9001,
        numero: 'RET-2026-9001',
        fecha: DIA,
        creadaPor: 'dev-empleado',
        confirmadaAt: at,
      })
      .returning();
    await E.h.db.insert(retiradaLinea).values({
      retiradaId: ret!.id,
      numero: 1,
      cn: '570016',
      nombre: 'RETIRADO',
      lote: 'L1',
      caducidad: '2026-11-30',
      unidades: 1,
      motivo: 'OTRO',
      nota: `Devuelto por ${TITULAR}`,
      origenDatos: 'manual',
      actualizarStock: false,
    });
    await E.h.db.insert(siwebMovimiento).values({
      id: 99001,
      variantId: 1,
      cn: '570016',
      warehouseId: 1,
      quantity: -1,
      reason: 'manual',
      createdAtSiweb: at,
      leidoAt: at,
    });
    await E.h.db.insert(movimientoJustificacion).values({
      movimientoId: 99001,
      tipo: 'MOTIVO',
      motivo: 'ROTURA',
      nota: `Roto por ${TITULAR}`,
      actor: 'dev-empleado',
      at,
    });
    const [linea] = await E.h.db.select().from(recetaLinea).limit(1);
    const quien = { fechaHora: at.toISOString(), empleado: 'dev-empleado' };
    const [s] = await E.h.db
      .insert(sustitucion)
      .values({
        recetaLineaId: linea!.id,
        cnPropuesto: '570016',
        equivalencia: {
          cn: '570016',
          nregistro: '1 ESP',
          nombre: 'X',
          labtitular: 'Y',
          modo: 'PRE',
          motivo: `Manual ${TITULAR}`,
        },
        consentimientoTutor: { consiente: true, medio: `Tutor ${TITULAR}`, ...quien },
        avisoVeterinario: { medio: 'teléfono', resultado: `Aviso ${TITULAR}`, ...quien },
        urgencia: { justificacion: `Urgente ${TITULAR}`, ...quien },
        autorizacion: {
          previa: {
            garante: 'Garante',
            medio: `Medio ${TITULAR}`,
            confirmaIndicacionProbable: false,
            ...quien,
          },
          firma: { garante: `Firma ${TITULAR}`, ...quien },
        },
        rechazo: { actor: 'dev-empleado', motivo: `Rechazo ${TITULAR}`, fechaHora: at.toISOString() },
        estado: 'RECHAZADA',
        modo: 'PRE',
        createdAt: at,
      })
      .returning();
    sustitucionId = s!.id;
  });

  it.each([
    ['salidas?plantilla=A&', ['Alta de ****', 'Carpeta de ****', '12345678A']],
    ['bajas?', ['Devuelto por ****', 'Roto por ****']],
  ])('el registro de %s lo tapa y respeta lo demás', async (ruta, esperados) => {
    for (const formato of ['json', 'csv']) {
      const url = `/api/registros/${ruta}desde=${DIA}&hasta=${DIA}&formato=${formato}`;
      const r = await api(E.app, 'dev-empleado', 'GET', url);
      expect(r.status, url).toBe(200);
      expect(r.res.body).not.toContain(TITULAR);
      for (const t of esperados) expect(r.res.body).toContain(t);
    }
  });

  it('el albarán de retirada y la lista de importaciones también', async () => {
    const nota = `Nota de ${TITULAR}`;
    const motivo = `Anulada por ${TITULAR}`;
    const linea = {
      cn: '570016',
      lote: '12345678A',
      caducidad: '2026-11-30',
      unidades: 1,
      motivo: 'OTRO',
      nota,
      actualizarStock: false,
      proveedor: null,
    };
    const { json } = await api(E.app, 'dev-empleado', 'POST', '/api/retiradas', { nota, lineas: [linea] });
    await api(E.app, 'dev-empleado', 'POST', `/api/retiradas/${json.id}/anular`, { motivo });
    const r = await api(E.app, 'dev-empleado', 'GET', `/api/retiradas/${json.id}`);
    expect(r.json).toMatchObject({
      nota: 'Nota de ****',
      anulacion: { motivo: 'Anulada por ****' },
      lineas: [{ lote: '12345678A', nota: 'Nota de ****' }],
    });

    await E.h.db.insert(importacion).values({
      tipo: 'salidas',
      fichero: 'anulada.xlsx',
      sha256: 'anulada',
      filas: 1,
      creadaPor: 'dev-admin',
      anuladaAt: new Date(`${DIA}T08:00:00Z`),
      anuladaPor: 'dev-admin',
      motivoAnulacion: motivo,
    });
    const i = await api(E.app, 'dev-admin', 'GET', '/api/importaciones', undefined, { mfa: true });
    expect(i.status).toBe(200);
    expect(i.res.body).toContain('Anulada por ****');
    expect(i.res.body).not.toContain(TITULAR);
  });

  it('exclusiones, pedidos, recepciones descartadas y sustituciones también', async () => {
    await E.h.db
      .insert(sustitucionExclusion)
      .values({ nregistro: '1 ESP', motivo: `Motivo ${TITULAR}`, fuente: `Fuente ${TITULAR}`, altaPor: 'x' });
    await E.h.db
      .insert(pedidoPendiente)
      .values({ cn: '570016', unidades: 1, motivo: `Pide ${TITULAR}`, creadoPor: 'x' });
    const [dist] = await E.h.db.insert(distribuidor).values({ nombre: 'Distribuidor DNI' }).returning();
    const [rec] = await E.h.db
      .insert(recepcion)
      .values({
        distribuidorId: dist!.id,
        fechaCompra: DIA,
        estado: 'DESCARTADA',
        motivoDescarte: `Descarte ${TITULAR}`,
        empleado: 'x',
      })
      .returning();
    for (const [u, ruta, textos] of [
      ['dev-admin', 'admin/exclusiones', ['Motivo ****', 'Fuente ****']],
      ['dev-empleado', 'pedidos', ['Pide ****']],
      ['dev-empleado', `recepciones/${rec!.id}`, ['Descarte ****']],
      [
        'dev-empleado',
        `sustituciones/${sustitucionId}`,
        [
          'Manual ****',
          'Tutor ****',
          'Aviso ****',
          'Urgente ****',
          'Medio ****',
          'Firma ****',
          'Rechazo ****',
        ],
      ],
    ] as const) {
      const r = await api(E.app, u, 'GET', `/api/${ruta}`, undefined, { mfa: true });
      expect(r.status, ruta).toBe(200);
      expect(r.res.body, ruta).not.toContain(TITULAR);
      for (const t of textos) expect(r.res.body).toContain(t);
    }
  });

  it('los movimientos justificados y los envíos cerrados a mano también', async () => {
    const movs = await listarMovimientos(E.h.db, { corte: DIA, hasta: DIA, estado: 'justificados' });
    expect(movs.find((m) => m.id === 99001)?.justificacion?.nota).toBe('Roto por ****');

    const envio = { id: 'x', payload: {}, status: 'failed', resolution: `descartar: ${TITULAR}` };
    E.deps.siweb = { outbox: { listar: async () => [envio] } } as never;
    try {
      const r = await api(E.app, 'dev-admin', 'GET', '/api/admin/outbox', undefined, { mfa: true });
      expect(r.json).toMatchObject([{ id: 'x', resolution: 'descartar: ****' }]);
    } finally {
      E.deps.siweb = null;
    }
  });

  it('el reporte semanal también', async () => {
    const hojas = await generarReporteSemanal(
      {
        db: E.h.db,
        cipher: E.deps.cipher,
        rules: E.deps.rules.bundle,
        lotesProximos: null,
        producto_no_valido: [],
      },
      { desde: '2026-03-09', hasta: '2026-03-15' },
      '2026-03-16',
    );
    expect(JSON.stringify(hojas)).not.toContain(TITULAR);
    const hoja = (n: string) => JSON.stringify(hojas.find((h) => h.nombre.startsWith(n))!.filas);
    for (const [n, t] of [
      ['2A', 'Alta de ****'],
      ['3', 'Medio ****'],
      ['3', 'Firma ****'],
      ['4b', 'Forzado por ****'],
      ['5c', 'Devuelto por ****'],
      ['8', 'Carpeta de ****'],
    ] as const)
      expect(hoja(n)).toContain(t);
  });
});

describe('rastro de consultas', () => {
  it('motivos: solo administración', async () => {
    const r = await api(E.app, 'dev-admin', 'GET', '/api/registros/dni/motivos');
    expect(r.json.motivos).toHaveLength(5);
    expect(r.json.motivos.at(-1)).toMatchObject({ codigo: 'OTRA_OBLIGACION', exigeExplicacion: true });
    expect((await api(E.app, 'dev-veterinaria', 'GET', '/api/registros/dni/motivos')).status).toBe(403);
  });

  it('lo ven administración y la veterinaria responsable, de lo más reciente a lo más antiguo', async () => {
    const apunte = (accion: string, at: string, despues: unknown = {}) =>
      E.h.db.transaction((tx) =>
        appendAudit(tx, { actor: 'x', accion, entidad: 'registro_salidas', despues, at: new Date(at) }),
      );
    // Bordes del día en Madrid (CEST, UTC+2).
    await apunte('exportar_dni_completo', '2026-09-30T22:30:00Z', {
      desde: '2026-09-01',
      hasta: '2026-09-30',
    });
    await apunte('dni_denegado', '2026-10-01T21:59:00Z', { causa: 'rol' });
    await apunte('dni_denegado', '2026-10-01T22:00:00Z', { causa: 'rol' });
    const dia = (await listar('dev-veterinaria', 'desde=2026-10-01&hasta=2026-10-01')).json.consultas;
    expect(dia).toHaveLength(2);
    expect(dia[0]).toMatchObject({ resultado: 'denegada', tipo: 'exportacion', motivo: null });
    expect(dia[1]).toMatchObject({
      resultado: 'concedida',
      tipo: 'exportacion',
      motivo: null,
      referencia: null,
      alcance: { desde: '2026-09-01', hasta: '2026-09-30' },
    });

    const r = await listar();
    expect(r.status).toBe(200);
    const concedida = r.json.consultas.find(
      (x: { tipo: string; resultado: string; alcance: { salidaId: string } }) =>
        x.tipo === 'consulta' && x.resultado === 'concedida' && x.alcance.salidaId === psico,
    );
    expect(concedida).toMatchObject({
      actor: 'dev-admin',
      motivoTexto: 'Requerimiento de la inspección o autoridad sanitaria',
      referencia: JUSTIFICACION.referencia,
      numDni: 2,
    });
    expect((await listar('dev-empleado')).status).toBe(403);
  });

  it('el nombre va en la tabla de usuarios, no en el apunte, y se actualiza en cada intento', async () => {
    const de = eq(usuario.entraOid, 'dev-empleado');
    const url = '/api/registros/dni/consulta';
    const suyos = async () =>
      (await listar()).json.consultas
        .filter((x: { actor: string }) => x.actor === 'dev-empleado')
        .map((x: { nombre: string }) => x.nombre);

    await E.h.db.delete(usuario).where(de);
    const sinNombre = await suyos();
    expect(sinNombre.length).toBeGreaterThan(0);
    expect(new Set(sinNombre)).toEqual(new Set(['dev-empleado']));

    expect((await api(E.app, 'dev-empleado', 'POST', url, {})).status).toBe(403);
    expect(new Set(await suyos())).toEqual(new Set(['Empleada de prueba']));
    await E.h.db
      .update(usuario)
      .set({ nombre: 'Nombre antiguo', updatedAt: new Date('2020-01-01') })
      .where(de);
    expect((await api(E.app, 'dev-empleado', 'POST', url, {})).status).toBe(403);
    expect(new Set(await suyos())).toEqual(new Set(['Empleada de prueba']));

    // De esta fecha depende que `retention-sweep` no borre el nombre de quien sigue activo.
    const [u] = await E.h.db.select().from(usuario).where(de);
    expect(u!.updatedAt.getFullYear()).toBeGreaterThan(2020);

    expect(JSON.stringify(await apuntes())).not.toContain('Empleada de prueba');
    expect((await verifyAuditChain(E.h.db)).ok).toBe(true);
  });

  it('sin nombre en la sesión no se guarda un nombre inventado', async () => {
    const svc = new ConsultaDniService(E.deps);
    const c = { usuario: { ...usuarioDesdeClaims({ oid: 'oid-sin-nombre' }) }, ip: null, userAgent: null };
    await expect(svc.exigirPermiso(c, 'salida', null, E.app.log)).rejects.toThrow();
    expect(await E.h.db.select().from(usuario).where(eq(usuario.entraOid, 'oid-sin-nombre'))).toEqual([]);
    const fila = (await listar()).json.consultas.find((x: { actor: string }) => x.actor === 'oid-sin-nombre');
    expect(fila.nombre).toBe('oid-sin-nombre');
  });

  it('ningún apunte contiene un DNI, ni enmascarado', async () => {
    const todo = JSON.stringify(await apuntes()) + (await listar()).res.body;
    for (const dni of [TITULAR, RETIRA, IMPORTADO, '5678Z', '4567L', '4321X'])
      expect(todo).not.toContain(dni);
  });
});

describe('otro documento, auditoría y registros técnicos', () => {
  const PASAPORTE = 'AB123456';
  const venta = (dni: string, tipoDocumento: string | null) =>
    api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: false,
      canal: 'online',
      cn: '570025',
      envases: [
        {
          lote: 'ONL-1',
          caducidad: '2027-04-30',
          unidades: 1,
          metodoCaptura: 'manual',
          cnEscaneado: '570025',
        },
      ],
      propietario: { nombre: 'Cliente', movil: '600111222', direccion: 'Calle 1', dni, tipoDocumento },
    });

  it('venta online con pasaporte: se guarda, sale enmascarado y se ve por la vía controlada', async () => {
    E.stock.datos['570025'] = [{ lote: 'ONL-1', caducidad: '2027-04-30', disponible: 5 }];
    expect((await venta(PASAPORTE, null)).json.error.code).toBe('DNI_INVALIDO');
    expect((await venta('12345678A', 'OTRO')).json.error.code).toBe('DNI_INVALIDO');
    const r = await venta(PASAPORTE, 'OTRO');
    expect(r.status, r.res.body).toBe(201);
    const id = r.json.dispensaciones[0] as string;
    const reg = new RegistrosService({ ...E.deps, rules: E.deps.rules.bundle });
    const de = async (dniCompleto: boolean) =>
      (await reg.salidas(PERIODO.desde, PERIODO.hasta, { incluirPropietario: true, dniCompleto })).find(
        (s) => s.id === id,
      );
    expect(await de(false)).toMatchObject({
      tieneDni: true,
      dniRetira: null,
      propietario: { dni: '****3456' },
    });
    expect(await de(true)).toMatchObject({ tieneDni: true, propietario: { dni: PASAPORTE } });
    expect((await consulta(id)).json).toEqual({ propietario: PASAPORTE, retira: null });
  });

  it('la auditoría tapa los DNI de los textos libres, respeta los lotes y no se puede cambiar ni borrar', async () => {
    await E.h.db.transaction((tx) =>
      appendAudit(tx, {
        actor: 'x',
        accion: 'prueba',
        entidad: 'prueba',
        despues: {
          motivo: `Lo pidió DNI${TITULAR}`,
          motivoAlta: `Sin conexión, DNI ${TITULAR}`,
          custodiaPapel: `Carpeta de ${TITULAR}`,
          fuente: `Correo de ${TITULAR}`,
          idPlataforma: '12345678A',
          lineas: [{ lote: '12345678A', nota: RETIRA }],
        },
      }),
    );
    const [a] = await apuntes();
    expect(a!.despues).toEqual({
      motivo: 'Lo pidió DNI****',
      motivoAlta: 'Sin conexión, DNI ****',
      custodiaPapel: 'Carpeta de ****',
      fuente: 'Correo de ****',
      idPlataforma: '12345678A',
      lineas: [{ lote: '12345678A', nota: '****' }],
    });
    expect((await verifyAuditChain(E.h.db)).ok).toBe(true);
    await expect(
      E.h.db.update(auditEvent).set({ actor: 'y' }).where(eq(auditEvent.id, a!.id)),
    ).rejects.toThrow();
    await expect(E.h.db.delete(auditEvent).where(eq(auditEvent.id, a!.id))).rejects.toThrow();
  });

  it('los registros técnicos nunca llevan un DNI: dirección, consulta, rechazo y error interno', async () => {
    const lineas: string[] = [];
    const app = await buildApp({ deps: E.deps, logger: { write: (l) => void lineas.push(l) } });
    const pedir = (url: string, body: object) => api(app, 'dev-admin', 'POST', url, body, { mfa: true });
    const ruta = '/api/registros/dni/consulta';
    await api(app, 'dev-admin', 'GET', `/api/registros/dni/consultas?q=DNI${TITULAR}`);
    expect((await pedir(ruta, { salidaId: psico, ...JUSTIFICACION })).json.propietario).toBe(TITULAR);
    await pedir(ruta, { salidaId: psico, ...JUSTIFICACION, referencia: TITULAR });
    await sinAuditoria(() => pedir(ruta, { salidaId: psico, ...JUSTIFICACION }));
    app.log.info({ otro: { dato: RETIRA } }, `aviso con ${TITULAR}`);
    await app.close();
    const todo = lineas.join('');
    expect(todo).toContain('error no controlado');
    expect(todo).toContain('aviso con ****');
    for (const x of ['12345678', '1234567L', '5678Z']) expect(todo).not.toContain(x);
  });
});
