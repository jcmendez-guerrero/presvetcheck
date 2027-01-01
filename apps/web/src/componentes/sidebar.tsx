import { useEffect, useRef, type ComponentType } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  Clock,
  FileText,
  Globe,
  HelpCircle,
  Home,
  MessageSquare,
  Package,
  PackageMinus,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Search,
  Settings,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useFocusTrap } from '../lib/a11y';
import { pantallaActiva } from '../lib/analisis';
import { USUARIOS_DEV, useAuth } from '../lib/auth';
import { SelectorTema, type PropsTema } from './topbar';

export type ItemNavegacion =
  | {
      id: string;
      texto: string;
      a: '/venta';
      busqueda: { canal: 'presencial' | 'online' };
      icono: ComponentType<{ className?: string }>;
      roles?: string[];
      exacto?: boolean;
    }
  | {
      id: string;
      texto: string;
      a: string;
      busqueda?: never;
      icono: ComponentType<{ className?: string }>;
      roles?: string[];
      exacto?: boolean;
    };

export interface SeccionNavegacion {
  id: string;
  titulo: string;
  items: ItemNavegacion[];
}

export const SECCIONES_NAVEGACION: SeccionNavegacion[] = [
  {
    id: 'dispensacion',
    titulo: 'Dispensación / Recetas',
    items: [
      { id: 'inicio', texto: 'Inicio', a: '/', icono: Home, exacto: true },
      {
        id: 'nueva-receta',
        texto: 'Nueva Receta',
        a: '/recetas/nueva',
        icono: FileText,
        roles: ['empleado', 'veterinaria_responsable'],
      },
      {
        id: 'venta-mostrador',
        texto: 'Venta Mostrador',
        a: '/venta',
        busqueda: { canal: 'presencial' },
        icono: ShoppingBag,
        roles: ['empleado', 'veterinaria_responsable'],
      },
      {
        id: 'pedido-online',
        texto: 'Pedido Online',
        a: '/venta',
        busqueda: { canal: 'online' },
        icono: Globe,
        roles: ['empleado', 'veterinaria_responsable'],
      },
    ],
  },
  {
    id: 'operaciones',
    titulo: 'Operaciones / Recepción y Stock',
    items: [
      {
        id: 'recepciones',
        texto: 'Recepciones',
        a: '/recepciones',
        icono: Package,
        roles: ['empleado', 'veterinaria_responsable'],
      },
      {
        id: 'retiradas',
        texto: 'Retiradas',
        a: '/retiradas',
        icono: PackageMinus,
        roles: ['empleado', 'veterinaria_responsable', 'admin'],
      },
      {
        id: 'pendientes',
        texto: 'Pendientes',
        a: '/pendientes',
        icono: Clock,
        roles: ['empleado', 'veterinaria_responsable'],
      },
    ],
  },
  {
    id: 'registros',
    titulo: 'Registros y Consultas',
    items: [
      {
        id: 'registros',
        texto: 'Libros y Registros',
        a: '/registros',
        icono: BookOpen,
        roles: ['empleado', 'veterinaria_responsable', 'admin'],
      },
      {
        id: 'trazabilidad',
        texto: 'Trazabilidad',
        a: '/trazabilidad',
        icono: Route,
        roles: ['empleado', 'veterinaria_responsable', 'admin'],
      },
      {
        id: 'informe-anual',
        texto: 'Informe anual',
        a: '/informe-anual',
        icono: ClipboardList,
        roles: ['veterinaria_responsable', 'admin'],
      },
      {
        id: 'analisis',
        texto: 'Análisis',
        a: '/analisis',
        icono: BarChart3,
        roles: ['veterinaria_responsable', 'admin'],
      },
      {
        id: 'vademecum',
        texto: 'Vademécum',
        a: '/vademecum',
        icono: Search,
        roles: ['empleado', 'veterinaria_responsable', 'admin'],
      },
      {
        id: 'asistente-historico',
        texto: 'Histórico Asistente',
        a: '/asistente/historico',
        icono: MessageSquare,
        roles: ['empleado', 'veterinaria_responsable', 'admin'],
      },
    ],
  },
  {
    id: 'sistema',
    titulo: 'Sistema / Administración',
    items: [
      {
        id: 'admin',
        texto: 'Administración',
        a: '/admin',
        icono: Settings,
        roles: ['admin'],
      },
      {
        id: 'ayuda',
        texto: 'Ayuda',
        a: '/ayuda',
        icono: HelpCircle,
      },
    ],
  },
];

