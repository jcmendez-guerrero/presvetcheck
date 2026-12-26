import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import './estilos.css';
import { ProveedorAuth } from './lib/auth';
import { Layout } from './componentes/layout';
import { Inicio } from './paginas/inicio';
import { NuevaReceta } from './paginas/nueva-receta';
import { AltaManual } from './paginas/alta-manual';
import { Revision } from './paginas/revision';
import { Registro } from './paginas/registro';
import { Resultado } from './paginas/resultado';
import { Dispensacion } from './paginas/dispensacion';
import { Sustitucion } from './paginas/sustitucion';
import { Venta } from './paginas/venta';
import { RecepcionDetalle, Recepciones } from './paginas/recepciones';
import { leerFiltros, type FiltrosRecepciones } from './lib/recepciones-filtros';
import { PaginaPendientes } from './paginas/pendientes';
import { Contactos } from './paginas/contactos';
import { Registros } from './paginas/registros';
import { Admin } from './paginas/admin';
import { PaginaMovil } from './paginas/movil';
import { Ayuda } from './paginas/ayuda';
import { AsistenteHistorico } from './paginas/asistente-historico';
import { Vademecum } from './paginas/vademecum';
import { NuevaRetirada, Retiradas } from './paginas/retiradas';
import { RetiradaAlbaran } from './paginas/retirada-albaran';
import { Trazabilidad } from './paginas/trazabilidad';
import { Analisis } from './paginas/analisis';
import { InformeAnual } from './paginas/informe-anual';
import { leerAnalisis } from './lib/analisis';
import { hoyIso } from './lib/textos';

