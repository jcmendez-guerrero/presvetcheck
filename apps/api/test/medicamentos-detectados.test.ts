import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  auditEvent,
  dispensacion,
  pedidoPendiente,
  receta,
  recetaLinea,
  sustitucion,
  usuario,
} from '@mmx/db';
import type { RecetaConfirmadaInput } from '@mmx/shared';
import type { LineaEvaluada } from '../src/servicios/recetas';
import {
  ACTIVA,
  altaManual,
  api,
  confirmar,
  crearReceta,
  datosManuales,
  entorno,
  recetaCorrecta,
  type Entorno,
} from './entorno';

/** Confirmar o quitar los medicamentos detectados en una receta (specs/032). */
let E: Entorno;
beforeAll(async () => {
  E = await entorno(ACTIVA);
}, 180_000);
afterAll(async () => {
  await E.app.close();
});

const CNS = ['570016', '570025'] as const;
const LOTES = {
  '570016': [{ lote: 'CLV-2705', caducidad: '2027-05-31', disponible: 50 }],
  '570025': [{ lote: 'ADQ-2703', caducidad: '2027-03-31', disponible: 50 }],
};
beforeEach(() => {
  E.stock.datos = LOTES;
});

const u = 'dev-empleado' as const;
type R = RecetaConfirmadaInput;
type Respuesta = boolean | null;

/** Datos correctos de `demo-dos-medicamentos`: CLAVUBAY (1) y ADOEQMINA (2), con las respuestas indicadas. */
const dos =
  (respuestas: Respuesta[], extra: Partial<R> = {}) =>
  (r: R): R => {
    const c = recetaCorrecta()(r);
    return {
      ...c,
      ...extra,
      lineas: c.lineas!.map((l, i) => ({
        ...l,
        cn: CNS[i],
        nregistro: ['1868 ESP', '384 ESP'][i],
        enReceta: respuestas[i],
      })),
    };
  };
const guardar = async (id: string, cambios: (r: R) => R) => {
  const base = (await api(E.app, u, 'GET', `/api/recetas/${id}`)).json.confirmacion as R;
  return api(E.app, u, 'PUT', `/api/recetas/${id}/confirmacion`, cambios(base));
};
/** Cambia solo las respuestas (y si es un borrador), sin tocar el resto de lo guardado. */
const responder =
  (respuestas: Respuesta[], comprobadoConOriginal = true) =>
  (r: R): R => ({
    ...r,
    comprobadoConOriginal,
    lineas: r.lineas!.map((l, i) => ({ ...l, enReceta: respuestas[i] })),
  });
const nueva = async (respuestas: Respuesta[] = [true, true], extra?: Partial<R>) => {
  const id = await crearReceta(E.app, 'demo-dos-medicamentos');
  await confirmar(E.app, id, dos(respuestas, extra));
  return id;
};
const evaluar = async (id: string) => {
  const r = await api(E.app, u, 'POST', `/api/recetas/${id}/evaluar`, {});
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  return r.json as { resumen: string; validez: { caso: string }; lineas: LineaEvaluada[] };
};
const entregar = (
  id: string,
  orden: 1 | 2,
  extra: object = {},
  usuario: 'dev-empleado' | 'dev-veterinaria' = u,
) => {
  const cn = CNS[orden - 1]!;
  const { lote, caducidad } = LOTES[cn][0]!;
  return api(E.app, usuario, 'POST', '/api/dispensaciones', {
    conReceta: true,
    recetaId: id,
    lineaOrden: orden,
    cn,
    envases: [{ lote, caducidad, unidades: 1, metodoCaptura: 'manual', cnEscaneado: cn }],
    ...extra,
  });
};
const entregada = async (...a: Parameters<typeof entregar>) => {
  const r = await entregar(...a);
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  return r.json;
};
const anular = async (dispensacionId: string) => {
  const r = await api(E.app, u, 'POST', `/api/dispensaciones/${dispensacionId}/anular`, {
    motivo: 'Entrega registrada por error',
  });
  expect(r.status).toBeLessThan(300);
};
const noQuerida = (id: string, orden: number, valor = true) =>
  api(E.app, u, 'PUT', `/api/recetas/${id}/lineas/${orden}/no-querida`, { noQuerida: valor });
const lineaDb = async (id: string, orden: number) =>
  (
    await E.h.db
      .select()
      .from(recetaLinea)
      .where(and(eq(recetaLinea.recetaId, id), eq(recetaLinea.orden, orden)))
  )[0]!;
