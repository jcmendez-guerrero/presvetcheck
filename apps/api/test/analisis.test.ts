import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { and, desc, eq } from 'drizzle-orm';
import {
  auditEvent,
  dispensacion,
  distribuidor,
  importacion,
  oposicionDato,
  oposicionEstadisticas,
  propietario,
  receta,
  recepcion,
  recepcionLinea,
  salidaImportada,
  veterinario,
} from '@mmx/db';
import {
  Actividad,
  BLOQUES_ANALISIS,
  Localidades,
  MovimientosAnalisis,
  type BloqueAnalisis,
} from '@mmx/shared';
import { claveLocalidad } from '@mmx/reports';
import { api, confirmar, crearReceta, entorno, multipart, recetaCorrecta, type Entorno } from './entorno';

/** Panel de análisis (specs/026). Periodos propios para no mezclarse con la demostración. Todo es inventado. */
const P = 'desde=2025-06-01&hasta=2025-06-30';
/** Cinco clientes, veterinarios y centros distintos. */
const GRANDE = 'desde=2025-03-01&hasta=2025-03-31';
const ROTO = 'desde=2024-03-01&hasta=2024-03-31';
let E: Entorno;

const ver = (ruta: string, q = P, u: Parameters<typeof api>[1] = 'dev-veterinaria') =>
  api(E.app, u, 'GET', `/api/analisis/${ruta}?${q}`);

