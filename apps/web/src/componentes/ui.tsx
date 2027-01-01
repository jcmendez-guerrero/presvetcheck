import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { CircleAlert, CircleCheck, Info as IconoInfo, Loader2, TriangleAlert } from 'lucide-react';
import { useFocusTrap } from '../lib/a11y';
import type { Orden } from '../lib/registros-tabla';

/**
 * Fila de las tablas de consulta (specs/025). Los tres fondos son opacos: una celda fija los hereda y no transparenta.
 * Casi no se distinguen entre sí, así que la fila activa lleva además una línea de marca, puesta en las celdas porque
 * la celda fija se pinta por encima de la fila. Los colores forzados del sistema quitan fondo y sombra: ahí, contorno.
 */
export const FILA_TABLA =
  'group bg-superficie even:bg-fondo hover:bg-pedir-bg focus-within:bg-pedir-bg hover:*:[box-shadow:inset_0_2px_var(--color-marca),inset_0_-2px_var(--color-marca)] focus-within:*:[box-shadow:inset_0_2px_var(--color-marca),inset_0_-2px_var(--color-marca)] forced-colors:hover:*:outline-2 forced-colors:hover:*:-outline-offset-2 forced-colors:focus-within:*:outline-2 forced-colors:focus-within:*:-outline-offset-2';

/** «Orden: Fecha, ascendente», para el texto que se anuncia. */
export const textoOrden = (columna: string, sentido: Orden['sentido']) =>
  `Orden: ${columna}, ${sentido === 'asc' ? 'ascendente' : 'descendente'}`;

/** Cabecera que ordena al pulsarla. `children` va tras el botón. */
export function CabeceraOrden({
  nombre,
  sentido,
  onOrdenar,
  className = '',
  classNameBoton = '',
  children,
}: {
  nombre: string;
  sentido: Orden['sentido'] | null;
  onOrdenar: () => void;
  className?: string;
  classNameBoton?: string;
  children?: ReactNode;
}) {
  return (
    <th
      scope="col"
      className={className}
      aria-sort={sentido === 'asc' ? 'ascending' : sentido ? 'descending' : 'none'}
    >
      <button
        type="button"
        className={`cursor-pointer uppercase tracking-wide hover:underline ${classNameBoton}`}
        onClick={onOrdenar}
      >
        {nombre} <span aria-hidden>{sentido === 'asc' ? '↑' : sentido ? '↓' : '↕'}</span>
      </button>
      {children}
    </th>
  );
}

export type VarianteBoton = 'principal' | 'secundario' | 'contorno' | 'peligro' | 'texto';
export type TamanoBoton = 'sm' | 'md' | 'lg';

/** Clases de `Boton`, también para los enlaces y selectores de fichero con aspecto de botón. */
export function claseBoton(variante: VarianteBoton, tamano: TamanoBoton = 'md') {
  const v: Record<VarianteBoton, string> = {
    principal: 'bg-accion text-sobre-accion shadow-xs hover:bg-accion-hover',
    secundario: 'bg-secundario text-marca border border-marca/25 hover:border-marca',
    contorno: 'bg-transparent text-texto border border-borde-campo hover:bg-texto/5',
    peligro: 'bg-noconforme-bg text-noconforme hover:bg-noconforme hover:text-superficie',
    texto: 'text-marca underline hover:no-underline',
  };

  const t: Record<TamanoBoton, string> = {
    sm: 'min-h-11 px-3 py-2 text-sm',
    md: 'min-h-11 px-4 py-2 text-sm',
    lg: 'min-h-12 px-5 py-2 text-base',
  };

  return `inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${v[variante]} ${t[tamano]}`;
}

export function Boton({
  variante = 'principal',
  tamano = 'md',
  cargando = false,
  icono,
  className = '',
  disabled,
  children,
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: VarianteBoton;
  tamano?: TamanoBoton;
  cargando?: boolean;
  icono?: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled || cargando}
      aria-busy={cargando ? true : undefined}
      className={`${claseBoton(variante, tamano)} ${className}`}
      {...p}
    >
      {cargando ? (
        <Loader2 aria-hidden className="h-5 w-5 animate-spin" />
      ) : icono ? (
        <span aria-hidden className="shrink-0">
          {icono}
        </span>
      ) : null}
      {children}
    </button>
  );
}

