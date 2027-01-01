import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import {
  auditEvent,
  cimavetMaestra,
  cimavetMedEspecie,
  dispensacion,
  importacion,
  MAESTRA,
  receta,
  salidaImportada,
} from '@mmx/db';
import { conRolApp } from '@mmx/db/testing';
import type { RecetaConfirmadaInput } from '@mmx/shared';
import { MedicamentosService } from '../src/servicios/medicamentos';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';

/** Códigos del diccionario de CIMAVet. */
const PERROS = 14;
const GATOS = 15;
const BURROS = 51;
const PERRAS_GESTANTES = 79;
const PAVOS = 9;
const PAVOS_REPETIDA = 84;
const EQUINO = 6;

let E: Entorno;
beforeAll(async () => {
  E = await entorno({ stock: { '570016': [{ lote: 'L-ESP', disponible: 10 }] } });
}, 180_000);
afterAll(async () => {
  await E.app.close();
});

const leer = async (id: string) => (await api(E.app, 'dev-empleado', 'GET', `/api/recetas/${id}`)).json;
const guardar = (id: string, r: RecetaConfirmadaInput) =>
  api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${id}/confirmacion`, r);
/** Receta leída con otro texto de especie y sin código, como un borrador anterior a esta función. */
async function borradorCon(texto: string) {
  const id = await crearReceta(E.app);
  const [r] = await E.h.db.select().from(receta).where(eq(receta.id, id));
  const confirmacion = { ...(r!.confirmacion as object), especie: { texto, especieId: null } };
  await E.h.db
    .update(receta)
    .set({ confirmacion: confirmacion as never })
    .where(eq(receta.id, id));
  return id;
}

describe('GET /api/especies', () => {
  it('ofrece las habituales primero, sin excluidas ni repetidas', async () => {
    const r = await api(E.app, 'dev-empleado', 'GET', '/api/especies');
    expect(r.status).toBe(200);
    const nombres = (r.json as { nombre: string }[]).map((e) => e.nombre);
    expect(r.json[0]).toEqual({ id: PERROS, nombre: 'Perros', habitual: true, produccion: false });
    expect(nombres.slice(0, 3)).toEqual(['Perros', 'Gatos', 'Hurones']);
    expect(new Set(nombres).size).toBe(nombres.length);
    expect(nombres).not.toContain('Equino');
    expect(nombres).not.toContain('Todas las especies');
    expect(r.json.find((e: { id: number }) => e.id === BURROS).produccion).toBeNull();
  });

  it.each(['dev-veterinaria', 'dev-admin'])('la puede leer %s', async (usuario) => {
    expect((await api(E.app, usuario as 'dev-admin', 'GET', '/api/especies')).status).toBe(200);
  });

  it('se puede elegir toda especie que usa algún medicamento (SC-002)', async () => {
    const c = await E.deps.cimavet.especies(E.deps.rules.bundle);
    const usadas = await E.h.db.selectDistinct({ id: cimavetMedEspecie.especieId }).from(cimavetMedEspecie);
    expect(usadas.length).toBeGreaterThan(5);
    expect(usadas.filter((u) => !c.seOfrece(c.canonica(u.id)))).toEqual([]);
  });
});

describe('especie de la receta', () => {
  it('propone la que corresponde al texto y conserva lo leído', async () => {
    const id = await borradorCon('CANINA');
    const r = await leer(id);
    expect(r.confirmacion.especie).toEqual({ texto: 'CANINA', especieId: PERROS });
    // Es solo una propuesta: abrir el borrador no lo cambia.
    const [f] = await E.h.db.select().from(receta).where(eq(receta.id, id));
    expect((f!.confirmacion as { especie: unknown }).especie).toEqual({ texto: 'CANINA', especieId: null });
  });

  it('al proponer una especie de producción, propone también que lo es', async () => {
    const r = await leer(await borradorCon('Bovina, vaca'));
    expect(r.confirmacion.especie.especieId).toBeNull();
    const b = await leer(await borradorCon('bovino'));
    expect(b.confirmacion).toMatchObject({ especie: { especieId: 1 }, especieProduccion: true });
  });

  it.each(['ave', 'Equino', 'peludito'])('con «%s» no propone nada: hay que elegir', async (texto) => {
    expect((await leer(await borradorCon(texto))).confirmacion.especie).toEqual({ texto, especieId: null });
  });

  it('no se confirma con una especie que no se ofrece', async () => {
    const id = await crearReceta(E.app);
    const base = recetaCorrecta()((await leer(id)).confirmacion);
    for (const especieId of [EQUINO, 99999]) {
      const r = await guardar(id, { ...base, especie: { texto: 'x', especieId } });
      expect(r.status).toBe(422);
      expect(r.json.error.code).toBe('ESPECIE_NO_SELECCIONADA');
    }
  });

  it('si no consta que sea productora de alimentos, hay que responder; el borrador sí se guarda', async () => {
    const id = await crearReceta(E.app);
    const base = {
      ...recetaCorrecta()((await leer(id)).confirmacion),
      especie: { texto: 'Burros', especieId: BURROS },
    };
    expect((await guardar(id, { ...base, comprobadoConOriginal: false })).status).toBe(200);
    const r = await guardar(id, base);
    expect(r.status).toBe(422);
    expect(r.json.error.code).toBe('ESPECIE_PRODUCCION_SIN_RESPONDER');
    expect((await guardar(id, { ...base, especieProduccionRespondida: true })).status).toBe(200);
    expect((await leer(id)).confirmacion.especie.especieId).toBe(BURROS);
  });

  it('una receta confirmada conserva la especie aunque CIMAVet la retire después', async () => {
    const id = await crearReceta(E.app);
    await confirmar(E.app, id, recetaCorrecta());
    const burros = and(eq(cimavetMaestra.tipo, MAESTRA.ESPECIES), eq(cimavetMaestra.id, PERROS));
    await E.h.db.update(cimavetMaestra).set({ vigente: false }).where(burros);
    try {
      expect((await guardar(id, (await leer(id)).confirmacion)).status).toBe(200);
      const nueva = await crearReceta(E.app);
      const r = await guardar(nueva, recetaCorrecta()((await leer(nueva)).confirmacion));
      expect(r.json.error.code).toBe('ESPECIE_NO_SELECCIONADA');
    } finally {
      await E.h.db.update(cimavetMaestra).set({ vigente: true }).where(burros);
    }
  });
});

describe('autorización para la especie: la misma respuesta en todas partes (SC-003)', () => {
  const NREG = '1868 ESP';
  const OTRO = '9999 TEST';
  beforeAll(async () => {
    // Un código repetido del diccionario («Pavos» es 9 y 84) en los dos medicamentos de prueba.
    await E.h.db.insert(cimavetMedEspecie).values([
      { nregistro: NREG, especieId: PAVOS_REPETIDA },
      { nregistro: OTRO, especieId: PAVOS_REPETIDA },
    ]);
  });
  afterAll(async () => {
    await E.h.db.execute(sql`delete from cimavet_med_especie where especie_id = ${PAVOS_REPETIDA}`);
  });

  it.each([
    ['Perros', PERROS, true],
    ['Perras gestantes', PERRAS_GESTANTES, true],
    ['Pavos', PAVOS, true],
    ['Gatos', GATOS, false],
    ['Burros', BURROS, false],
  ])('%s → autorizado: %s %s', async (nombre, especieId, autorizado) => {
    const buscar = await api(
      E.app,
      'dev-empleado',
      'GET',
      `/api/medicamentos/buscar?q=clavubay&especie=${especieId}`,
    );
    expect(buscar.json.find((x: { cn: string }) => x.cn === '570016').autorizadoEspecie).toBe(autorizado);

    const med = new MedicamentosService(E.deps);
    expect((await med.resumen('570016', especieId))!.autorizadoEspecie).toBe(autorizado);
    const canonica = (await med.especies()).canonica(especieId);
    const opciones = await med.opcionesSoloPA('amoxicilina', canonica);
    expect(opciones.some((o) => o.nregistro === NREG)).toBe(autorizado);

    // Revisión y motor de reglas.
    const id = await crearReceta(E.app);
    await confirmar(E.app, id, (r) => ({
      ...recetaCorrecta()(r),
      especie: { texto: nombre, especieId },
      especieProduccionRespondida: true,
    }));
    const ev = await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
    expect(ev.status).toBe(200);
    expect(JSON.stringify(ev.json).includes('MEDICAMENTO_ESPECIE_NO_AUTORIZADA')).toBe(!autorizado);

    // Comparador y asistente.
    const comparar = await api(E.app, 'dev-empleado', 'POST', '/api/medicamentos/comparar', {
      prescritoNregistro: NREG,
      candidatoNregistro: OTRO,
      especieId,
    });
    expect(comparar.status).toBe(200);
    expect(comparar.json.motivos.includes('No está autorizado para la especie de la receta.')).toBe(
      !autorizado,
    );
    const ctx = { contexto: { tipo: 'general' as const } };
    const h = E.deps.asistente.herramientas.obtener('simular_equivalencia', ctx) as unknown as {
      ejecutar(a: unknown, c: unknown): Promise<unknown>;
    };
    const asistente = await h.ejecutar(
      { prescrito: { nregistro: NREG }, candidato: { nregistro: OTRO }, especie: nombre },
      ctx,
    );
    expect(JSON.stringify(asistente).includes('ESPECIE_NO_AUTORIZADA')).toBe(!autorizado);
  });
});

describe('especie guardada en la salida', () => {
  const dispensar = async (cambios: Partial<RecetaConfirmadaInput>, forzado: unknown = null) => {
    const id = await crearReceta(E.app);
    await confirmar(E.app, id, (r) => ({ ...recetaCorrecta()(r), ...cambios }));
    const r = await api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: true,
      recetaId: id,
      lineaOrden: 1,
      cn: '570016',
      envases: [
        {
          lote: 'L-ESP',
          caducidad: '2027-06-30',
          unidades: 1,
          metodoCaptura: 'manual',
          cnEscaneado: '570016',
        },
      ],
      forzado,
    });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    const [d] = await E.h.db.select().from(dispensacion).where(eq(dispensacion.id, r.json.dispensaciones[0]));
    return d!;
  };

  it('con receta: el código y el nombre oficial, aunque se escribiera de otra forma', async () => {
    expect(await dispensar({ especie: { texto: 'CANINA', especieId: PERROS } })).toMatchObject({
      especieIds: [PERROS],
      especieTxt: 'Perros',
    });
  });

  it('sin identificar: el texto escrito y ningún código', async () => {
    const forzado = {
      codigos: ['MEDICAMENTO_ESPECIE_NO_AUTORIZADA'],
      motivo: 'Consta en la receta original',
      aceptaRiesgos: true,
    };
    const d = await dispensar({ especie: { texto: 'peludito', especieId: null } }, forzado);
    expect(d).toMatchObject({ especieIds: null, especieTxt: 'peludito' });
  });
});

describe('conciliación de las especies ya registradas', () => {
  const RUTA = '/api/especies/conciliacion';
  const COBAYAS = 116;
  const propia = {
    canal: 'presencial' as const,
    conReceta: true,
    cn: '570016',
    nombreFarmaco: 'CLAVUBAY',
    unidades: 1,
    metodoCaptura: 'manual' as const,
    empleado: 'e',
    fechaVenta: new Date('2025-06-10T10:00:00Z'),
  };
  const ver = async () => (await api(E.app, 'dev-veterinaria', 'GET', RUTA)).json;
  const asignar = (texto: string, especieId: number | null) =>
    api(E.app, 'dev-veterinaria', 'POST', RUTA, { texto, especieId });
  /** ESPECIE y texto original en el registro, por lote. */
  const registro = async () => {
    const t = (
      await api(
        E.app,
        'dev-empleado',
        'GET',
        '/api/registros/todas-salidas?desde=2025-06-01&hasta=2025-06-30',
      )
    ).json.tablas[0];
    const col = (n: string) => t.columnas.indexOf(n);
    return Object.fromEntries(
      t.filas.map((f: string[]) => [f[col('LOTE')], [f[col('ESPECIE')], f[col('ESPECIE (TEXTO ORIGINAL)')]]]),
    );
  };

  beforeAll(async () => {
    const { db } = E.h;
    const recetas = await db
      .insert(receta)
      .values(
        ['a', 'b', 'c', 'd'].map((n) => ({ tipo: 'papel' as const, numero: `ESP-${n}`, creadaPor: 'e' })),
      )
      .returning();
    const textos = ['Perro', 'Perros', 'CANINA', 'Conejillo'];
    await db
      .insert(dispensacion)
      .values(
        textos.map((especieTxt, i) => ({ ...propia, lote: `H${i}`, especieTxt, recetaId: recetas[i]!.id })),
      );
    const [anulada] = await db
      .insert(dispensacion)
      .values({ ...propia, lote: 'H-ANULADA', especieTxt: 'conejillo' })
      .returning();
    await db
      .insert(dispensacion)
      .values({ ...propia, lote: 'H-ANULA', especieTxt: 'conejillo', anulaDispensacionId: anulada!.id });
    const imps = await db
      .insert(importacion)
      .values(
        [null, new Date('2025-07-01T10:00:00Z')].map((anuladaAt, i) => ({
          tipo: 'salidas',
          fichero: `e${i}.csv`,
          sha256: `especies-${i}`,
          filas: 1,
          creadaPor: 'e',
          anuladaAt,
        })),
      )
      .returning();
    await db.insert(salidaImportada).values(
      imps.map((i) => ({
        importacionId: i.id,
        fila: 1,
        plantilla: 'B',
        fecha: '2025-06-12',
        nombreFarmaco: 'X',
        lote: `IMP-${i.fichero}`,
        unidades: 1,
        especie: 'Perros, conejillo',
      })),
    );
  });

  it('solo la veterinaria responsable', async () => {
    for (const u of ['dev-empleado', 'dev-admin'] as const) {
      expect((await api(E.app, u, 'GET', RUTA)).status).toBe(403);
      expect((await api(E.app, u, 'POST', RUTA, { texto: 'conejillo', especieId: COBAYAS })).status).toBe(
        403,
      );
    }
  });

  it.each([
    ['vacío', ' ', 14],
    ['solo símbolos', '¿?', 14],
    ['demasiado largo', 'x'.repeat(201), 14],
    ['con coma', 'conejillo, hurón', 14],
    ['ya identificado por CIMAVet', 'perro', 15],
    ['ya identificado por un sinónimo', 'Canina', 15],
    ['especie que no se ofrece', 'conejillo', EQUINO],
    ['especie desconocida', 'conejillo', 99999],
  ])('rechaza un texto o una especie no válidos: %s', async (_caso, texto, especieId) => {
    const r = await asignar(texto, especieId);
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('VALIDACION');
  });

  it('asignar, cambiar y retirar: se aplica al leer, con historial y auditoría sin el texto', async () => {
    const pendiente = async () =>
      (await ver()).pendientes.find((p: { texto: string }) => p.texto === 'conejillo')?.salidas;
    // La propia y la importada; ni las anuladas ni la de la importación anulada.
    expect(await pendiente()).toBe(2);
    expect((await registro()).H3).toEqual(['Conejillo', 'Conejillo']);

    await conRolApp(E.h, async () => {
      expect((await asignar('Conejillo', PERROS)).status).toBe(201);
      expect((await asignar('conejillo', COBAYAS)).status).toBe(201);
    });
    expect(await pendiente()).toBeUndefined();
    const { asignadas } = await ver();
    expect(asignadas).toEqual([
      {
        texto: 'conejillo',
        especie: { id: COBAYAS, nombre: 'Cobayas' },
        salidas: 2,
        historial: [PERROS, COBAYAS].map((id) => ({
          especie: expect.objectContaining({ id }),
          por: expect.any(String),
          fecha: '2026-10-14T10:00:00.000Z',
        })),
      },
    ]);
    expect(await registro()).toMatchObject({
      H0: ['Perros', 'Perro'],
      H1: ['Perros', 'Perros'],
      H2: ['Perros', 'CANINA'],
      H3: ['Cobayas', 'Conejillo'],
      'IMP-e0.csv': ['Perros, Cobayas', 'Perros, conejillo'],
    });

    expect((await asignar('conejillo', null)).status).toBe(201);
    expect(await pendiente()).toBe(2);
    const apuntes = await E.h.db.select().from(auditEvent).where(eq(auditEvent.accion, 'especie_conciliar'));
    expect(apuntes.map((a) => a.despues)).toEqual([
      { especieId: PERROS },
      { especieId: COBAYAS },
      { especieId: null },
    ]);
    expect(JSON.stringify(apuntes)).not.toMatch(/conejillo/i);
  });
});