interface PropsLista {
  plegado?: boolean;
  /** Se llama al elegir una opción (el cajón se cierra). */
  alElegir?: () => void;
  Rotulo: 'h2' | 'h3';
}

/** Grupos y opciones permitidas. La comparten el menú fijo (desplegado o plegado) y el cajón de pantallas pequeñas. */
function ListaNavegacion({ plegado = false, alElegir, Rotulo }: PropsLista) {
  const { tiene, config } = useAuth();
  const secciones = SECCIONES_NAVEGACION.map((s) => ({
    ...s,
    items: s.items.filter((item) => (!item.roles || tiene(...item.roles)) && pantallaActiva(item.id, config)),
  })).filter((s) => s.items.length > 0);

  return secciones.map((seccion, i) => (
    <div key={seccion.id} className="space-y-1">
      {plegado && i > 0 && <hr data-separador aria-hidden className="mx-2 mb-2 border-borde" />}
      <Rotulo
        className={
          plegado
            ? 'sr-only'
            : 'px-3 pb-1 font-sans text-xs font-bold uppercase tracking-wider text-texto-atenuado'
        }
      >
        {seccion.titulo}
      </Rotulo>
      {seccion.items.map((item) => {
        const Icono = item.icono;
        const props = {
          ...(alElegir ? { onClick: alElegir } : {}),
          activeOptions: { exact: item.exacto ?? false },
          className: `group relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-texto-atenuado transition-colors hover:bg-fondo hover:text-marca [&.active]:bg-secundario [&.active]:font-bold [&.active]:text-marca [&.active]:shadow-[inset_3px_0_0_var(--color-marca)] ${
            plegado ? 'w-12 justify-center' : ''
          }`,
          activeProps: { 'aria-current': 'page' as const, className: 'active' },
        };
        const contenido = (
          <>
            <Icono className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className={plegado ? ETIQUETA_EMERGENTE : 'truncate'}>{item.texto}</span>
          </>
        );
        return item.busqueda ? (
          <Link key={item.id} to="/venta" search={item.busqueda} {...props}>
            {contenido}
          </Link>
        ) : (
          <Link key={item.id} to={item.a} {...props}>
            {contenido}
          </Link>
        );
      })}
    </div>
  ));
}

/**
 * Con el menú plegado, el texto de la opción sale al lado de su icono. Va en posición fija para que no lo recorte la
 * zona desplazable; la altura (--y) la mide `useEtiquetas`. El ::before une icono y etiqueta para poder pasar el ratón.
 */
const ETIQUETA_EMERGENTE =
  "pointer-events-none fixed left-[72px] top-(--y) z-10 -translate-y-1/2 whitespace-nowrap rounded-lg bg-texto px-3 py-2 text-sm font-semibold text-superficie opacity-0 shadow-lg before:absolute before:inset-y-0 before:-left-3 before:w-3 before:content-[''] group-hover:pointer-events-auto group-hover:opacity-100 group-focus-visible:pointer-events-auto group-focus-visible:opacity-100 group-data-oculta:pointer-events-none! group-data-oculta:opacity-0!";

/** Coloca la etiqueta de la opción señalada o enfocada; Escape la oculta sin mover el foco (WCAG 1.4.13). */
function useEtiquetas(plegado: boolean) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const n = nav.current;
    if (!plegado || !n) return;
    const mostrar = (e: { target: EventTarget | null }) => {
      const enlace = (e.target as Element | null)?.closest('a');
      n.querySelectorAll('[data-oculta]').forEach((a) => a !== enlace && a.removeAttribute('data-oculta'));
      if (!enlace) return;
      const r = enlace.getBoundingClientRect();
      enlace.style.setProperty('--y', `${r.top + r.height / 2}px`);
    };
    const senaladas = () => n.querySelectorAll('a:hover, a:focus-visible');
    const recolocar = () => senaladas().forEach((a) => mostrar({ target: a }));
    const ocultar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') senaladas().forEach((a) => a.setAttribute('data-oculta', ''));
    };
    recolocar(); // Al plegar con el ratón, el foco puede estar ya en una opción.
    n.addEventListener('mouseover', mostrar);
    n.addEventListener('focusin', mostrar);
    n.addEventListener('scroll', recolocar);
    document.addEventListener('keydown', ocultar);
    return () => {
      n.removeEventListener('mouseover', mostrar);
      n.removeEventListener('focusin', mostrar);
      n.removeEventListener('scroll', recolocar);
      document.removeEventListener('keydown', ocultar);
    };
  }, [plegado]);
  return nav;
}