/** Estado de la receta seguido del de cada línea. */
const estados = async (id: string) => {
  const [r] = await E.h.db.select().from(receta).where(eq(receta.id, id));
  const l = await E.h.db
    .select()
    .from(recetaLinea)
    .where(eq(recetaLinea.recetaId, id))
    .orderBy(recetaLinea.orden);
  return [r!.estado, ...l.map((x) => x.estado)];
};
const pedidos = async (id: string, orden: number) =>
  (
    await E.h.db
      .select()
      .from(pedidoPendiente)
      .where(eq(pedidoPendiente.recetaLineaId, (await lineaDb(id, orden)).id))
  ).map((p) => p.estado);
const error = (r: { status: number; json: { error?: { code: string; detalles: unknown } } }) => [
  r.status,
  r.json.error?.code,
];
const PENDIENTE_2 = { pendientes: { lineas: [2], contactoTutor: null } };
/** Entrega la 1 y deja la 2 pendiente, con su pedido. */
const empezada = async (respuestas?: Respuesta[]) => {
  const id = await nueva(respuestas);
  await entregada(id, 1, PENDIENTE_2);
  expect(await estados(id)).toEqual(['DISPENSADA_PARCIAL', 'DISPENSADA', 'PENDIENTE_ENTREGA']);
  expect(await pedidos(id, 2)).toEqual(['pendiente']);
  return id;
};
/** Cuela `otra` justo al abrir la siguiente transacción (ver dispensacion-anulacion.test.ts). */
async function colando<T>(otra: () => Promise<unknown>, accion: () => Promise<T>): Promise<T> {
  const db = E.deps.db;
  const original = db.transaction;
  db.transaction = (async (...args: Parameters<typeof original>) => {
    db.transaction = original;
    await otra();
    return original.apply(db, args);
  }) as typeof original;
  try {
    return await accion();
  } finally {
    db.transaction = original;
  }
}