/** Datos del titular, del animal, de la receta, del veterinario y de su centro: no pueden salir por ningún lado. */
const PRIVADO = {
  nombre: 'ZZTITULAR',
  movil: '699887766',
  dni: '98765432M',
  calle: 'ZZCALLE',
  cp: '28901',
  animal: 'ZZCHIP941',
  rega: 'ZZREGA28',
  numero: 'ZZRECETA77',
  telVet: '911222333',
  emailVet: 'zzvet@example.test',
  dirVet: 'ZZDIRVET',
  nombreVet: 'Vet Inventado',
  colegiado: '28/777',
  centro: 'Clínica Inventada',
};
/** Huellas e identificadores: son aleatorios y pueden contener por azar las cifras del código postal. */
const ALEATORIOS = /\b(?:[0-9a-f]{64}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b/g;
const sinPrivados = (texto: string) => {
  const legible = texto.toLowerCase().replace(ALEATORIOS, '');
  for (const v of Object.values(PRIVADO)) expect(legible).not.toContain(v.toLowerCase());
};

async function hoja(res: { rawPayload: Buffer }): Promise<(string | number)[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(res.rawPayload as unknown as Parameters<typeof wb.xlsx.load>[0]);
  const filas: (string | number)[][] = [];
  wb.worksheets[0]!.eachRow((r) => filas.push((r.values as (string | number)[]).slice(1)));
  return filas;
}

beforeAll(async () => {
  E = await entorno({ config: { ANALYTICS_DASHBOARD: 'enabled' } });
  const { db, cipher: c } = E.deps;
  const [vet] = await db
    .insert(veterinario)
    .values({
      nombre: 'Vet Inventado',
      numColegiado: '28/777',
      colegio: 'Madrid',
      clinica: 'Clínica Inventada',
      telefono: PRIVADO.telVet,
      email: PRIVADO.emailVet,
      direccion: PRIVADO.dirVet,
    })
    .returning();
  const titular = (i: number, localidad = 'Getafe') => ({
    nombreEnc: c.encrypt(`${PRIVADO.nombre} ${i}`),
    movilEnc: c.encrypt(PRIVADO.movil),
    dniEnc: c.encrypt(`${PRIVADO.dni}${i}`),
    direccionEnc: c.encrypt(`${PRIVADO.calle} ${i}, ${PRIVADO.cp} ${localidad}`),
  });
  const salida = {
    canal: 'presencial',
    cn: '570016',
    nombreFarmaco: 'Clavubay de prueba',
    lote: 'AN-1',
    unidades: 2,
    metodoCaptura: 'manual',
    empleado: 'e',
    fechaVenta: new Date('2025-06-10T10:00:00Z'),
  };
  const nuevaReceta = async (extra: object = {}) =>
    (
      await db
        .insert(receta)
        .values({
          tipo: 'papel',
          numero: PRIVADO.numero,
          veterinarioId: vet!.id,
          numColegiado: '28/777',
          animalIdentificacion: PRIVADO.animal,
          rega: PRIVADO.rega,
          creadaPor: 'e',
          ...extra,
        })
        .returning()
    )[0]!.id;

  // Cuatro titulares con ficha y uno solo en la confirmación cifrada de la receta: cinco en Getafe.
  const props = await db
    .insert(propietario)
    .values([1, 2, 3, 4].map((i) => titular(i)))
    .returning();
  for (const p of props)
    await db.insert(dispensacion).values({
      ...salida,
      conReceta: true,
      especieTxt: 'Perro',
      recetaId: await nuevaReceta(),
      propietarioId: p.id,
    });
  await db.insert(dispensacion).values({
    ...salida,
    conReceta: true,
    especieTxt: 'Gato',
    recetaId: await nuevaReceta({
      confirmacion: {
        _cifrado: true,
        titular: {
          nombre: c.encrypt(`${PRIVADO.nombre} 5`),
          telefono: c.encrypt(PRIVADO.movil),
          dni: c.encrypt(`${PRIVADO.dni}5`),
          direccion: c.encrypt(`${PRIVADO.calle}, ${PRIVADO.cp} Getafe`),
        },
      },
    }),
  });
  await db.insert(dispensacion).values({ ...salida, conReceta: false, unidades: 1 });

  const [imp] = await db
    .insert(importacion)
    .values({ tipo: 'salidas', fichero: 'a.csv', sha256: 'analisis-a', filas: 1, creadaPor: 'e' })
    .returning();
  const t = titular(6, 'Leganés');
  await db.insert(salidaImportada).values({
    importacionId: imp!.id,
    fila: 1,
    fecha: '2025-06-20',
    plantilla: 'A',
    nombreFarmaco: 'Importado de prueba',
    unidades: 1,
    unidadesTexto: '1 caja 20 comprimidos',
    numeroReceta: PRIVADO.numero,
    veterinario: 'Vet Inventado',
    numColegiado: '28/777',
    propietarioNombreEnc: t.nombreEnc,
    propietarioMovilEnc: t.movilEnc,
    propietarioDniEnc: t.dniEnc,
    propietarioDireccionEnc: t.direccionEnc,
  });

  const [dist] = await db.insert(distribuidor).values({ nombre: 'Distribuidora Análisis' }).returning();
  const [rec] = await db
    .insert(recepcion)
    .values({
      distribuidorId: dist!.id,
      albaran: 'AN-1',
      fechaCompra: '2025-06-02',
      fechaRecepcion: '2025-06-03',
      empleado: 'e',
    })
    .returning();
  await db.insert(recepcionLinea).values({
    recepcionId: rec!.id,
    numero: 1,
    cn: '570016',
    nombreFarmaco: 'Clavubay de prueba',
    lote: 'AN-1',
    caducidad: '2027-06-30',
    unidades: 30,
    origenDatos: 'manual',
    empleado: 'e',
  } as typeof recepcionLinea.$inferInsert);
  await db.update(recepcion).set({ estado: 'FINALIZADA' }).where(eq(recepcion.id, rec!.id));

  for (const i of [11, 12, 13, 14, 15]) {
    const [v] = await db
      .insert(veterinario)
      .values({
        nombre: `${PRIVADO.nombreVet} ${i}`,
        numColegiado: `28/7770${i}`,
        colegio: 'Madrid',
        clinica: `${PRIVADO.centro} ${i}`,
        direccion: `${PRIVADO.dirVet} ${i}, Alcobendas`,
      })
      .returning();
    const [p] = await db.insert(propietario).values(titular(i)).returning();
    await db.insert(dispensacion).values({
      ...salida,
      conReceta: true,
      especieTxt: 'Perro',
      recetaId: await nuevaReceta({ veterinarioId: v!.id, numColegiado: `28/7770${i}` }),
      propietarioId: p!.id,
      fechaVenta: new Date('2025-03-10T10:00:00Z'),
    });
  }

  // Un titular que no se puede descifrar, en otro periodo.
  const [roto] = await db
    .insert(propietario)
    .values({ nombreEnc: c.encrypt(PRIVADO.nombre), direccionEnc: `v1:${PRIVADO.calle}` })
    .returning();
  await db.insert(dispensacion).values({
    ...salida,
    conReceta: false,
    propietarioId: roto!.id,
    fechaVenta: new Date('2024-03-10T10:00:00Z'),
  });
});
afterEach(() => vi.restoreAllMocks());

describe('acceso y validación', () => {
  const RUTAS = ['actividad', 'movimientos', 'localidades', 'descarga'];
  const query = (r: string) => (r === 'descarga' ? `${P}&bloque=recetados` : P);

  it.each(RUTAS)('%s: 401 sin sesión, 403 como empleado, 200 con los roles permitidos', async (r) => {
    expect((await ver(r, query(r), null)).status).toBe(401);
    expect((await ver(r, query(r), 'dev-empleado')).status).toBe(403);
    for (const u of ['dev-veterinaria', 'dev-admin'] as const) {
      const ok = await ver(r, query(r), u);
      expect(ok.status).toBe(200);
      expect(ok.res.headers['cache-control']).toBe('no-store');
    }
  });

  it('interruptor apagado: 404 en todas, y la configuración pública lo dice', async () => {
    const apagado = await entorno();
    for (const r of RUTAS) {
      const x = await api(apagado.app, 'dev-admin', 'GET', `/api/analisis/${r}?${query(r)}`);
      expect(x.status).toBe(404);
      expect(x.json.error.code).toBe('NO_ENCONTRADO');
    }
    const publica = (app: Entorno['app']) => api(app, null, 'GET', '/api/config/publica');
    expect((await publica(apagado.app)).json.analisisHabilitado).toBe(false);
    expect((await publica(E.app)).json.analisisHabilitado).toBe(true);
  });

  it.each([
    ['fechas invertidas', 'desde=2025-06-30&hasta=2025-06-01'],
    ['fecha futura', 'desde=2026-10-01&hasta=2026-10-15'],
    ['fecha que no existe', 'desde=2025-02-30&hasta=2025-03-01'],
    ['más de 2 años', 'desde=2023-06-30&hasta=2025-06-30'],
    ['sin fechas', ''],
    ['parámetro desconocido', `${P}&titular=x`],
  ])('%s → 400', async (_n, q) => {
    for (const r of ['actividad', 'movimientos', 'localidades'])
      expect((await ver(r, q)).json?.error?.code).toBe('VALIDACION');
  });

  it.each([
    ['actividad', 'localidadCentro=nombre-en-claro'],
    ['actividad', 'centro=a1b2c3d4e5f60718'],
    ['actividad', 'profesional=a1b2c3d4e5f60718'],
    ['actividad', 'localidadCliente=a1b2c3d4e5f60718&medicamento=570016'],
    ['actividad', 'localidadCliente=a1b2c3d4e5f60718&localidadCentro=a1b2c3d4e5f60718'],
    ['descarga', 'bloque=recetados&localidadCentro=a1b2c3d4e5f60718&tipo=receta'],
    ['descarga', 'bloque=profesionales'],
    ['descarga', 'bloque=centros'],
    ['movimientos', 'tipo=receta'],
    ['localidades', 'medicamento=570016'],
    ['descarga', 'bloque=localidades-clientes&medicamento=570016'],
    ['descarga', 'bloque=movimientos&tipo=receta'],
    ['descarga', 'bloque=inventado'],
  ])('%s con %s → 400', async (r, q) => {
    expect((await ver(r, `${P}&${q}`)).status).toBe(400);
  });
});

describe('cifras', () => {
  it('actividad: recetas, envases, e importada sin cantidad', async () => {
    const a = Actividad.parse((await ver('actividad')).json);
    expect(a.cifras).toMatchObject({
      recetas: { actual: 6, anterior: null },
      envasesDispensados: { actual: 11, anterior: null },
      sinEnvases: { actual: 1 },
    });
    expect(a.masRecetados.filas.map((f) => [f.cn, f.valor])).toEqual([
      ['570016', 5],
      [null, 1],
    ]);
    expect(a.antibioticos).toEqual({ si: 5, total: 5, sinClasificar: 1 });
    expect(a.especies.filas.map((f) => [f.nombre, f.valor])).toEqual([
      ['Perros', 4],
      ['Gatos', 1],
    ]);
    expect(a.generadoAt).toBe('2026-10-14T10:00:00Z');
  });

  it('filtro de localidad: por cliente y por centro, en pantalla y en Excel', async () => {
    const o = Localidades.parse((await ver('localidades', GRANDE)).json);
    expect(o.centros.filas).toEqual([{ nombre: 'Alcobendas', valor: 5, porcentaje: 100 }]);
    const casos = [
      [`localidadCliente=${o.opciones.clientes[0]!.clave}`, 'Getafe', o.opciones.clientes],
      [`localidadCentro=${o.opciones.centros[0]!.clave}`, 'Alcobendas', o.opciones.centros],
    ] as const;
    for (const [filtro, nombre, opciones] of casos) {
      expect(opciones.map((x) => x.nombre)).toEqual([nombre]);
      const r = await ver('actividad', `${GRANDE}&${filtro}`);
      sinPrivados(r.res.body);
      const a = Actividad.parse(r.json);
      expect(a).toMatchObject({
        meses: { desde: '2025-03-01', hasta: '2025-03-31' },
        cifras: { recetas: { actual: 5, anterior: null } },
        especies: { filas: [{ nombre: 'Perros', valor: 5 }] },
      });
      const f = await hoja((await ver('descarga', `${GRANDE}&${filtro}&bloque=especies`)).res);
      expect(f[1]).toEqual(['Perros', 5, 100]);
    }
  });

  it('localidad sin el mínimo o sin mes completo: 400 con su explicación, también al descargar', async () => {
    // Cinco clientes de Getafe, pero un solo veterinario.
    const filtro = `localidadCliente=${claveLocalidad('Getafe')}`;
    for (const r of [
      await ver('actividad', `${P}&${filtro}`),
      await ver('descarga', `${P}&${filtro}&bloque=recetados`),
    ]) {
      expect(r.status).toBe(400);
      expect(r.json.error.mensaje).toContain('datos suficientes');
    }
    const corto = await ver('actividad', `desde=2025-03-01&hasta=2025-03-20&${filtro}`);
    expect(corto.status).toBe(400);
    expect(corto.json.error.mensaje).toContain('mes completo');
  });

  it('movimientos y localidades', async () => {
    const m = MovimientosAnalisis.parse((await ver('movimientos', `${P}&medicamento=570016`)).json);
    expect(m.cifras.envasesRecibidos.actual).toBe(30);
    expect(m.porMedicamento).toMatchObject([{ cn: '570016', recibidos: 30, dispensados: 11 }]);
    expect(m.proveedores.filas).toMatchObject([{ nombre: 'Distribuidora Análisis', valor: 30 }]);
    const l = Localidades.parse((await ver('localidades')).json);
    // Un solo veterinario: ni la localidad de su centro, ni la de sus clientes, ni la opción de filtrar.
    expect(l.centros.filas).toEqual([]);
    expect(l.opciones).toEqual({ clientes: [], centros: [] });
    expect(l.clientes).toMatchObject({
      filas: [],
      otras: null,
      ocultas: true,
      cobertura: null,
    });
  });
});

describe('descargas', () => {
  const ultima = async () =>
    (
      await E.deps.db
        .select()
        .from(auditEvent)
        .where(and(eq(auditEvent.accion, 'exportar_analisis')))
        .orderBy(desc(auditEvent.seq))
        .limit(1)
    )[0];

  it.each(Object.keys(BLOQUES_ANALISIS) as BloqueAnalisis[])('%s: Excel y auditoría', async (bloque) => {
    const r = await ver('descarga', `${P}&bloque=${bloque}`);
    expect(r.status).toBe(200);
    expect(r.res.headers['content-type']).toContain('spreadsheetml');
    expect((await hoja(r.res)).length).toBeGreaterThan(0);
    expect(await ultima()).toMatchObject({
      actor: 'dev-veterinaria',
      despues: { bloque, desde: '2025-06-01', hasta: '2025-06-30', filtros: {} },
    });
  });

  it('las mismas cifras que la pantalla, con el mismo filtro', async () => {
    const q = `${P}&medicamento=570016`;
    const a = Actividad.parse((await ver('actividad', q)).json);
    const [, ...filas] = await hoja((await ver('descarga', `${q}&bloque=recetados`)).res);
    expect(filas).toEqual(
      a.masRecetados.filas.map((f) => [f.cn, f.nombre, f.valor, f.porcentaje, f.acumulado]),
    );
    const resumen = await hoja((await ver('descarga', `${q}&bloque=resumen-actividad`)).res);
    expect(resumen).toContainEqual(['Recetas atendidas', a.cifras.recetas.actual, 'Sin datos anteriores']);
    expect(await ultima()).toMatchObject({ despues: { filtros: { medicamento: '570016' } } });
  });

  it('sin auditoría no hay descarga', async () => {
    vi.spyOn(E.deps.db, 'transaction').mockRejectedValueOnce(new Error('sin auditoría'));
    const r = await ver('descarga', `${P}&bloque=recetados`);
    expect(r.status).toBe(500);
    expect(r.res.headers['content-type']).toContain('json');
  });
});

describe('privacidad (FR-019, SC-003)', () => {
  it('ni las respuestas, ni los ficheros, ni la auditoría llevan datos del titular o de contacto', async () => {
    for (const r of ['actividad', 'movimientos', 'localidades']) {
      const x = await ver(r);
      expect(x.status).toBe(200);
      sinPrivados(x.res.body);
    }
    const ficheros = await Promise.all(
      Object.keys(BLOQUES_ANALISIS).map(async (b) => hoja((await ver('descarga', `${P}&bloque=${b}`)).res)),
    );
    sinPrivados(JSON.stringify(ficheros));
    const eventos = await E.deps.db
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.accion, 'exportar_analisis'));
    sinPrivados(JSON.stringify(eventos));
    // La localidad oculta tampoco se nombra.
    expect((await ver('localidades')).res.body).not.toContain('Legan');
  });

  it('si no se puede descifrar: error genérico, y la traza no lleva el dato ni la causa', async () => {
    const trazas: unknown[] = [];
    for (const nivel of ['error', 'warn', 'info'] as const)
      vi.spyOn(E.app.log, nivel).mockImplementation((...a: unknown[]) => void trazas.push(a));
    const r = await ver('localidades', ROTO);
    expect(r.status).toBe(500);
    sinPrivados(r.res.body);
    const texto = JSON.stringify(trazas);
    expect(texto).toContain('No se han podido calcular las localidades');
    expect(texto).not.toMatch(/causa|decrypt|auth/i);
    sinPrivados(texto);
    // Lo mismo con el filtro de localidad.
    trazas.length = 0;
    const f = await ver('actividad', `${ROTO}&localidadCliente=${claveLocalidad('Getafe')}`);
    expect(f.status).toBe(500);
    sinPrivados(f.res.body + JSON.stringify(trazas));
    // Sin él, las salidas no necesitan datos del titular.
    expect((await ver('actividad', ROTO)).status).toBe(200);
  });
});

