import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { CimavetClient, verificarEnVivo } from '@mmx/cimavet';
import { cimavetMedicamento, cimavetPresentacion } from '@mmx/db';
import { LIMITE_VERIFICACION_MS } from '../src/servicios/medicamentos';
import { api, confirmar, crearReceta, entorno, recetaCorrecta, type Entorno } from './entorno';

let E: Entorno;
let servidor: Server;
let contesta = false;
let peticiones = 0;
let meds: { cn: string; nregistro: string }[];

beforeAll(async () => {
  // Acepta conexiones; sin `contesta` nunca responde, y con él tarda 1,1 s por petición.
  servidor = createServer((req, res) => {
    peticiones++;
    if (!contesta) return;
    const u = new URL(req.url!, 'http://x');
    const m = meds.find((x) => x.nregistro === u.searchParams.get('nregistro'));
    setTimeout(() => {
      if (!m) return void res.writeHead(404).end();
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          nregistro: m.nregistro,
          nombre: `PRUEBA ${m.nregistro}`,
          psum: false,
          notas: true,
          presentaciones: [{ cn: m.cn, nombre: `PRUEBA ${m.cn}` }],
        }),
      );
    }, 1_100);
  });
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
  E = await entorno();
  const filas = await E.h.db
    .selectDistinctOn([cimavetPresentacion.nregistro], {
      cn: cimavetPresentacion.cn,
      nregistro: cimavetPresentacion.nregistro,
    })
    .from(cimavetPresentacion)
    .orderBy(cimavetPresentacion.nregistro);
  meds = filas.slice(0, 3);
  expect(meds).toHaveLength(3);
  // El último tiene la caché más antigua: es la fecha que se debe mostrar.
  await E.h.db
    .update(cimavetMedicamento)
    .set({ fetchedAt: new Date('2026-10-10T06:00:00Z') })
    .where(eq(cimavetMedicamento.nregistro, meds[2]!.nregistro));
  // Con los 10 s y reintentos por defecto: el límite total debe cumplirse igualmente.
  const client = new CimavetClient({
    baseUrl: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/`,
  });
  E.deps.verificarEnVivo = (nregistro, limite) =>
    verificarEnVivo({ client, repo: E.deps.cimavet }, nregistro, 24, limite);
}, 180_000);

afterAll(async () => {
  servidor.closeAllConnections();
  await new Promise((ok) => servidor.close(ok));
  await E.app.close();
});

async function evaluarVarios() {
  const id = await crearReceta(E.app);
  await confirmar(E.app, id, (r) => {
    const c = recetaCorrecta()(r);
    return { ...c, lineas: meds.map((m, i) => ({ ...c.lineas![0]!, ...m, orden: i + 1 })) };
  });
  peticiones = 0;
  const t = performance.now();
  const r = await api(E.app, 'dev-empleado', 'POST', `/api/recetas/${id}/evaluar`, {});
  const ms = performance.now() - t;
  expect(r.status).toBe(200);
  expect(r.json.lineas).toHaveLength(3);
  const aviso = r.json.incidenciasReceta.find((i: { code: string }) => i.code === 'CIMAVET_NO_DISPONIBLE');
  return { ms, aviso };
}

describe('verificación en vivo de una receta con varios medicamentos (SPEC §4.2.4)', () => {
  it('CIMAVet nunca responde: un único límite y la fecha de la caché más antigua', async () => {
    const { ms, aviso } = await evaluarVarios();
    expect(peticiones).toBe(3);
    expect(ms).toBeGreaterThanOrEqual(LIMITE_VERIFICACION_MS - 100);
    // Margen para la base de datos; sin límite serían más de 40 s.
    expect(ms).toBeLessThan(LIMITE_VERIFICACION_MS + 3_000);
    expect(aviso?.params.fecha).toBe('10/10/2026');
  });

  it('con el límite ya vencido no consulta CIMAVet y devuelve la fecha de la caché', async () => {
    peticiones = 0;
    const r = await E.deps.verificarEnVivo!(meds[2]!.nregistro, AbortSignal.abort());
    expect(r.cacheDesde).toEqual(new Date('2026-10-10T06:00:00Z'));
    expect(peticiones).toBe(0);
  });

  it('CIMAVet tarda 1,1 s por petición: se verifican todos dentro del límite, sin aviso', async () => {
    contesta = true;
    const { aviso } = await evaluarVarios();
    expect(aviso).toBeUndefined();
    for (const m of meds) expect((await E.deps.cimavet.medicamento(m.nregistro))?.psum).toBe(false);
  });

  it('CIMAVet nunca responde: dispensar con forzado (dos evaluaciones) espera un solo límite', async () => {
    contesta = false;
    await E.h.db
      .update(cimavetMedicamento)
      .set({ psum: null })
      .where(eq(cimavetMedicamento.nregistro, '1868 ESP'));
    const id = await crearReceta(E.app);
    await confirmar(E.app, id, (r) => ({
      ...recetaCorrecta()(r),
      veterinario: { ...r.veterinario!, numColegiado: null },
    }));
    const t = performance.now();
    const r = await api(E.app, 'dev-empleado', 'POST', '/api/dispensaciones', {
      conReceta: true,
      recetaId: id,
      lineaOrden: 1,
      cn: '570016',
      envases: [
        {
          lote: 'CLV-2611',
          caducidad: '2026-11-30',
          unidades: 1,
          metodoCaptura: 'camara',
          cnEscaneado: '570016',
        },
      ],
      forzado: {
        codigos: ['VETERINARIO_COLEGIADO_FALTA'],
        motivo: 'El veterinario lo confirma por teléfono',
        aceptaRiesgos: true,
      },
    });
    const ms = performance.now() - t;
    expect(r.status).toBe(201);
    expect(r.json.forzado).toEqual(['VETERINARIO_COLEGIADO_FALTA']);
    expect(ms).toBeGreaterThanOrEqual(LIMITE_VERIFICACION_MS - 100);
    // Con un límite por evaluación serían al menos dos.
    expect(ms).toBeLessThan(LIMITE_VERIFICACION_MS * 2 - 500);
  });
});