describe('quitar un medicamento detectado por error', () => {
  it.each([false, true])(
    'no se confirma sin responder por todos (registroDiferido=%s)',
    async (registroDiferido) => {
      const id = await crearReceta(E.app, 'demo-dos-medicamentos');
      const sin = await guardar(id, dos([true, null], { registroDiferido }));
      expect(error(sin)).toEqual([422, 'MEDICAMENTOS_SIN_CONFIRMAR']);
      expect(sin.json.error.detalles).toEqual({ lineas: [2] });
      const omitida = await guardar(id, (r) => {
        const c = dos([true, true], { registroDiferido })(r);
        return { ...c, lineas: [c.lineas![0]!] };
      });
      expect(error(omitida)).toEqual([422, 'MEDICAMENTOS_SIN_CONFIRMAR']);
      expect(omitida.json.error.detalles).toEqual({ lineas: [2] });
    },
  );

  it('un borrador se guarda sin responder, pero no se puede dispensar con él', async () => {
    const id = await crearReceta(E.app, 'demo-dos-medicamentos');
    const r = await guardar(id, dos([null, null], { comprobadoConOriginal: false }));
    expect(r.status).toBe(200);
    expect((await entregar(id, 1)).json.error.code).toBe('DISPENSACION_BLOQUEADA');
  });

  it('no se pueden quitar todos', async () => {
    const id = await crearReceta(E.app, 'demo-dos-medicamentos');
    expect(error(await guardar(id, dos([false, false])))).toEqual([422, 'RECETA_SIN_MEDICAMENTOS']);
  });

  it('el quitado no cuenta para nada y la receta se cierra al entregar el otro', async () => {
    const id = await crearReceta(E.app, 'demo-dos-medicamentos');
    // El sobrante no está identificado: si contara, sería una incidencia propia.
    const cambios = (r: R) => {
      const c = dos([true, false])(r);
      return { ...c, lineas: [c.lineas![0]!, { ...c.lineas![1]!, cn: null, nregistro: null }] };
    };
    await confirmar(E.app, id, cambios);
    expect((await evaluar(id)).lineas.map((l) => l.orden)).toEqual([1]);
    const comprobado = await api(E.app, u, 'POST', `/api/recetas/${id}/comprobar`, {});
    expect(comprobado.json.incidencias).toEqual([]);
    const conf = (await api(E.app, u, 'GET', `/api/recetas/${id}`)).json.confirmacion as R;
    const validez = async (lineas: R['lineas']) =>
      (await api(E.app, u, 'POST', `/api/recetas/${id}/validez`, { ...conf, lineas })).json;
    expect(await validez(conf.lineas)).toEqual(await validez([conf.lineas![0]!]));
    expect((await lineaDb(id, 2)).estado).toBe('NO_EN_RECETA');
    await entregada(id, 1);
    expect(await estados(id)).toEqual(['DISPENSADA', 'DISPENSADA', 'NO_EN_RECETA']);
  });

  it('una línea nueva que llega ya quitada tampoco queda por entregar', async () => {
    const id = await crearReceta(E.app, 'demo-dos-medicamentos');
    await confirmar(E.app, id, (r) => {
      const c = dos([true, false])(r);
      return { ...c, lineas: [...c.lineas!, { ...c.lineas![1]!, orden: 3 }] };
    });
    expect((await lineaDb(id, 3)).estado).toBe('NO_EN_RECETA');
  });

  it('no se dispensa ni se sustituye', async () => {
    const id = await nueva([true, false]);
    const esperado = [409, 'MEDICAMENTO_NO_DISPENSABLE'];
    expect(error(await entregar(id, 2))).toEqual(esperado);
    expect(
      error(await api(E.app, u, 'POST', '/api/sustituciones', { recetaId: id, lineaOrden: 2, cn: '999901' })),
    ).toEqual(esperado);
    expect(
      error(
        await api(E.app, u, 'POST', `/api/recetas/${id}/lineas/2/sustituir-manual`, {
          cn: '999901',
          motivo: 'Sin existencias del prescrito',
        }),
      ),
    ).toEqual(esperado);
    const pedido = { cn: CNS[1], recetaLineaId: (await lineaDb(id, 2)).id };
    expect(error(await api(E.app, u, 'POST', '/api/pedidos', pedido))).toEqual(esperado);
  });

  it('como pendiente de otra entrega se ignora: ni pedido ni resguardo', async () => {
    const id = await nueva([true, false]);
    expect((await entregada(id, 1, PENDIENTE_2)).resguardo).toBeNull();
    expect(await pedidos(id, 2)).toEqual([]);
    expect(await estados(id)).toEqual(['DISPENSADA', 'DISPENSADA', 'NO_EN_RECETA']);
  });

  it('recuperarlo conserva sus datos; cada respuesta queda con persona y hora, y los datos dudosos en su sitio', async () => {
    const id = await nueva([true, false]);
    const antes = (await api(E.app, u, 'GET', `/api/recetas/${id}`)).json;
    expect((await guardar(id, responder([true, true]))).status).toBe(200);
    const despues = (await api(E.app, u, 'GET', `/api/recetas/${id}`)).json;
    expect(despues.confirmacion.lineas[1]).toEqual({ ...antes.confirmacion.lineas[1], enReceta: true });
    expect(despues.dudosos).toEqual(antes.dudosos);
    expect((await lineaDb(id, 2)).estado).toBe('PENDIENTE');
    const cambios = (despues.correcciones as { campo: string }[]).filter(
      (x) => x.campo === 'lineas[1].enReceta',
    );
    expect(cambios).toEqual([
      expect.objectContaining({ corregido: false, por: u, at: expect.any(String) }),
      expect.objectContaining({ corregido: true, por: u, at: expect.any(String) }),
    ]);
    expect((await evaluar(id)).lineas.map((l) => l.orden)).toEqual([1, 2]);
  });

  it('si dos personas guardan a la vez, consta lo que hizo cada una', async () => {
    const id = await nueva();
    const r = await colando(
      () => guardar(id, responder([true, false])),
      () => guardar(id, responder([true, true])),
    );
    expect(r.status).toBe(200);
    const { correcciones } = (await api(E.app, u, 'GET', `/api/recetas/${id}`)).json;
    expect(
      (correcciones as { campo: string; corregido: unknown }[])
        .filter((x) => x.campo === 'lineas[1].enReceta')
        .map((x) => x.corregido),
    ).toEqual([true, false, true]);
  });
});

