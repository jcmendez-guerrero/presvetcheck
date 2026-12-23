/**
 * Contactos de Siweb360 en memoria, solo para tests (specs/027). Reproduce lo comprobado en vivo el 22/12/2026: el alta
 * deja el contacto como cliente y `PUT` cambia `tipo_relacion`, pero no `tipos_relacion`. Nunca sale a la red.
 */
type Fila = Record<string, unknown> & { id: number };
export type FalloSimulado = Response | 'red' | (() => Response | Promise<Response>);

/** Siweb360 devuelve estos campos aunque estén vacíos. */
const VACIO = {
  telefono_principal: null,
  email_general: null,
  cif: null,
  direccion: null,
  ciudad: null,
  provincia: null,
  codigo_postal: null,
  notas: null,
  archived_at: null,
};

const CAMPO: Record<string, string> = {
  nombre: 'nombre_empresa',
  email: 'email_general',
  telefono: 'telefono_principal',
  cp: 'codigo_postal',
  tipo: 'tipo_relacion',
};

export class SimuladorContactos {
  readonly contactos = new Map<number, Fila>();
  readonly peticiones: { metodo: string; id: number | null; cuerpo: Record<string, unknown> | null }[] = [];
  /** Campos que la respuesta deja de traer. */
  ocultos: string[] = [];
  private siguiente = 500;
  private readonly fallos: { metodo: string; fallo: FalloSimulado }[] = [];

  /** La próxima petición de ese método falla. `aplicar` del simulador no se ejecuta: usa una función para lo contrario. */
  fallar(metodo: string, fallo: FalloSimulado) {
    this.fallos.push({ metodo, fallo });
  }
  anadir(datos: Record<string, unknown>): Fila {
    const f = {
      id: ++this.siguiente,
      tipo_relacion: 'Proveedor',
      ...VACIO,
      ...datos,
    } as Fila;
    this.contactos.set(f.id, f);
    return f;
  }
  escrituras(metodo?: string) {
    return this.peticiones.filter((p) => (metodo ? p.metodo === metodo : p.metodo !== 'GET'));
  }
  vaciar() {
    this.contactos.clear();
    this.peticiones.length = 0;
    this.fallos.length = 0;
    this.ocultos = [];
  }

  async responder(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const id = Number(/contacts\/(\d+)$/.exec(url.pathname)?.[1]) || null;
    const metodo = request.method;
    const cuerpo = metodo === 'GET' ? null : ((await request.json()) as Record<string, unknown>);
    this.peticiones.push({ metodo, id, cuerpo });
    const i = this.fallos.findIndex((f) => f.metodo === metodo);
    if (i >= 0) {
      const [f] = this.fallos.splice(i, 1);
      if (f!.fallo === 'red') return Response.error();
      return typeof f!.fallo === 'function' ? f!.fallo() : f!.fallo;
    }
    return this.aplicar(metodo, id, cuerpo, url);
  }

  aplicar(metodo: string, id: number | null, cuerpo: Record<string, unknown> | null, url?: URL): Response {
    const ok = (data: unknown, extra = {}) => Response.json({ success: true, data, ...extra });
    if (metodo === 'POST') {
      const c = this.anadir({ ...traducir(cuerpo!), tipo_relacion: 'Cliente', tipos_relacion: ['Cliente'] });
      return ok({ id: c.id });
    }
    if (id !== null) {
      const c = this.contactos.get(id);
      if (!c) return Response.json({ success: false, error: 'No encontrado' }, { status: 404 });
      if (metodo === 'PUT') {
        Object.assign(c, traducir(cuerpo!));
        return ok({ id });
      }
      return ok(this.visible(c));
    }
    const q = (url?.searchParams.get('search') ?? '').toLowerCase();
    const tipo = url?.searchParams.get('tipo');
    const todos = [...this.contactos.values()].filter(
      (c) =>
        (!tipo || c.tipo_relacion === tipo) &&
        [c.nombre_empresa, c.email_general].some((v) =>
          String(v ?? '')
            .toLowerCase()
            .includes(q),
        ),
    );
    const limite = Number(url?.searchParams.get('limit') ?? 50);
    return ok(
      todos.slice(0, limite).map((c) => this.visible(c)),
      { total: todos.length },
    );
  }

  private visible(c: Fila) {
    // Siweb360 devuelve también datos bancarios: la app no debe guardarlos.
    const todo = { ...c, iban: 'ES0000000000000000000000', banco: 'Banco de Prueba' };
    return Object.fromEntries(Object.entries(todo).filter(([k]) => !this.ocultos.includes(k)));
  }
}

const traducir = (b: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(b).map(([k, v]) => [CAMPO[k] ?? k, v]));
