import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { receta } from '@mmx/db';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';

/** La ficha de la receta enmascara el DNI desde la primera dispensación y nunca guarda la máscara (specs/023). */
const DNI = '12345678Z';
let E: Entorno;
let id: string;

const ficha = (u: 'dev-empleado' | 'dev-veterinaria' = 'dev-empleado') =>
  api(E.app, u, 'GET', `/api/recetas/${id}`);
const dispensar = () =>
  api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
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
const guardar = (ruta: 'confirmacion' | 'registro', cuerpo: object) =>
  api(E.app, 'dev-empleado', 'PUT', `/api/recetas/${id}/${ruta}`, cuerpo);
async function dniGuardado() {
  const [r] = await E.h.db.select().from(receta).where(eq(receta.id, id));
  return E.deps.cipher.decrypt((r!.confirmacion as { titular: { dni: string | null } }).titular.dni);
}

beforeAll(async () => {
  E = await entorno();
  id = await crearReceta(E.app);
  // Como si el OCR hubiera leído el DNI: en el campo, en su evidencia, en el borrador y en el texto completo.
  const [r] = await E.h.db.select().from(receta).where(eq(receta.id, id));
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
    .where(eq(receta.id, id));
  await confirmar(E.app, id, (x) => {
    const c = recetaCorrecta('R-DNI')(x);
    return {
      ...c,
      titular: { ...c.titular, nombre: 'Titular de prueba', dni: DNI },
      lineas: c.lineas.map((l) => ({ ...l, cantidadEnvases: 2 })),
    };
  });
  await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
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
  await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
  const resto = await dispensar();
  expect(resto.status).toBe(201);
  for (const x of [...d.json.dispensaciones, ...resto.json.dispensaciones])
    expect(
      (
        await api(E.app, 'dev-empleado', 'POST', `/api/dispensaciones/${x}/anular`, {
          motivo: 'Lote mal capturado al escanear',
        })
      ).status,
    ).toBe(200);
  expect((await ficha()).json.confirmacion.titular.dni).toBe('****4567L');
});