/** Pantallas de la barra del teléfono, por orden de uso: se enseñan las cinco primeras que permite el rol. */
const BARRA = [
  ['inicio', 'Inicio'],
  ['nueva-receta', 'Receta'],
  ['venta-mostrador', 'Venta'],
  ['recepciones', 'Recepción'],
  ['pendientes', 'Pendientes'],
  ['registros', 'Registros'],
  ['retiradas', 'Retiradas'],
  ['trazabilidad', 'Lotes'],
  ['admin', 'Ajustes'],
] as const;

/** Barra de navegación al pie, al alcance del pulgar. Solo en el teléfono en vertical; el resto está en el menú. */
export function BarraMovil() {
  const { tiene } = useAuth();
  const todas = SECCIONES_NAVEGACION.flatMap((s) => s.items);
  const visibles = BARRA.flatMap(([id, corto]) => {
    const item = todas.find((i) => i.id === id);
    return item && (!item.roles || tiene(...item.roles)) ? [{ ...item, corto }] : [];
  }).slice(0, 5);
  return (
    <nav
      aria-label="Accesos principales"
      className="fixed inset-x-0 bottom-0 z-30 hidden h-(--altura-barra) border-t border-borde bg-menu pb-[env(safe-area-inset-bottom)] telefono:flex print:hidden"
    >
      {visibles.map(({ id, a, corto, busqueda, exacto, icono: Icono }) => (
        <Link
          key={id}
          to={a}
          {...(busqueda ? { search: busqueda } : {})}
          activeOptions={{ exact: exacto ?? false }}
          activeProps={{ 'aria-current': 'page', className: 'active' }}
          className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium text-texto-atenuado [&.active]:font-bold [&.active]:text-marca [&.active]:shadow-[inset_0_3px_0_var(--color-marca)]"
        >
          <Icono aria-hidden className="h-5 w-5" />
          {corto}
        </Link>
      ))}
    </nav>
  );
}

interface PropsSidebar extends PropsTema {
  abiertoMovil: boolean;
  alCerrarMovil: () => void;
  plegado: boolean;
  alCambiarPlegado: (plegado: boolean) => void;
}