/** Explicación breve de un campo: icono «i» que la muestra al pasar el ratón, al enfocarlo o al tocarlo. */
export function Info({ texto }: { texto: string }) {
  const id = useId();
  // Se alinea según el hueco disponible para no salirse de la pantalla (ni provocar desplazamiento lateral).
  const [lado, setLado] = useState<'centro' | 'izq' | 'der'>('centro');
  const medir = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const mitad = 136;
    setLado(r.left < mitad ? 'izq' : window.innerWidth - r.right < mitad ? 'der' : 'centro');
  };
  const pos = { centro: 'left-1/2 -translate-x-1/2', izq: 'left-0', der: 'right-0' }[lado];
  return (
    <span className="group relative ml-1 inline-flex align-middle" onMouseEnter={medir} onFocus={medir}>
      <span
        tabIndex={0}
        aria-describedby={id}
        aria-label="Ayuda"
        className="relative cursor-help rounded-full before:absolute before:-inset-1 before:content-[''] text-texto-atenuado outline-none focus-visible:ring-2 focus-visible:ring-dorado"
        onClick={(e) => e.preventDefault()}
      >
        <IconoInfo aria-hidden className="h-4 w-4" />
      </span>
      <span
        id={id}
        role="tooltip"
        className={`pointer-events-none absolute bottom-full z-40 mb-2 hidden w-64 max-w-[80vw] rounded-lg bg-mmx-noche px-3 py-2 text-xs font-normal leading-snug text-white shadow-lg ring-1 ring-white/10 group-focus-within:block group-hover:block ${pos}`}
      >
        {texto}
      </span>
    </span>
  );
}

/** Etiqueta de un campo con su ayuda y la marca «Revisar» (también para select y casillas). */
export function Etiqueta({
  texto,
  info,
  dudoso,
}: {
  texto: ReactNode;
  info?: string | undefined;
  dudoso?: boolean | undefined;
}) {
  return (
    <span className="font-medium text-texto">
      {texto}
      {info && <Info texto={info} />}
      {dudoso && (
        <span className="ml-2 inline-flex items-center rounded-md bg-dorado-bg px-2 py-0.5 text-xs font-bold text-dorado ring-1 ring-dorado/30">
          Revisar
        </span>
      )}
    </span>
  );
}

export function Campo({
  etiqueta,
  dudoso,
  ayuda,
  info,
  error,
  ...p
}: InputHTMLAttributes<HTMLInputElement> & {
  etiqueta: string;
  dudoso?: boolean | undefined;
  ayuda?: string | undefined;
  info?: string | undefined;
  error?: string | null | undefined;
}) {
  const id = useId();
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      <Etiqueta texto={etiqueta} info={info} dudoso={dudoso} />
      <input
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id : undefined}
        className={`min-h-11 rounded-lg border px-3 text-base text-texto transition-colors duration-150 ${
          error
            ? 'border-noconforme bg-noconforme-bg'
            : dudoso
              ? 'border-dorado bg-dorado-bg/50'
              : 'border-borde-campo bg-superficie'
        }`}
        {...p}
      />
      {error && (
        <span id={id} className="text-sm font-semibold text-noconforme">
          {error}
        </span>
      )}
      {ayuda && <span className="text-sm text-texto-atenuado">{ayuda}</span>}
    </label>
  );
}

export function Tarjeta({
  titulo,
  subtitulo,
  children,
  acciones,
  destacada = false,
  className = '',
}: {
  titulo?: ReactNode;
  subtitulo?: ReactNode;
  children: ReactNode;
  acciones?: ReactNode;
  destacada?: boolean;
  className?: string;
}) {
  return (
    <section
      className={`rounded-xl border bg-superficie p-4 text-texto sm:p-5 ${
        destacada ? 'border-2 border-marca/40 shadow-md' : 'border-borde shadow-xs'
      } ${className}`}
    >
      {(titulo || subtitulo) && (
        <div className="mb-3">
          {titulo && <h2 className="text-lg font-bold text-marca">{titulo}</h2>}
          {subtitulo && <p className="mt-1 text-sm text-texto-atenuado">{subtitulo}</p>}
        </div>
      )}
      {children}
      {acciones && <div className="mt-4 flex flex-wrap items-center gap-3">{acciones}</div>}
    </section>
  );
}