describe('especies conciliadas (specs/037)', () => {
  it('una fila por especie; lo no identificado y las recetas con varias, aparte; el filtro incluye lo importado', async () => {
    const { db } = E.h;
    const casos: [string | null, number[] | null][] = [
      ['Perro', null],
      ['CANINA', null],
      ['Perros', [14]],
      ['conejillo', null],
      ['Perros, Gatos', [14, 15]],
    ];
    for (const [i, [especieTxt, especieIds]] of casos.entries()) {
      const [r] = await db
        .insert(receta)
        .values({ tipo: 'papel', numero: `ESP-${i}`, creadaPor: 'e' })
        .returning();
      await db.insert(dispensacion).values({
        canal: 'presencial',
        cn: '570016',
        nombreFarmaco: 'Clavubay de prueba',
        lote: 'ESP-1',
        unidades: 1,
        metodoCaptura: 'manual',
        empleado: 'e',
        conReceta: true,
        recetaId: r!.id,
        especieTxt,
        especieIds,
        fechaVenta: new Date('2022-05-10T10:00:00Z'),
      });
    }
    const [imp] = await db
      .insert(importacion)
      .values({ tipo: 'salidas', fichero: 'esp.csv', sha256: 'analisis-especies', filas: 1, creadaPor: 'e' })
      .returning();
    await db.insert(salidaImportada).values({
      importacionId: imp!.id,
      fila: 1,
      fecha: '2022-05-11',
      plantilla: 'A',
      nombreFarmaco: 'Importado de prueba',
      unidades: 1,
      numeroReceta: 'ESP-IMP',
      especie: 'perros',
    });
    const periodo = 'desde=2022-05-01&hasta=2022-05-31';
    const { especies } = (await ver('actividad', periodo)).json;
    expect(especies.filas.map((f: { nombre: string; valor: number }) => [f.nombre, f.valor])).toEqual([
      ['Perros', 4],
    ]);
    expect(especies.sinIdentificar.valor).toBe(2);
    const filtrado = (await ver('actividad', `${periodo}&especie=${especies.filas[0].clave}`)).json;
    expect(filtrado.cifras.recetas.actual).toBe(4);
  });
});