export function Sidebar({
  abiertoMovil,
  alCerrarMovil,
  plegado,
  alCambiarPlegado,
  tema,
  alCambiarTema,
}: PropsSidebar) {
  const { config, usuario, cambiarUsuarioDev } = useAuth();
  const navigate = useNavigate();
  const cajonRef = useRef<HTMLDivElement>(null);
  const nav = useEtiquetas(plegado);
  const IconoPlegar = plegado ? PanelLeftOpen : PanelLeftClose;
  const textoPlegar = plegado ? 'Desplegar menú' : 'Plegar menú';

  useFocusTrap(cajonRef, abiertoMovil, alCerrarMovil);

  return (
    <>
      {/* 1. Barra lateral fija en escritorio (>= 1024px). Sin transform ni backdrop-filter: descolocarían las etiquetas. */}
      <aside
        className={`sticky top-0 z-40 order-1 hidden h-screen shrink-0 flex-col border-r border-borde bg-menu transition-[width] duration-200 lg:flex ${
          plegado ? 'w-[72px]' : 'w-64'
        }`}
        aria-label="Barra lateral de navegación"
      >
        {/* Cabecera institucional con espacio normativo garantizado */}
        <div
          className={`flex shrink-0 border-b border-borde ${
            plegado ? 'flex-col items-center gap-1 py-2' : 'items-start justify-between py-3 pl-4 pr-2'
          }`}
        >
          <div className="min-w-0">
            <div
              role="button"
              tabIndex={0}
              onClick={() => void navigate({ to: '/' })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  void navigate({ to: '/' });
                }
              }}
              className={`flex cursor-pointer items-center rounded-lg transition-opacity hover:opacity-90 ${
                plegado ? 'h-11 w-11 justify-center' : 'logo-clearspace -m-2'
              }`}
              aria-label="Mundo Mascotix · Inicio"
            >
              {plegado ? (
                <img src="/favicon.png" alt="Mundo Mascotix" className="h-8 w-8" />
              ) : (
                <img
                  src="/logo-horizontal.png"
                  alt="Mundo Mascotix"
                  className="h-8 w-auto object-contain dark:invert dark:hue-rotate-180"
                />
              )}
            </div>
            {!plegado && (
              <div className="px-1 pt-1">
                <p className="whitespace-nowrap font-titulo text-sm font-bold tracking-tight text-marca">
                  Medicamentos Veterinarios
                </p>
                <p className="text-xs font-semibold tracking-wider text-texto-atenuado">M.V./I-192/M</p>
              </div>
            )}
          </div>
          <button
            type="button"
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-texto-atenuado hover:bg-fondo hover:text-marca"
            aria-label={textoPlegar}
            title={textoPlegar}
            aria-expanded={!plegado}
            aria-controls="navegacion-principal"
            // El ratón no quita el foco al campo de escaneo ni al que se esté rellenando.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => alCambiarPlegado(!plegado)}
          >
            <IconoPlegar aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <nav
          ref={nav}
          id="navegacion-principal"
          className={`flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 ${plegado ? 'space-y-2' : 'space-y-5'}`}
          aria-label="Navegación principal"
        >
          <ListaNavegacion plegado={plegado} Rotulo="h2" />
        </nav>
      </aside>

      {/* 2. Cajón modal responsive para dispositivos móviles y tabletas (< 1024px) */}
      {abiertoMovil && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menú de navegación principal"
          className="fixed inset-0 z-50 flex justify-start bg-black/60 lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) alCerrarMovil();
          }}
        >
          <div
            ref={cajonRef}
            className="flex h-full w-4/5 max-w-sm flex-col overflow-y-auto bg-menu p-5 text-texto shadow-2xl"
          >
            {/* Cabecera del drawer con botón de cierre accesible */}
            <div className="flex shrink-0 items-center justify-between border-b border-borde pb-4">
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  void navigate({ to: '/' });
                  alCerrarMovil();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void navigate({ to: '/' });
                    alCerrarMovil();
                  }
                }}
                className="flex min-h-11 cursor-pointer items-center gap-2"
              >
                <img src="/favicon.png" alt="Mascotix" className="h-7 w-7" />
                <span className="font-titulo text-base font-bold text-marca">Mundo Mascotix</span>
              </div>
              <button
                type="button"
                className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-texto-atenuado hover:bg-fondo"
                onClick={alCerrarMovil}
                aria-label="Cerrar menú"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Navegación por secciones dentro del drawer móvil */}
            <nav className="mt-4 flex flex-1 flex-col gap-5" aria-label="Navegación móvil">
              <ListaNavegacion alElegir={alCerrarMovil} Rotulo="h3" />
            </nav>

            <div className="mt-6 flex shrink-0 items-center justify-between border-t border-borde pt-4 sm:hidden">
              <span className="text-sm font-medium text-texto-atenuado">Tema</span>
              <SelectorTema tema={tema} alCambiarTema={alCambiarTema} />
            </div>

            {/* Selector de desarrollo en móvil */}
            {config?.authMode === 'dev' && (
              <label className="mt-6 flex shrink-0 flex-col gap-2 border-t border-borde pt-4">
                <span className="text-xs font-bold uppercase tracking-wider text-texto-atenuado">
                  Usuario de prueba
                </span>
                <select
                  className="min-h-11 rounded-lg border border-borde-campo bg-superficie px-3 font-semibold text-texto"
                  value={usuario?.id ?? ''}
                  onChange={(e) => cambiarUsuarioDev(e.target.value)}
                >
                  {USUARIOS_DEV.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.etiqueta}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
      )}
    </>
  );
}