export function Mensaje({
  tipo,
  children,
}: {
  tipo: 'error' | 'aviso' | 'ok' | 'info';
  children: ReactNode;
}) {
  const [c, Icono] = {
    error: ['bg-noconforme-bg text-noconforme', CircleAlert] as const,
    aviso: ['bg-sustituir-bg text-sustituir', TriangleAlert] as const,
    ok: ['bg-dispensar-bg text-dispensar', CircleCheck] as const,
    info: ['bg-pedir-bg text-pedir', IconoInfo] as const,
  }[tipo];
  return (
    <div
      role={tipo === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-xl px-4 py-3 font-medium ring-1 ring-borde print:ring-black/5 ${c}`}
    >
      <Icono aria-hidden className="mt-0.5 h-5 w-5 shrink-0 print:hidden" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="flex items-center gap-3 p-4 text-texto-atenuado" role="status">
      <Loader2 className="h-5 w-5 animate-spin text-marca" />
      <span className="font-medium animate-pulse">{texto}</span>
    </div>
  );
}

/** Barra de acciones de un formulario largo: queda a la vista al pie mientras se rellena. */
export const ACCIONES_FIJAS =
  'sticky bottom-(--altura-barra) z-10 mt-3 flex flex-wrap gap-3 border-t border-borde bg-superficie py-3';

/** Filtros que en el teléfono se pliegan tras un botón, para que se vean antes los resultados. Va dentro de un `.grid`. */
export function FiltrosPlegables({ activos, children }: { activos: number; children: ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  const id = useId();
  return (
    <>
      <Boton
        variante="contorno"
        className="sm:hidden"
        aria-expanded={abierto}
        aria-controls={id}
        onClick={() => setAbierto(!abierto)}
      >
        {abierto ? 'Ocultar filtros' : 'Mostrar filtros'}
        {activos > 0 && ` (${activos})`}
      </Boton>
      <div id={id} className={`gap-3 sm:contents ${abierto ? 'grid' : 'hidden'}`}>
        {children}
      </div>
    </>
  );
}

const TONOS = {
  dispensar: 'bg-dispensar-bg text-dispensar',
  sustituir: 'bg-sustituir-bg text-sustituir',
  noconforme: 'bg-noconforme-bg text-noconforme',
  pedir: 'bg-pedir-bg text-pedir',
  psicotropo: 'bg-psicotropo-bg text-psicotropo',
  neutro: 'bg-fondo-secundario text-texto-atenuado',
};

/** Estado breve: siempre con icono y texto, nunca solo color. */
export function Pildora({
  tono,
  icono,
  children,
}: {
  tono: keyof typeof TONOS;
  icono: ReactNode;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0 ${TONOS[tono]}`}
    >
      {icono}
      {children}
    </span>
  );
}

/** Ventana modal: retiene el foco, lo devuelve al cerrar y no deja desplazar la página de detrás. */
export function Dialogo({
  titulo,
  idTitulo,
  icono,
  pie,
  children,
  alEscape,
  rol = 'dialog',
  ancho = 'max-w-xl',
  enfocarTitulo = false,
}: {
  titulo: ReactNode;
  idTitulo?: string;
  icono?: ReactNode;
  pie: ReactNode;
  children: ReactNode;
  /** Sin él, Escape no cierra: la decisión se toma con los botones. */
  alEscape?: () => void;
  rol?: 'dialog' | 'alertdialog';
  ancho?: string;
  /** El foco inicial va al título y no al primer botón. */
  enfocarTitulo?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const idAuto = useId();
  const id = idTitulo ?? idAuto;
  useFocusTrap(panel, true, alEscape);
  useEffect(() => {
    const raiz = document.documentElement;
    const previo = raiz.style.overflow;
    raiz.style.overflow = 'hidden';
    return () => {
      raiz.style.overflow = previo;
    };
  }, []);
  return (
    <div
      role={rol}
      aria-modal="true"
      aria-labelledby={id}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        ref={panel}
        className={`flex max-h-[90vh] w-full flex-col gap-4 rounded-xl baja:overflow-auto baja:overscroll-contain border border-borde bg-superficie p-6 text-texto shadow-2xl ${ancho}`}
      >
        <div className="flex items-center gap-3">
          {icono && (
            <span
              aria-hidden
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secundario text-marca"
            >
              {icono}
            </span>
          )}
          <h2
            id={id}
            {...(enfocarTitulo ? { tabIndex: -1, 'data-autofocus': true } : {})}
            className="text-xl font-bold text-marca outline-none"
          >
            {titulo}
          </h2>
        </div>
        {/* El cuerpo se desplaza y el pie queda fijo; el margen deja sitio al anillo de foco.
            Con poca altura (o mucho zoom) se desplaza el panel entero: si no, el cuerpo quedaría en una rendija. */}
        <div className="-mx-2 flex min-h-0 flex-col gap-4 overflow-auto overscroll-contain p-2 baja:shrink-0 baja:overflow-visible">
          {children}
        </div>
        <div className="flex flex-wrap justify-end gap-3">{pie}</div>
      </div>
    </div>
  );
}