describe('oposición de un cliente (FR-033)', () => {
  const cliente = (i: number, extra = {}) => ({
    nombre: `${PRIVADO.nombre} ${i}`,
    telefono: PRIVADO.movil,
    ...extra,
  });
  const enviar = (cuerpo: object, ruta = '', u: Parameters<typeof api>[1] = 'dev-veterinaria') =>
    api(E.app, u, 'POST', `/api/analisis/oposiciones${ruta}`, cuerpo);
  const recetas = async (q = P) => Actividad.parse((await ver('actividad', q)).json).cifras.recetas.actual;
  const dispensados = async () =>
    MovimientosAnalisis.parse((await ver('movimientos', P)).json).porMedicamento.reduce(
      (n, m) => n + m.dispensados,
      0,
    );

  it('solo los roles del panel, y con datos que identifiquen', async () => {
    expect((await enviar(cliente(1), '', null)).status).toBe(401);
    for (const ruta of ['', '/retirar'])
      expect((await enviar(cliente(1), ruta, 'dev-empleado')).status).toBe(403);
    for (const mal of [{ nombre: '--' }, { telefono: '123' }, { nombre: '' }])
      expect((await enviar(cliente(1, mal))).status).toBe(400);
    expect((await enviar(cliente(1), '/retirar')).status).toBe(404);
  });

  it.each([
    [
      'con ficha, por nombre y teléfono',
      cliente(1, { nombre: ` zztitular  1`, telefono: '+34 699 88 77 66' }),
      2,
    ],
    [
      'con ficha, por DNI',
      { nombre: 'Otro Nombre', telefono: '600000000', dni: `${PRIVADO.dni}2`.toLowerCase() },
      2,
    ],
    ['solo en la receta', cliente(5), 2],
    ['importada', cliente(6), 0],
  ])('%s: deja de contar en todo el panel y vuelve al retirarla', async (_n, datos, envases) => {
    const [antes, sacados] = [await recetas(), await dispensados()];
    const registro = (
      await api(E.app, 'dev-veterinaria', 'GET', '/api/registros/salidas?desde=2025-06-01&hasta=2025-06-30')
    ).res.body;
    const r = await enviar(datos);
    expect(r.json).toEqual({ entregas: 1 });
    expect(await recetas()).toBe(antes - 1);
    expect(await dispensados()).toBe(sacados - envases);
    // Los registros oficiales no cambian.
    expect(
      (await api(E.app, 'dev-veterinaria', 'GET', '/api/registros/salidas?desde=2025-06-01&hasta=2025-06-30'))
        .res.body,
    ).toBe(registro);
    expect((await enviar(datos, '/retirar')).status).toBe(204);
    expect(await recetas()).toBe(antes);
    expect(await dispensados()).toBe(sacados);
    expect(await E.deps.db.select().from(oposicionDato)).toEqual([]);
  });

  it('también cuenta para el mínimo de las localidades', async () => {
    await enviar(cliente(11));
    const l = Localidades.parse((await ver('localidades', GRANDE)).json);
    expect(l.opciones).toEqual({ clientes: [], centros: [] });
    await enviar(cliente(11), '/retirar');
    expect(Localidades.parse((await ver('localidades', GRANDE)).json).opciones.clientes).toHaveLength(1);
  });

  it('lo que se guarda después tampoco cuenta: venta, receta corregida, registro completado e importación', async () => {
    const nuevo = { nombre: 'Persona Futura', telefono: '611222333', dni: '12345678Z' };
    const { nombre, telefono, dni } = nuevo;
    const { db } = E.deps;
    const marcas = async () => (await db.select().from(oposicionDato)).map((o) => o.datoId).sort();
    expect((await enviar(nuevo)).json).toEqual({ entregas: 0 });

    const venta = await api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: false,
      canal: 'online',
      cn: '570025',
      envases: [
        {
          lote: 'ADQ-1',
          caducidad: '2027-03-31',
          unidades: 1,
          metodoCaptura: 'camara',
          cnEscaneado: '570025',
        },
      ],
      propietario: { nombre, movil: telefono, direccion: 'Calle 1', dni },
      referenciaPedido: 'WEB-OPO',
      especieId: 14,
    });
    expect(venta.status).toBe(201);
    const [d] = await db.select().from(dispensacion).where(eq(dispensacion.id, venta.json.dispensaciones[0]));
    expect(await marcas()).toEqual([d!.propietarioId]);

    // Al corregir el titular, la receta entra o sale.
    const id = await crearReceta(E.app);
    const titular = { nombre, telefono, direccion: null, dni: null };
    const otro = { ...titular, nombre: 'Otra Persona' };
    const correcta = recetaCorrecta();
    await confirmar(E.app, id, (r) => ({ ...correcta(r), titular }));
    expect(await marcas()).toEqual([d!.propietarioId, id].sort());
    const datos = await confirmar(E.app, id, (r) => ({ ...correcta(r), titular: otro })).then(
      async () => (await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`)).json.confirmacion,
    );
    expect(await marcas()).toEqual([d!.propietarioId]);
    const completada = await api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${id}/registro`, {
      ...datos,
      titular,
    });
    expect(completada.status).toBe(200);
    expect(await marcas()).toEqual([d!.propietarioId, id].sort());

    const csv =
      'FECHA;TIPO DE SALIDA;NOMBRE DEL FÁRMACO;CÓDIGO NACIONAL;LOTE;UNIDADES DISPENSADAS;PROPIETARIO;MOVIL;DNI\r\n' +
      `05/02/2025;Con receta;CLAVUBAY 400 MG/100 MG;570016;OPO-1;1;Otra Persona;${telefono};\r\n` +
      `05/02/2025;Con receta;CLAVUBAY 400 MG/100 MG;570016;OPO-2;1;${nombre};${telefono};\r\n`;
    const m = multipart({ tipo: 'salidas' }, [
      { nombre: 'oposicion.csv', mime: 'text/csv', bytes: Buffer.from(csv) },
    ]);
    const imp = await E.app.inject({
      method: 'POST',
      url: '/api/importaciones',
      headers: { ...m.headers, 'x-dev-user': 'dev-veterinaria' },
      payload: m.payload,
    });
    expect(imp.statusCode, imp.body).toBeLessThan(300);
    const [fila] = await db.select().from(salidaImportada).where(eq(salidaImportada.lote, 'OPO-2'));
    expect(await marcas()).toEqual([d!.propietarioId, id, fila!.id].sort());
    await enviar(nuevo, '/retirar');
    expect(await marcas()).toEqual([]);
  });

  it('un dato dañado no impide registrar ni retirar, y lo ya marcado sigue fuera', async () => {
    const { db, cipher: c } = E.deps;
    const marcas = () => db.select().from(oposicionDato);
    const p = { nombre: 'Persona Dañada', telefono: '622333444' };
    const [fila] = await db
      .insert(propietario)
      .values({ nombreEnc: c.encrypt(p.nombre), movilEnc: c.encrypt(p.telefono), dniEnc: 'v1:roto' })
      .returning();
    await db.insert(dispensacion).values({
      canal: 'presencial',
      conReceta: false,
      cn: '570016',
      nombreFarmaco: 'Clavubay de prueba',
      lote: 'AN-1',
      unidades: 1,
      metodoCaptura: 'manual',
      empleado: 'e',
      propietarioId: fila!.id,
      fechaVenta: new Date('2023-03-10T10:00:00Z'),
    });
    expect((await enviar(p)).json).toEqual({ entregas: 1 });
    // Se daña también el teléfono: ya no se reconoce, pero su marca se conserva.
    await db.update(propietario).set({ movilEnc: 'roto' }).where(eq(propietario.id, fila!.id));
    const otra = { nombre: 'Otra Persona', telefono: '633444555', dni: '87654321X' };
    expect((await enviar(otra)).json).toEqual({ entregas: 0 });
    expect(await marcas()).toMatchObject([{ datoId: fila!.id }]);
    // Resultan ser la misma persona: al retirarla con cualquiera de sus datos, vuelve a contar.
    expect((await enviar({ ...p, dni: otra.dni })).json).toEqual({ entregas: 1 });
    expect((await enviar(otra, '/retirar')).status).toBe(204);
    expect(await marcas()).toEqual([]);
    expect(await db.select().from(oposicionEstadisticas)).toEqual([]);
  });

  it('una receta dispensada que se guarda con el DNI enmascarado sigue sin contar', async () => {
    const dni = '11223344B';
    const quien = { nombre: 'Otro Nombre', telefono: '600000000', dni };
    const id = await crearReceta(E.app);
    const correcta = recetaCorrecta('R-OPO');
    await confirmar(E.app, id, (r) => {
      const x = correcta(r);
      return {
        ...x,
        titular: { ...x.titular, dni },
        lineas: x.lineas.map((l) => ({ ...l, cantidadEnvases: 2 })),
      };
    });
    await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    const venta = await api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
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
    });
    expect(venta.status, venta.res.body).toBe(201);
    expect((await enviar(quien)).json).toEqual({ entregas: 1 });
    const { confirmacion } = (await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`)).json;
    expect(confirmacion.titular.dni).toBe('****3344B');
    for (const ruta of ['confirmacion', 'registro']) {
      const r = await api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${id}/${ruta}`, confirmacion);
      expect(r.status, r.res.body).toBe(200);
      expect(await E.deps.db.select().from(oposicionDato)).toMatchObject([{ datoId: id }]);
    }
    await enviar(quien, '/retirar');
  });

  it('no guarda ni registra datos legibles', async () => {
    const r = await enviar(cliente(1, { dni: `${PRIVADO.dni}1` }));
    sinPrivados(r.res.body);
    sinPrivados(JSON.stringify(await E.deps.db.select().from(oposicionEstadisticas)));
    const eventos = await E.deps.db
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.entidad, 'oposicion_estadisticas'));
    expect(eventos.length).toBeGreaterThan(0);
    sinPrivados(JSON.stringify(eventos));
    await enviar(cliente(1), '/retirar');
  });
});
