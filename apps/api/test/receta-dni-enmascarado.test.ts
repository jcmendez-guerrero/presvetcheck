import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditEvent, receta } from '@mmx/db';
import { generarReporteSemanal } from '@mmx/reports';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';

/**
 * La ficha de la receta enmascara el DNI tras dispensar, cuando el registro no está pendiente (specs/038), y nunca
 * guarda la máscara (specs/023).
 */
const DNI = '12345678Z';
let E: Entorno;
let id: string;

const ficha = (u: 'dev-empleado' | 'dev-veterinaria' = 'dev-empleado', de = id) =>
  api(E.app, u, 'GET', `/api/recetas/${de}`);
const dispensar = (recetaId = id) =>
  api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
    conReceta: true,
    recetaId,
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
const guardar = (ruta: 'confirmacion' | 'registro', cuerpo: object, de = id) =>
  api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${de}/${ruta}`, cuerpo);
const evaluar = (de = id) => api(E.app, 'dev-empleado', 'POST', `/api/recetas/${de}/evaluar`, {});
const anular = (dispensacion: string) =>
  api(E.app, 'dev-empleado', 'POST', `/api/dispensaciones/${dispensacion}/anular`, {
    motivo: 'Lote mal capturado al escanear',
  });
async function dniGuardado(de = id) {
  const [r] = await E.h.db.select().from(receta).where(eq(receta.id, de));
  return E.deps.cipher.decrypt((r!.confirmacion as { titular: { dni: string | null } }).titular.dni);
}

/** Receta de dos envases, confirmada y evaluada, como si el OCR hubiera leído el DNI en todas partes. */
async function preparar(numero: string, registroDiferido = false) {
  const nueva = await crearReceta(E.app);
  // En el campo, en su evidencia, en el borrador y en el texto completo.
  const [r] = await E.h.db.select().from(receta).where(eq(receta.id, nueva));
  const ext = JSON.parse(E.deps.cipher.decrypt((r!.extraccion as { cifrado: string }).cifrado)!);
  ext.extraccion.receta.titularDni = {
    valor: DNI,
    confianza: 0.9,
    evidencia: { texto: `DNI: ${DNI}`, pagina: 1, region: null },
    fuente: 'ocr',
  };
  ext.extraccion.ocrTexto = `Titular\n${DNI} (sin letra: 12345678, 12.345.678) DNI12345678Z 12-345-678-Z 1234 5678 Z`;
  ext.borrador.titular.dni = DNI;
  await E.h.db
    .update(receta)
    .set({ extraccion: { cifrado: E.deps.cipher.encrypt(JSON.stringify(ext)) } as never })
    .where(eq(receta.id, nueva));
  await confirmar(E.app, nueva, (x) => {
    const c = recetaCorrecta(numero)(x);
    return {
      ...c,
      registroDiferido,
      titular: { ...c.titular, nombre: 'Titular de prueba', dni: DNI },
      lineas: c.lineas.map((l) => ({ ...l, cantidadEnvases: 2 })),
    };
  });
  await evaluar(nueva);
  return nueva;
}

beforeAll(async () => {
  E = await entorno();
  id = await preparar('R-DNI');
}, 180_000);
afterAll(async () => {
  await E.app.close();
});

it('completo hasta dispensar; después enmascarado para todos, y guardar la máscara no lo borra', async () => {
  const antes = (await ficha()).json;
  expect(antes.confirmacion.titular.dni).toBe(DNI);
  expect(antes.extraccion.receta.titularDni.valor).toBe(DNI);

  const d = await dispensar();
  expect(d.status).toBe(201);
  // Administración no abre recetas (403): solo estos dos roles ven la ficha.
  for (const u of ['dev-empleado', 'dev-veterinaria'] as const) {
    const r = await ficha(u);
    expect(r.status, r.res.body).toBe(200);
    expect(r.json.confirmacion.titular.dni).toBe('****5678Z');
    expect(r.json.extraido.titular.dni).toBe('****5678Z');
    expect(r.res.body).not.toContain('12345678');
    for (const x of ['12.345.678', '12-345-678', '1234 5678']) expect(r.res.body).not.toContain(x);
  }

  // Receta a medias: se puede volver a confirmar y completar con la máscara sin tocar.
  const conf = (await ficha()).json.confirmacion;
  expect((await guardar('confirmacion', conf)).status).toBe(200);
  expect(await dniGuardado()).toBe(DNI);
  expect((await guardar('registro', conf)).status).toBe(200);
  expect(await dniGuardado()).toBe(DNI);

  // Cualquier otra cosa con asteriscos se rechaza y no toca lo guardado.
  const mal = { ...conf, titular: { ...conf.titular, dni: '****9999X' } };
  for (const ruta of ['confirmacion', 'registro'] as const) {
    const r = await guardar(ruta, mal);
    expect([r.status, r.json.error.code]).toEqual([422, 'DNI_INVALIDO']);
  }
  expect(await dniGuardado()).toBe(DNI);

  // Un DNI nuevo, escrito entero, sí lo cambia.
  await guardar('registro', { ...conf, titular: { ...conf.titular, dni: 'X1234567L' } });
  expect(await dniGuardado()).toBe('X1234567L');

  // El resto de la receta se puede dispensar y, aunque se anule todo, el DNI sigue oculto.
  await evaluar();
  const resto = await dispensar();
  expect(resto.status).toBe(201);
  for (const x of [...d.json.dispensaciones, ...resto.json.dispensaciones])
    expect((await anular(x)).status).toBe(200);
  expect((await ficha()).json.confirmacion.titular.dni).toBe('****4567L');
});

it('un DNI escrito en otro campo tampoco sale, y guardar la ficha tapada conserva los textos', async () => {
  const otra = await crearReceta(E.app);
  const [r] = await E.h.db.select().from(receta).where(eq(receta.id, otra));
  const ext = JSON.parse(E.deps.cipher.decrypt((r!.extraccion as { cifrado: string }).cifrado)!);
  ext.borrador.titular.nombre = `Titular DNI ${DNI}`;
  ext.borrador.indicacion = `Otitis, DNI ${DNI}`;
  await E.h.db
    .update(receta)
    .set({ extraccion: { cifrado: E.deps.cipher.encrypt(JSON.stringify(ext)) } as never })
    .where(eq(receta.id, otra));
  const TEXTOS = {
    nombre: `Titular ${DNI}`,
    indicacion: `Otitis (${DNI})`,
    animal: 'Luna 12.345.678',
    linea: `Aplicar a ${DNI}`,
  };
  await confirmar(E.app, otra, (x) => {
    const c = recetaCorrecta('87654321')(x);
    return {
      ...c,
      titular: { ...c.titular, nombre: TEXTOS.nombre, telefono: '+34 699 111 222', dni: DNI },
      indicacion: TEXTOS.indicacion,
      animalIdentificacion: TEXTOS.animal,
      lineas: c.lineas.map((l) => ({
        ...l,
        tiempoEsperaTexto: TEXTOS.linea,
      })),
    };
  });
  await E.h.db.update(receta).set({ primeraDispensacionAt: new Date() }).where(eq(receta.id, otra));

  const leer = () => api(E.app, 'dev-empleado', 'GET', `/api/recetas/${otra}`);
  const f = await leer();
  expect(f.status).toBe(200);
  for (const x of ['12345678', '12.345.678']) expect(f.res.body).not.toContain(x);
  expect(f.json.correcciones.length).toBeGreaterThan(0);
  expect(f.json.primeraDispensacionAt).toEqual(expect.any(String));
  const conf = f.json.confirmacion;
  expect(conf.titular).toMatchObject({
    nombre: 'Titular ****',
    telefono: '+34 699 111 222',
    dni: '****5678Z',
  });
  expect(conf.numero).toBe('87654321');

  const guardada = async () => {
    const [x] = await E.h.db.select().from(receta).where(eq(receta.id, otra));
    const c = x!.confirmacion as {
      titular: { nombre: string };
      indicacion: string;
      animalIdentificacion: string;
      lineas: { tiempoEsperaTexto: string }[];
    };
    return {
      nombre: E.deps.cipher.decrypt(c.titular.nombre),
      indicacion: c.indicacion,
      animal: c.animalIdentificacion,
      linea: c.lineas[0]!.tiempoEsperaTexto,
    };
  };
  const poner = (ruta: string, cuerpo: object) =>
    api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${otra}/${ruta}`, cuerpo);
  for (const ruta of ['confirmacion', 'registro']) {
    expect((await poner(ruta, conf)).status).toBe(200);
    expect(await guardada()).toEqual(TEXTOS);
  }
  // Un texto cambiado sí se guarda.
  await poner('registro', { ...conf, indicacion: 'Otitis' });
  expect(await guardada()).toEqual({ ...TEXTOS, indicacion: 'Otitis' });

  // La evaluación tampoco lo entrega.
  const ev = await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${otra}/evaluar`, {});
  expect(ev.status).toBe(200);
  expect(ev.res.body).not.toContain('12345678');
});

/** La ficha entera se ve sin tapar, para compararla con el original. */
async function seVeCompleto(de: string) {
  for (const u of ['dev-empleado', 'dev-veterinaria'] as const) {
    const { json } = await ficha(u, de);
    expect(json.confirmacion.titular.dni).toBe(DNI);
    expect(json.extraido.titular.dni).toBe(DNI);
    expect(json.extraccion.ocrTexto).toContain(DNI);
  }
}
async function seVeTapado(de: string, mascara = '****5678Z') {
  for (const u of ['dev-empleado', 'dev-veterinaria'] as const) {
    const r = await ficha(u, de);
    expect(r.json.confirmacion.titular.dni).toBe(mascara);
    expect(r.res.body).not.toContain('12345678');
  }
}

it('con el registro pendiente se ve completo; al completarlo se tapa (specs/038)', async () => {
  const p = await preparar('R-PENDIENTE', true);
  const parte = await dispensar(p);
  expect(parte.status).toBe(201);
  await seVeCompleto(p);
  await evaluar(p);
  const resto = await dispensar(p);
  expect(resto.status).toBe(201);
  await seVeCompleto(p);

  // Fuera de la ficha sigue sin salir, aunque el registro esté pendiente.
  const rango = 'desde=2026-10-01&hasta=2026-10-31&incluirPropietario=1';
  for (const url of [
    `/api/registros/salidas?${rango}`,
    `/api/registros/salidas?${rango}&formato=csv`,
    `/api/registros/todas-salidas?${rango}`,
  ]) {
    const { res } = await api(E.app, 'dev-empleado', 'GET', url);
    expect(res.body, url).toContain('****5678Z');
    expect(res.body, url).not.toContain('12345678');
  }
  const semanal = await generarReporteSemanal(
    {
      db: E.h.db,
      cipher: E.deps.cipher,
      rules: E.deps.rules.bundle,
      lotesProximos: null,
      producto_no_valido: [],
    },
    { desde: '2026-10-12', hasta: '2026-10-18' },
    '2026-10-19',
  );
  expect(JSON.stringify(semanal)).toContain('R-PENDIENTE');
  expect(JSON.stringify(semanal)).not.toContain('12345678');
  expect((await evaluar(p)).res.body).not.toContain('12345678');

  const { confirmacion } = (await ficha('dev-empleado', p)).json;
  const conDni = (dni: string) => ({ ...confirmacion, titular: { ...confirmacion.titular, dni } });
  const mal = await guardar('registro', conDni('****9999X'), p);
  expect([mal.status, mal.json.error.code]).toEqual([422, 'DNI_INVALIDO']);
  expect(mal.res.body).not.toContain('12345678');

  // Una ficha que se abrió tapada antes de este cambio conserva el DNI.
  expect((await guardar('registro', conDni('****5678Z'), p)).status).toBe(200);
  expect(await dniGuardado(p)).toBe(DNI);
  await seVeTapado(p);
  for (const x of [...parte.json.dispensaciones, ...resto.json.dispensaciones])
    expect((await anular(x)).status).toBe(200);
  await seVeTapado(p);

  const apuntes = await E.h.db.select().from(auditEvent).where(eq(auditEvent.entidadId, p));
  expect(apuntes.length).toBeGreaterThan(0);
  expect(JSON.stringify(apuntes)).not.toContain('12345678');
});

it('al completar el registro, el DNI corregido se guarda y el que no se toca se conserva', async () => {
  for (const dni of [DNI, 'X1234567L']) {
    const p = await preparar(`R-${dni}`, true);
    await dispensar(p);
    const { confirmacion } = (await ficha('dev-empleado', p)).json;
    const cuerpo = { ...confirmacion, titular: { ...confirmacion.titular, dni } };
    expect((await guardar('registro', cuerpo, p)).status).toBe(200);
    expect(await dniGuardado(p)).toBe(dni);
  }
});

it.each([
  ['dispensada en parte', false],
  ['con toda la entrega anulada', true],
])('%s: un registro cerrado no se reabre y un borrador no cierra el pendiente', async (caso, anulada) => {
  const entregar = async (pendiente: boolean) => {
    const p = await preparar(`R-${caso}-${pendiente}`, pendiente);
    const d = await dispensar(p);
    expect(d.status).toBe(201);
    if (anulada) for (const x of d.json.dispensaciones) expect((await anular(x)).status).toBe(200);
    return { p, conf: (await ficha('dev-empleado', p)).json.confirmacion };
  };
  const cerrado = await entregar(false);
  const reabrir = { ...cerrado.conf, comprobadoConOriginal: true, registroDiferido: true };
  expect((await guardar('confirmacion', reabrir, cerrado.p)).status).toBe(200);
  await seVeTapado(cerrado.p);
  const { registros } = (await api(E.app, 'dev-empleado', 'GET', '/api/pendientes')).json;
  expect(registros.map((x: { id: string }) => x.id)).not.toContain(cerrado.p);

  const { p, conf } = await entregar(true);
  const borrador = { ...conf, comprobadoConOriginal: false, registroDiferido: false };
  expect((await guardar('confirmacion', borrador, p)).status).toBe(200);
  await seVeCompleto(p);
  expect((await guardar('confirmacion', { ...borrador, comprobadoConOriginal: true }, p)).status).toBe(200);
  await seVeTapado(p);
});
