import { http } from 'msw';
import { setupServer } from 'msw/node';
import { ContactosService, SiwebClient } from '@mmx/siweb';
import { SimuladorContactos } from '@mmx/siweb/testing';
import type { AppDeps } from '../src/deps';

const BASE = 'https://siweb.test/api/public/';

/** Conecta la app a un Siweb360 simulado, solo con contactos. */
export function conectarSiweb(deps: AppDeps, o: { activo?: boolean } = {}) {
  const sim = new SimuladorContactos();
  const server = setupServer(
    http.all(`${BASE}contacts`, ({ request }) => sim.responder(request)),
    http.all(`${BASE}contacts/:id`, ({ request }) => sim.responder(request)),
  );
  server.listen({ onUnhandledRequest: 'error' });
  const client = new SiwebClient({
    baseUrl: BASE,
    token: 'tok-test',
    rps: 1000,
    sleep: async () => {},
    random: () => 0,
    baseDelayMs: 1,
  });
  const servicio = (activo: boolean) =>
    new ContactosService(deps.db, client, { activo, pruebaSuperada: async () => true });
  /** Los envíos los lanza la app sin esperar: aquí se cuentan para poder esperarlos. */
  const enCurso = new Set<Promise<unknown>>();
  const vigilado = (activo: boolean) => {
    const s = servicio(activo);
    const despachar = s.despachar.bind(s);
    s.despachar = (n) => {
      const p = despachar(n);
      enCurso.add(p);
      void p.catch(() => {}).finally(() => enCurso.delete(p));
      return p;
    };
    return s;
  };
  const poner = (activo: boolean) => {
    deps.siweb = {
      client,
      resolver: null as never,
      bandeja: null as never,
      catalogo: null as never,
      outbox: null as never,
      stockActual: async () => ({}),
      proveedores: async (limite) =>
        (await client.proveedores(undefined, limite)).map((c) => ({
          id: c.id,
          nombre: c.nombre_empresa ?? '',
        })),
      contactos: vigilado(activo),
    };
  };
  poner(o.activo ?? true);
  return {
    sim,
    server,
    activar: poner,
    async esperar() {
      while (enCurso.size) await Promise.allSettled([...enCurso]);
    },
  };
}