describe('quitar un medicamento de una receta ya empezada', () => {
  it('el ya entregado no se puede quitar, y no se guarda nada', async () => {
    const id = await empezada();
    const antes = (await api(E.app, u, 'GET', `/api/recetas/${id}`)).json;
    for (const definitivo of [true, false]) {
      const r = await guardar(id, responder([false, true], definitivo));
      expect(error(r)).toEqual([409, 'MEDICAMENTO_YA_ENTREGADO']);
      expect(r.json.error.detalles).toEqual({ linea: 1 });
    }
    expect((await api(E.app, u, 'GET', `/api/recetas/${id}`)).json).toEqual(antes);
  });

  it('tampoco si la entrega se cuela mientras se confirma', async () => {
    const id = await nueva();
    const r = await colando(
      () => entregada(id, 2),
      () => guardar(id, responder([true, false])),
    );
    expect(error(r)).toEqual([409, 'MEDICAMENTO_YA_ENTREGADO']);
    expect(await estados(id)).toEqual(['DISPENSADA_PARCIAL', 'PENDIENTE', 'DISPENSADA']);
  });

  it('una entrega que se cuela al confirmar no pierde el estado de la receta', async () => {
    const id = await nueva();
    const r = await colando(
      () => entregada(id, 1),
      () => guardar(id, responder([true, true])),
    );
    expect(r.status).toBe(200);
    expect(await estados(id)).toEqual(['DISPENSADA_PARCIAL', 'DISPENSADA', 'PENDIENTE']);
  });

  it('una receta confirmada antes de existir la pregunta se sigue dispensando', async () => {
    const id = await nueva();
    const [r] = await E.h.db.select().from(receta).where(eq(receta.id, id));
    const conf = r!.confirmacion as { lineas: { enReceta?: unknown }[] };
    for (const l of conf.lineas) delete l.enReceta;
    await E.h.db.update(receta).set({ confirmacion: conf }).where(eq(receta.id, id));
    await entregada(id, 1);
    await entregada(id, 2);
    expect((await estados(id))[0]).toBe('DISPENSADA');
  });

  it('un borrador no cambia nada; al confirmar se cancela el pedido y se cierra la receta', async () => {
    const id = await empezada();
    expect((await guardar(id, responder([true, false], false))).status).toBe(200);
    expect(await estados(id)).toEqual(['DISPENSADA_PARCIAL', 'DISPENSADA', 'PENDIENTE_ENTREGA']);
    expect(await pedidos(id, 2)).toEqual(['pendiente']);
    expect((await guardar(id, responder([true, true], false))).status).toBe(200);
    expect((await guardar(id, responder([true, false]))).status).toBe(200);
    expect(await estados(id)).toEqual(['DISPENSADA', 'DISPENSADA', 'NO_EN_RECETA']);
    expect(await pedidos(id, 2)).toEqual(['cancelado']);
  });

  it('recuperar uno quitado con otro entregado en parte lo deja pendiente de entrega', async () => {
    const id = await crearReceta(E.app, 'demo-dos-medicamentos');
    await confirmar(E.app, id, (r) => {
      const c = dos([true, false])(r);
      return { ...c, lineas: c.lineas!.map((l) => ({ ...l, cantidadEnvases: 2 })) };
    });
    await entregada(id, 1);
    expect(await estados(id)).toEqual(['DISPENSADA_PARCIAL', 'PENDIENTE_ENTREGA', 'NO_EN_RECETA']);
    const { lineas } = (await api(E.app, u, 'GET', `/api/recetas/${id}`)).json;
    expect(lineas.map((l: { entregada: boolean }) => l.entregada)).toEqual([true, false]);
    expect((await guardar(id, responder([true, true]))).status).toBe(200);
    expect(await estados(id)).toEqual(['DISPENSADA_PARCIAL', 'PENDIENTE_ENTREGA', 'PENDIENTE_ENTREGA']);
  });

  it('alta manual: la línea omitida al confirmar no impide cerrar, salvo que ya se haya entregado', async () => {
    const vet = 'dev-veterinaria' as const;
    const id = await altaManual(E.app);
    const conf = datosManuales('M-032');
    const [l1] = conf.lineas!;
    const l2 = { ...l1!, orden: 2, cn: CNS[1], nregistro: '384 ESP' };
    const put = (lineas: R['lineas']) =>
      api(E.app, vet, 'PUT', `/api/recetas/${id}/confirmacion`, { ...conf, lineas });
    // Sin `enReceta`: en el alta manual no se pregunta.
    const dosLineas = await put([l1!, l2]);
    expect(dosLineas.status, JSON.stringify(dosLineas.json)).toBe(200);
    expect((await put([l1!])).status).toBe(200);
    expect((await estados(id)).slice(1)).toEqual(['PENDIENTE', 'NO_EN_RECETA']);
    expect((await put([l1!, l2])).status).toBe(200);
    await entregada(id, 1, { fechaOriginal: conf.fechaOriginal }, vet);
    const r = await put([l2]);
    expect(error(r)).toEqual([409, 'MEDICAMENTO_YA_ENTREGADO']);
    expect((await put([l1!])).status).toBe(200);
    expect(await estados(id)).toEqual(['DISPENSADA', 'DISPENSADA', 'NO_EN_RECETA']);
  });
});