const raiz = createRootRoute({ component: Layout });
const r0 = createRoute({ getParentRoute: () => raiz, path: '/', component: Inicio });
const r1 = createRoute({ getParentRoute: () => raiz, path: '/recetas/nueva', component: NuevaReceta });
const rAltaManual = createRoute({
  getParentRoute: () => raiz,
  path: '/recetas/manual/nueva',
  component: AltaManual,
});
const r2 = createRoute({
  getParentRoute: () => raiz,
  path: '/recetas/$id/revision',
  component: Revision,
  staticData: { anchoCompleto: true },
});
const rRegistro = createRoute({
  getParentRoute: () => raiz,
  path: '/recetas/$id/registro',
  component: Registro,
  staticData: { anchoCompleto: true },
});
const r3 = createRoute({
  getParentRoute: () => raiz,
  path: '/recetas/$id/resultado',
  component: Resultado,
  staticData: { anchoCompleto: true },
  // Avisos sobre el veterinario al guardar la revisión (specs/027): solo códigos, sin datos.
  validateSearch: (s: Record<string, unknown>): { avisos?: string } =>
    typeof s.avisos === 'string' ? { avisos: s.avisos } : {},
});
const r4 = createRoute({
  getParentRoute: () => raiz,
  path: '/sustituciones/$id',
  component: Sustitucion,
  staticData: { anchoCompleto: true },
});
const r5 = createRoute({
  getParentRoute: () => raiz,
  path: '/recepciones',
  component: Recepciones,
  // `albaran`: id de un albarán ya leído (llegado del móvil) que se abre en la nueva recepción.
  // El resto son los filtros, el orden y la página de la tabla (specs/014).
  validateSearch: (s: Record<string, unknown>): { albaran?: string } & FiltrosRecepciones => ({
    ...(typeof s.albaran === 'string' && /^[0-9a-f-]{36}$/i.test(s.albaran) ? { albaran: s.albaran } : {}),
    ...leerFiltros(s),
  }),
});
// Documento al lado de los datos: ocupa todo el ancho de la ventana para poder leerlo.
const r6 = createRoute({
  getParentRoute: () => raiz,
  path: '/recepciones/$id',
  component: RecepcionDetalle,
  staticData: { anchoCompleto: true },
});
const r7 = createRoute({ getParentRoute: () => raiz, path: '/pendientes', component: PaginaPendientes });
const rContactos = createRoute({ getParentRoute: () => raiz, path: '/contactos', component: Contactos });
const r8 = createRoute({ getParentRoute: () => raiz, path: '/registros', component: Registros });
const r9 = createRoute({ getParentRoute: () => raiz, path: '/admin', component: Admin });
const rAyuda = createRoute({ getParentRoute: () => raiz, path: '/ayuda', component: Ayuda });
const rAsistente = createRoute({
  getParentRoute: () => raiz,
  path: '/asistente/historico',
  component: AsistenteHistorico,
});
const rDisp = createRoute({
  getParentRoute: () => raiz,
  path: '/recetas/$id/dispensar/$linea',
  component: Dispensacion,
  staticData: { anchoCompleto: true },
  validateSearch: (
    s: Record<string, unknown>,
  ): { pendientes?: string; forzado?: string; sustitucion?: string; sinFraccion?: string } => ({
    ...(typeof s.pendientes === 'string' ? { pendientes: s.pendientes } : {}),
    ...(s.forzado ? { forzado: String(s.forzado) } : {}),
    ...(typeof s.sustitucion === 'string' ? { sustitucion: s.sustitucion } : {}),
    // El propietario no quiso la fracción (specs/031): aquí tampoco se propone.
    ...(s.sinFraccion ? { sinFraccion: '1' } : {}),
  }),
});
const rVenta = createRoute({
  getParentRoute: () => raiz,
  path: '/venta',
  component: Venta,
  validateSearch: (s: Record<string, unknown>) => ({
    canal: s.canal === 'online' ? ('online' as const) : ('presencial' as const),
  }),
});
const rVademecum = createRoute({
  getParentRoute: () => raiz,
  path: '/vademecum',
  component: Vademecum,
});
// Retiradas de medicamentos con albarán (specs/018). `original=1`: la apertura que sigue a confirmar (sin «Copia»).
const rRetiradas = createRoute({ getParentRoute: () => raiz, path: '/retiradas', component: Retiradas });
const rRetiradaNueva = createRoute({
  getParentRoute: () => raiz,
  path: '/retiradas/nueva',
  component: NuevaRetirada,
});
const rRetirada = createRoute({
  getParentRoute: () => raiz,
  path: '/retiradas/$id',
  component: RetiradaAlbaran,
  validateSearch: (s: Record<string, unknown>): { original?: '1' } =>
    String(s.original) === '1' ? { original: '1' } : {},
});
// Trazabilidad por lote (specs/022): sin `cn`, el buscador; sin `lote`, todo el medicamento.
const rTrazabilidad = createRoute({
  getParentRoute: () => raiz,
  path: '/trazabilidad',
  component: Trazabilidad,
  // El router convierte en número un lote solo de cifras.
  validateSearch: (s: Record<string, unknown>): { cn?: string; lote?: string } => {
    const cn = String(s.cn ?? '');
    const lote = String(s.lote ?? '').trim();
    return /^\d{6,7}$/.test(cn) ? { cn, ...(lote ? { lote } : {}) } : {};
  },
});
// Panel de análisis (specs/026): periodo y filtros en la dirección, solo con claves, nunca nombres.
const rAnalisis = createRoute({
  getParentRoute: () => raiz,
  path: '/analisis',
  component: Analisis,
  staticData: { anchoCompleto: true },
  validateSearch: (s: Record<string, unknown>) => leerAnalisis(s, hoyIso()),
});
// Informe anual de existencias (specs/030): sin `anio`, el que toque preparar.
const rInformeAnual = createRoute({
  getParentRoute: () => raiz,
  path: '/informe-anual',
  component: InformeAnual,
  validateSearch: (s: Record<string, unknown>): { anio?: number; version?: number } =>
    /^[1-9]\d{3}$/.test(String(s.anio ?? ''))
      ? {
          anio: Number(s.anio),
          ...(/^[1-9]\d{0,3}$/.test(String(s.version ?? '')) ? { version: Number(s.version) } : {}),
        }
      : {},
});
const rutas = [
  r0,
  r1,
  rAltaManual,
  r2,
  rRegistro,
  r3,
  r4,
  r5,
  r6,
  r7,
  rContactos,
  r8,
  r9,
  rDisp,
  rVenta,
  rAyuda,
  rAsistente,
  rVademecum,
  rRetiradas,
  rRetiradaNueva,
  rRetirada,
  rTrazabilidad,
  rAnalisis,
  rInformeAnual,
];
const router = createRouter({ routeTree: raiz.addChildren(rutas) });
declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    /** La página usa todo el ancho de la ventana (no el máximo de lectura). */
    anchoCompleto?: boolean;
  }
  interface Register {
    router: typeof router;
  }
}

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 10_000 } } });
// El móvil emparejado (QR del PC) no inicia sesión: página propia, sin router ni autenticación.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {location.pathname.startsWith('/movil') ? (
      <PaginaMovil />
    ) : (
      <QueryClientProvider client={qc}>
        <ProveedorAuth>
          <RouterProvider router={router} />
        </ProveedorAuth>
      </QueryClientProvider>
    )}
  </StrictMode>,
);