describe('confirmar que todos están recetados', () => {
  it('se evalúan y se dispensan por separado', async () => {
    const id = await nueva();
    expect((await evaluar(id)).lineas.map((l) => l.orden)).toEqual([1, 2]);
    await entregada(id, 1);
    expect((await estados(id))[0]).toBe('DISPENSADA_PARCIAL');
    await entregada(id, 2);
    expect(await estados(id)).toEqual(['DISPENSADA', 'DISPENSADA', 'DISPENSADA']);
  });

  it('con un solo medicamento detectado no hace falta responder', async () => {
    const id = await crearReceta(E.app);
    await confirmar(E.app, id, recetaCorrecta());
    expect((await evaluar(id)).lineas).toHaveLength(1);
  });
});

describe('el propietario no quiere uno de los recetados', () => {
  it('se marca, se ve quién y cuándo, y al entregar el otro la receta se cierra', async () => {
    const id = await nueva();
    await evaluar(id);
    const r = await noQuerida(id, 2);
    expect([r.status, r.json]).toEqual([
      200,
      { estadoLinea: 'NO_QUERIDA', estadoReceta: 'EVALUADA', pedidosCancelados: 0 },
    ]);
    const [l1, l2] = (await evaluar(id)).lineas;
    expect(l1).toMatchObject({ estado: 'PENDIENTE', noQuerida: null });
    expect(l2).toMatchObject({ estado: 'NO_QUERIDA', noQuerida: { por: u, at: expect.any(String) } });
    await entregada(id, 1);
    expect(await estados(id)).toEqual(['DISPENSADA', 'DISPENSADA', 'NO_QUERIDA']);
  });

  it('renunciar después a lo pendiente cierra la receta y cancela su pedido; ya no se deshace', async () => {
    const id = await empezada();
    const r = await noQuerida(id, 2);
    expect(r.json).toEqual({ estadoLinea: 'NO_QUERIDA', estadoReceta: 'DISPENSADA', pedidosCancelados: 1 });
    expect(await estados(id)).toEqual(['DISPENSADA', 'DISPENSADA', 'NO_QUERIDA']);
    expect(await pedidos(id, 2)).toEqual(['cancelado']);
    const { enEspera } = (await api(E.app, u, 'GET', '/api/pendientes')).json;
    expect(enEspera.map((x: { recetaId: string }) => x.recetaId)).not.toContain(id);
    expect(error(await noQuerida(id, 2, false))).toEqual([409, 'CONFLICTO']);
  });

  it('entregar parte de los envases y renunciar al resto cierra la receta', async () => {
    const id = await crearReceta(E.app);
    await confirmar(E.app, id, (r) => {
      const c = recetaCorrecta()(r);
      return { ...c, lineas: c.lineas!.map((l) => ({ ...l, cantidadEnvases: 3 })) };
    });
    const { dispensaciones } = await entregada(id, 1);
    expect((await noQuerida(id, 1)).json.estadoReceta).toBe('DISPENSADA');
    // Anular la entrega de la propia línea retira la marca.
    await anular(dispensaciones[0]);
    expect(await estados(id)).toEqual(['EVALUADA', 'PENDIENTE']);
  });

  it('sus problemas no afectan al otro medicamento, pero sí cuenta para la validez', async () => {
    const id = await crearReceta(E.app, 'demo-dos-medicamentos');
    await confirmar(E.app, id, (r) => {
      const c = dos([true, true])(r);
      return { ...c, lineas: [c.lineas![0]!, { ...c.lineas![1]!, cn: null, nregistro: null }] };
    });
    const comprobar = async () =>
      (await api(E.app, u, 'POST', `/api/recetas/${id}/comprobar`, {})).json.incidencias.length as number;
    expect(await comprobar()).toBeGreaterThan(0);
    expect((await evaluar(id)).resumen).toBe('NO_CONFORME');
    await noQuerida(id, 2);
    expect(await comprobar()).toBe(0);
    expect((await evaluar(id)).resumen).toBe('DISPENSAR');
    await entregada(id, 1);
    expect((await evaluar(id)).resumen).toBe('DISPENSAR');

    // CLAVUBAY es antimicrobiano; ADOEQMINA, no.
    const otra = await nueva([true, true], { antimicrobianos: false });
    const { caso } = (await evaluar(otra)).validez;
    await noQuerida(otra, 1);
    expect((await evaluar(otra)).validez.caso).toBe(caso);
    const sinClavubay = await nueva([false, true], { antimicrobianos: false });
    expect((await evaluar(sinClavubay)).validez.caso).not.toBe(caso);
  });

  it('no se dispensa ni entra en los pendientes de otra entrega', async () => {
    const id = await nueva();
    await noQuerida(id, 2);
    expect(error(await entregar(id, 2))).toEqual([409, 'MEDICAMENTO_NO_DISPENSABLE']);
    expect((await entregada(id, 1, PENDIENTE_2)).resguardo).toBeNull();
    expect(await estados(id)).toEqual(['DISPENSADA', 'DISPENSADA', 'NO_QUERIDA']);
    expect(await pedidos(id, 2)).toEqual([]);
  });

  it('deshacer lo deja pendiente; con parte de la receta entregada, pendiente de entrega', async () => {
    const id = await crearReceta(E.app, 'demo-dos-medicamentos');
    await confirmar(E.app, id, (r) => {
      const c = dos([true, true])(r);
      return { ...c, lineas: c.lineas!.map((l) => ({ ...l, cantidadEnvases: 2 })) };
    });
    await noQuerida(id, 2);
    expect((await noQuerida(id, 2, false)).json.estadoLinea).toBe('PENDIENTE');
    await noQuerida(id, 2);
    await entregada(id, 1);
    expect((await noQuerida(id, 2, false)).json).toEqual({
      estadoLinea: 'PENDIENTE_ENTREGA',
      estadoReceta: 'DISPENSADA_PARCIAL',
      pedidosCancelados: 0,
    });
  });

  it('anular la entrega del otro reabre la receta y conserva la marca', async () => {
    const id = await nueva();
    await noQuerida(id, 2);
    const { dispensaciones } = await entregada(id, 1);
    await anular(dispensaciones[0]);
    expect(await estados(id)).toEqual(['EVALUADA', 'PENDIENTE', 'NO_QUERIDA']);
  });

  it('si no quiere ninguno y no se ha entregado nada, la receta no queda dispensada', async () => {
    const id = await nueva();
    await noQuerida(id, 1);
    expect((await noQuerida(id, 2)).json.estadoReceta).not.toMatch(/^DISPENSADA/);
    await evaluar(id);
    expect((await estados(id))[0]).not.toMatch(/^DISPENSADA/);
  });

  it('rechazos', async () => {
    const id = await nueva([true, false]);
    expect(error(await noQuerida('00000000-0000-4000-8000-000000000000', 1))).toEqual([404, 'NO_ENCONTRADO']);
    expect(error(await noQuerida(id, 9))).toEqual([404, 'NO_ENCONTRADO']);
    expect(error(await noQuerida(id, 2))).toEqual([409, 'MEDICAMENTO_NO_DISPENSABLE']);
    const otra = await nueva();
    await entregada(otra, 1);
    expect(error(await noQuerida(otra, 1))).toEqual([409, 'MEDICAMENTO_YA_ENTREGADO']);
    const borrador = await crearReceta(E.app, 'demo-dos-medicamentos');
    expect(error(await noQuerida(borrador, 1))).toEqual([409, 'CONFLICTO']);
    const manual = await altaManual(E.app);
    expect((await noQuerida(manual, 1)).status).toBe(403);
  });

  it('quién lo quitó o lo marcó sale por su nombre, o por su código si aún no se conoce', async () => {
    const quitado = await nueva([true, false]);
    const marcado = await nueva();
    const olvidar = () => E.h.db.delete(usuario).where(eq(usuario.entraOid, u));
    await olvidar();
    await noQuerida(marcado, 2);
    const nombres = async () => {
      const { correcciones } = (await api(E.app, u, 'GET', `/api/recetas/${quitado}`)).json;
      const deLaRespuesta = (x: { campo: string }) => x.campo === 'lineas[1].enReceta';
      const { noQuerida: marca } = (await evaluar(marcado)).lineas[1]!;
      return [correcciones.find(deLaRespuesta), marca].map((x) => [x.por, x.porNombre]);
    };
    expect(await nombres()).toEqual([
      [u, 'Empleada de prueba'],
      [u, 'Empleada de prueba'],
    ]);
    await olvidar();
    expect(await nombres()).toEqual([
      [u, u],
      [u, u],
    ]);
    // Al volver a guardar una revisión se conoce otra vez.
    await guardar(quitado, responder([true, false]));
    expect((await nombres())[0]).toEqual([u, 'Empleada de prueba']);
  });

  it('un medicamento no querido y otro cerrado sin el resto (specs/033) cierran la receta', async () => {
    const id = await crearReceta(E.app, 'demo-dos-medicamentos');
    await confirmar(E.app, id, (r) => {
      const c = dos([true, true])(r);
      return { ...c, lineas: c.lineas!.map((l) => ({ ...l, cantidadEnvases: 2 })) };
    });
    await noQuerida(id, 2);
    await entregada(id, 1, { cerrarResto: true });
    expect(await estados(id)).toEqual(['DISPENSADA', 'DISPENSADA', 'NO_QUERIDA']);
  });

  it('repetir la petición no añade eventos, y el evento no lleva datos personales', async () => {
    const id = await nueva([true, true], {
      titular: { nombre: 'TUTOR-SECRETO', telefono: '699111222', direccion: null, dni: null },
    });
    for (const v of [true, true, false, false]) expect((await noQuerida(id, 2, v)).status).toBe(200);
    const eventos = await E.h.db
      .select()
      .from(auditEvent)
      .where(eq(auditEvent.entidadId, (await lineaDb(id, 2)).id))
      .orderBy(auditEvent.seq);
    expect(eventos.map((e) => [e.accion, e.actor])).toEqual([
      ['linea_no_querida', u],
      ['linea_no_querida_deshacer', u],
    ]);
    expect(eventos[0]).toMatchObject({
      antes: { estado: 'PENDIENTE' },
      despues: { recetaId: id, orden: 2, estado: 'NO_QUERIDA', pedidosCancelados: 0 },
    });
    expect(JSON.stringify(eventos)).not.toMatch(/SECRETO|699111222/);
  });

  it('marcarlo mientras se entrega el otro también cierra la receta', async () => {
    const id = await nueva();
    const r = await colando(
      () => entregada(id, 1),
      () => noQuerida(id, 2),
    );
    expect(r.json.estadoReceta).toBe('DISPENSADA');
    const otra = await nueva();
    await colando(
      () => noQuerida(otra, 2),
      () => entregada(otra, 1),
    );
    expect((await estados(otra))[0]).toBe('DISPENSADA');
    const misma = await nueva();
    const rechazada = await colando(
      () => noQuerida(misma, 1),
      () => entregar(misma, 1),
    );
    expect(error(rechazada)).toEqual([409, 'MEDICAMENTO_NO_DISPENSABLE']);
    expect(await E.h.db.select().from(dispensacion).where(eq(dispensacion.recetaId, misma))).toEqual([]);
  });

  it('su sustitución deja de contar como pendiente de aprobación', async () => {
    const id = await nueva();
    const [s] = await E.h.db
      .insert(sustitucion)
      .values({
        recetaLineaId: (await lineaDb(id, 2)).id,
        cnPropuesto: '570137',
        equivalencia: {},
        estado: 'PENDIENTE_AUTORIZACION_PREVIA',
        modo: 'PRE',
      })
      .returning();
    const cuenta = async () => {
      const { sustituciones } = (await api(E.app, u, 'GET', '/api/pendientes')).json;
      const inicio = (await api(E.app, u, 'GET', '/api/inicio')).json.sustitucionesPendientes as number;
      expect(inicio).toBe(sustituciones.length);
      return (sustituciones as { id: string }[]).some((x) => x.id === s!.id);
    };
    expect(await cuenta()).toBe(true);
    await noQuerida(id, 2);
    expect(await cuenta()).toBe(false);
    await noQuerida(id, 2, false);
    expect(await cuenta()).toBe(true);
  });
});
