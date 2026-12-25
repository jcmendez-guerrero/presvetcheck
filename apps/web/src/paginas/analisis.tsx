import { useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download, X } from 'lucide-react';
import {
  TEXTO_TIPO_SALIDA,
  TIPOS_SALIDA_ANALISIS,
  diaMadrid,
  type Actividad,
  type BloqueAnalisis,
  type FiltrosAnalisis,
  type Localidades,
  type MovimientosAnalisis,
  type OposicionRegistrada,
  type PeriodoAnalisis,
} from '@mmx/shared';
import { Evolucion, TablaBarras, type FilaBarras } from '../componentes/graficos';
import { Pagina } from '../componentes/layout';
import { Boton, Campo, Cargando, Mensaje, Tarjeta } from '../componentes/ui';
import {
  FILTROS,
  NOMBRE_FILTRO,
  avisoSinEfecto,
  conFiltro,
  cuantas,
  errorPeriodo,
  nombreFiltro,
  numero,
  parametros,
  pct,
  pctDe,
  periodoDe,
  periodos,
  urlDescarga,
  variacion,
  type BusquedaAnalisis,
  type ConsultaAnalisis,
  type Filtro,
} from '../lib/analisis';
import { ApiError, descargar, get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fecha, hoyIso } from '../lib/textos';

const FRESCO = 15 * 60_000;

/** Lo que cada bloque necesita saber de su consulta. */
interface Grupo<T> {
  /** Nunca cifras de otro filtro. Si falla al actualizar, siguen las anteriores y `error` lo dice. */
  datos: T | undefined;
  error: Error | null;
  cargando: boolean;
  reintentar: () => void;
}

function useAnalisis<T>(c: ConsultaAnalisis, p: PeriodoAnalisis, f: FiltrosAnalisis, enabled: boolean) {
  const q = parametros(c, p, f);
  const r = useQuery({
    queryKey: ['analisis', c, q],
    queryFn: ({ signal }) => get<T>(`/api/analisis/${c}?${q}`, signal),
    staleTime: FRESCO,
    // Solo para no vaciar las listas de filtros mientras llega lo nuevo.
    placeholderData: keepPreviousData,
    enabled,
  });
  const grupo: Grupo<T> = {
    datos: r.isPlaceholderData ? undefined : r.data,
    error: r.error,
    cargando: r.isFetching,
    reintentar: () => void r.refetch(),
  };
  return { ...grupo, previos: r.data };
}

function Descargar({
  bloque,
  texto = 'Descargar',
  de,
  periodo,
  filtros,
}: {
  bloque: BloqueAnalisis;
  texto?: string;
  /** Para el lector de pantalla: qué se descarga. */
  de: string;
  periodo: PeriodoAnalisis;
  filtros: FiltrosAnalisis;
}) {
  const [estado, setEstado] = useState<'listo' | 'bajando' | 'error'>('listo');
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Boton
        variante="contorno"
        className="px-3 text-sm"
        icono={<Download className="h-4 w-4" />}
        cargando={estado === 'bajando'}
        aria-label={`${texto}: ${de}`}
        onClick={() => {
          setEstado('bajando');
          descargar(
            urlDescarga(bloque, periodo, filtros),
            `analisis-${bloque}-${periodo.desde}_${periodo.hasta}.xlsx`,
          ).then(
            () => setEstado('listo'),
            () => setEstado('error'),
          );
        }}
      >
        {texto}
      </Boton>
      {estado === 'error' && (
        <span role="alert" className="text-sm font-semibold text-noconforme">
          No se ha podido descargar. Inténtalo de nuevo.
        </span>
      )}
    </span>
  );
}

const Nota = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-texto-atenuado">{children}</p>
);

function Bloque<T>({
  titulo,
  definicion,
  grupo,
  sinEfecto,
  vacio,
  textoVacio = 'No hay datos en este periodo',
  descarga,
  ancho = false,
  children,
}: {
  titulo: string;
  definicion: string;
  grupo: Grupo<T>;
  sinEfecto?: string | null;
  vacio: (d: T) => boolean;
  textoVacio?: string;
  descarga: ReactNode;
  /** Ocupa las dos columnas. */
  ancho?: boolean;
  children: (d: T) => ReactNode;
}) {
  const { datos, error } = grupo;
  return (
    <Tarjeta
      titulo={titulo}
      subtitulo={definicion}
      className={`min-w-0 ${ancho ? 'xl:col-span-2' : ''}`}
      acciones={datos && descarga}
    >
      <div className="flex flex-col gap-3">
        {sinEfecto && <Nota>{sinEfecto}</Nota>}
        {datos ? (
          vacio(datos) ? (
            <p className="py-4">{textoVacio}</p>
          ) : (
            children(datos)
          )
        ) : error ? (
          <p>No se ha podido cargar.</p>
        ) : (
          // El estado se anuncia una vez para toda la página, no en cada bloque.
          <div aria-hidden>
            <Cargando />
          </div>
        )}
      </div>
    </Tarjeta>
  );
}

const total = (fs: FilaBarras[], i = 0) => fs.reduce((s, f) => s + f.valores[i]!, 0);

type Clasificada = {
  filas: { clave?: string; nombre: string; valor: number; porcentaje: number; acumulado?: number }[];
};
/** Una clasificación como tabla con barras: cifra, porcentaje y, en medicamentos, acumulado. */
function Clasificacion({
  titulo,
  columnas,
  datos,
  detalle,
  finales = [],
  activa,
  alFiltrar,
}: {
  titulo: string;
  columnas: [string, string];
  datos: Clasificada;
  detalle?: (i: number) => string;
  finales?: { nombre: string; valor: number; porcentaje: number }[];
  activa?: string | undefined;
  alFiltrar?: (clave: string) => void;
}) {
  const conAcumulado = datos.filas[0]?.acumulado !== undefined;
  const fila = (f: Clasificada['filas'][number]): FilaBarras => ({
    clave: f.clave ?? f.nombre,
    nombre: f.nombre,
    valores: [f.valor],
    textos: [
      numero(f.valor),
      pct(f.porcentaje),
      ...(conAcumulado ? [f.acumulado === undefined ? '' : pct(f.acumulado)] : []),
    ],
  });
  const filas = datos.filas.map((f, i) => ({ ...fila(f), detalle: detalle?.(i) ?? null }));
  const fijas = finales.map(fila);
  const suma = total(filas) + total(fijas);
  return (
    <TablaBarras
      titulo={titulo}
      columnas={[...columnas, 'Porcentaje', ...(conAcumulado ? ['Acumulado'] : [])]}
      filas={filas}
      finales={fijas}
      activa={activa}
      {...(alFiltrar ? { alFiltrar } : {})}
      sumar={(resto) => ({
        valores: [total(resto)],
        textos: [numero(total(resto)), pctDe(total(resto), suma), ...(conAcumulado ? [pct(100)] : [])],
      })}
    />
  );
}

const codigo = (cn: string | null) => (cn ? `Código nacional ${cn}` : 'Sin código nacional');
const finalesDe = (c: Omit<Actividad['especies'], 'filas'>) => [
  ...(c.sinIdentificar ? [{ nombre: 'Sin identificar', ...c.sinIdentificar }] : []),
  ...(c.agrupadas ? [{ nombre: 'Agrupados por privacidad', ...c.agrupadas }] : []),
];
const Cobertura = ({ valor }: { valor: number | null }) =>
  valor === null ? null : <Nota>Dato conocido en el {pct(valor)} de las recetas</Nota>;

function Cifra({
  titulo,
  grupo,
  cifra,
  sinComparar = false,
  children,
}: {
  titulo: string;
  grupo: Pick<Grupo<unknown>, 'error'>;
  cifra: { actual: number; anterior: number | null } | undefined;
  sinComparar?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-borde bg-superficie p-4 shadow-xs">
      <h3 className="text-sm font-semibold text-texto-atenuado">{titulo}</h3>
      {cifra ? (
        <>
          <p className="text-3xl font-extrabold">{numero(cifra.actual)}</p>
          <p className="text-sm">
            {sinComparar ? 'Sin comparación con este filtro' : variacion(cifra)}
            {!!cifra.anterior && cifra.actual !== cifra.anterior && (
              <span className="text-texto-atenuado"> (antes, {numero(cifra.anterior)})</span>
            )}
          </p>
          {children}
        </>
      ) : grupo.error ? (
        <p>No se ha podido cargar.</p>
      ) : (
        <div aria-hidden>
          <Cargando />
        </div>
      )}
    </div>
  );
}

function FechasLibres({
  periodo,
  hoy,
  aplicar,
}: {
  periodo: PeriodoAnalisis;
  hoy: string;
  aplicar: (p: PeriodoAnalisis) => void;
}) {
  const [p, setP] = useState(periodo);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="flex flex-wrap items-start gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fallo = errorPeriodo(p, hoy);
        setError(fallo);
        if (!fallo) aplicar(p);
      }}
    >
      <Campo
        etiqueta="Desde"
        type="date"
        max={hoy}
        value={p.desde}
        onChange={(e) => setP({ ...p, desde: e.target.value })}
      />
      <Campo
        etiqueta="Hasta"
        type="date"
        max={hoy}
        value={p.hasta}
        error={error}
        onChange={(e) => setP({ ...p, hasta: e.target.value })}
      />
      <Boton type="submit" variante="secundario" className="mt-6">
        Aplicar fechas
      </Boton>
    </form>
  );
}

/** Derecho de oposición (FR-033): sus entregas dejan de contar aquí, no en los registros. */
function Oposicion() {
  const cache = useQueryClient();
  const vacio = { nombre: '', telefono: '', dni: '' };
  const [c, setC] = useState(vacio);
  const m = useMutation({
    mutationFn: async (retirar: boolean) => {
      const cliente = { ...c, dni: c.dni.trim() || null };
      if (retirar) await post('/api/analisis/oposiciones/retirar', cliente);
      return retirar
        ? null
        : (await post<OposicionRegistrada>('/api/analisis/oposiciones', cliente)).entregas;
    },
    onSuccess: (entregas) => {
      // Sin entregas puede ser una errata: se dejan los datos para corregirlos.
      if (entregas !== 0) setC(vacio);
      void cache.invalidateQueries({ queryKey: ['analisis'] });
    },
  });
  const campo = (k: keyof typeof c, etiqueta: string, extra = {}) => (
    <Campo
      etiqueta={etiqueta}
      autoComplete="off"
      value={c[k]}
      onChange={(e) => setC({ ...c, [k]: e.target.value })}
      {...extra}
    />
  );
  return (
    <Tarjeta
      titulo="Clientes que no quieren estar en las estadísticas"
      subtitulo="Sus entregas, pasadas y futuras, dejan de contar en esta página. Las recetas y los registros no cambian."
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate((e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'retirar');
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          {campo('nombre', 'Nombre y apellidos del cliente', { required: true })}
          {campo('telefono', 'Teléfono del cliente', { type: 'tel', required: true })}
          {campo('dni', 'DNI o NIE, si lo tienes')}
        </div>
        <Nota>
          Escribe los datos como figuran en sus recetas. Si ha usado otro teléfono o su nombre está escrito de
          otra forma, regístralo también así.
        </Nota>
        <div className="flex flex-wrap gap-3">
          <Boton type="submit" value="registrar" cargando={m.isPending && !m.variables}>
            Registrar oposición
          </Boton>
          <Boton type="submit" value="retirar" variante="contorno" cargando={m.isPending && m.variables}>
            Retirar oposición
          </Boton>
        </div>
      </form>
      <div className="mt-4 empty:hidden">
        {m.isError && (
          <Mensaje tipo="error">
            {m.error instanceof ApiError
              ? m.error.message
              : 'No se ha podido guardar. Comprueba la conexión.'}
          </Mensaje>
        )}
        {m.isSuccess &&
          (m.data === null ? (
            <Mensaje tipo="ok">Oposición retirada. Sus entregas vuelven a contar.</Mensaje>
          ) : m.data ? (
            <Mensaje tipo="ok">Oposición registrada. Entregas que dejan de contar: {numero(m.data)}.</Mensaje>
          ) : (
            <Mensaje tipo="aviso">
              Oposición registrada, pero no hay ninguna entrega con esos datos. Comprueba que están bien
              escritos.
            </Mensaje>
          ))}
      </div>
    </Tarjeta>
  );
}

export function Analisis() {
  const { config, tiene } = useAuth();
  const buscar: BusquedaAnalisis = useSearch({ from: '/analisis' });
  const navegar = useNavigate({ from: '/analisis' });
  const hoy = hoyIso();
  const periodo = periodoDe(buscar, hoy);
  const { desde: _d, hasta: _h, ...filtros } = buscar;

  const puede = tiene('veterinaria_responsable', 'admin') && Boolean(config?.analisisHabilitado);
  const act = useAnalisis<Actividad>('actividad', periodo, filtros, puede);
  const mov = useAnalisis<MovimientosAnalisis>('movimientos', periodo, filtros, puede);
  const loc = useAnalisis<Localidades>('localidades', periodo, filtros, puede);

  if (!puede)
    return (
      <Pagina titulo="Análisis">
        <Mensaje tipo="info">Esta página no está disponible para tu usuario.</Mensaje>
      </Pagina>
    );

  const ir = (b: BusquedaAnalisis) => void navegar({ search: b, resetScroll: false });
  const poner = (f: Filtro, valor: string | undefined) => ir(conFiltro(buscar, f, valor));
  const filtrar = (f: Filtro) => (clave: string) => poner(f, buscar[f] === clave ? undefined : clave);
  const conPeriodo = (p: PeriodoAnalisis) => ir({ ...filtros, desde: p.desde, hasta: p.hasta });

  const opciones = act.previos?.opciones;
  const listas: Record<Filtro, { clave: string; nombre: string }[]> = {
    medicamento: opciones?.medicamentos ?? [],
    especie: opciones?.especies ?? [],
    localidadCliente: loc.previos?.opciones.clientes ?? [],
    localidadCentro: loc.previos?.opciones.centros ?? [],
    tipo: TIPOS_SALIDA_ANALISIS.map((t) => ({ clave: t, nombre: TEXTO_TIPO_SALIDA[t] })),
  };
  const listo = Boolean(act.datos && (mov.datos || mov.error));
  const deLocalidad = Boolean(buscar.localidadCliente ?? buscar.localidadCentro);
  const sinMinimo = deLocalidad
    ? { textoVacio: 'No hay datos suficientes para mostrarlos sin identificar a nadie' }
    : {};
  /** Un medicamento puede tener solo entradas: entonces su nombre está en la otra consulta. */
  const nombreDe = (f: Filtro) =>
    nombreFiltro(buscar[f]!, listas[f], f === 'medicamento' ? (mov.previos?.porMedicamento ?? []) : []) ??
    (f.startsWith('localidad')
      ? loc.datos
        ? 'Localidad sin datos suficientes'
        : loc.error
          ? 'Nombre no disponible'
          : 'Cargando…'
      : listo
        ? 'Filtro sin datos en este periodo'
        : act.error
          ? 'Nombre no disponible'
          : 'Cargando…');
  const activos = FILTROS.filter((f) => buscar[f]);

  const grupos = [
    { grupo: act, texto: 'las salidas' },
    { grupo: mov, texto: 'las entradas y retiradas' },
    { grupo: loc, texto: 'las localidades' },
  ];
  const horas = [act.datos, mov.datos, loc.datos].flatMap((d) => (d ? [d.generadoAt] : [])).sort();
  const elegido = periodos(hoy).find((p) => p.desde === periodo.desde && p.hasta === periodo.hasta)?.id;
  const bajar = (bloque: BloqueAnalisis, de: string, texto?: string) => (
    <Descargar
      key={bloque}
      bloque={bloque}
      de={de}
      periodo={periodo}
      filtros={filtros}
      {...(texto ? { texto } : {})}
    />
  );
  const SALIDAS = 'Descargar salidas';
  const ENTRADAS = 'Descargar entradas y retiradas';
  const avisoMov = avisoSinEfecto('movimientos', filtros);
  const cobertura = (c: Actividad['especies']) => <Cobertura valor={c.cobertura} />;

  return (
    <Pagina titulo="Análisis">
      <p className="sr-only" aria-live="polite">
        {grupos.some((g) => g.grupo.cargando)
          ? 'Cargando datos'
          : act.datos && !act.error
            ? `Datos actualizados: ${numero(act.datos.cifras.recetas.actual)} recetas y ${numero(act.datos.cifras.envasesDispensados.actual)} envases dispensados`
            : ''}
      </p>

      {/* 1. Periodo y filtros */}
      <Tarjeta>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Periodo">
            {periodos(hoy).map((p) => (
              <Boton
                key={p.id}
                variante={elegido === p.id ? 'principal' : 'contorno'}
                aria-pressed={elegido === p.id}
                className="px-4"
                onClick={() => conPeriodo(p)}
              >
                {p.texto}
              </Boton>
            ))}
          </div>
          <FechasLibres
            key={`${periodo.desde}|${periodo.hasta}`}
            periodo={periodo}
            hoy={hoy}
            aplicar={conPeriodo}
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
            {FILTROS.map((f) => (
              <label key={f} className="flex min-w-0 flex-col gap-1 text-sm">
                <span className="font-medium first-letter:uppercase">{NOMBRE_FILTRO[f]}</span>
                <select
                  value={
                    f === 'medicamento' ? (buscar[f]?.replace(/^(\d{6})\d$/, '$1') ?? '') : (buscar[f] ?? '')
                  }
                  onChange={(e) => poner(f, e.target.value || undefined)}
                  className="min-h-11 w-full rounded-lg border border-borde-campo bg-superficie px-3 text-base text-texto"
                >
                  <option value="">Todos</option>
                  {buscar[f] && !nombreFiltro(buscar[f], listas[f]) && (
                    <option value={buscar[f].replace(/^(\d{6})\d$/, '$1')}>{nombreDe(f)}</option>
                  )}
                  {listas[f].map((o) => (
                    <option key={o.clave} value={o.clave}>
                      {o.nombre}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {activos.length > 0 && (
            <ul aria-label="Filtros activos" className="flex flex-wrap items-center gap-2">
              {activos.map((f) => (
                <li key={f} className="flex min-w-0 items-center gap-1 rounded-xl bg-secundario pl-3 text-sm">
                  <span className="min-w-0 break-words py-1">
                    <span className="inline-block font-semibold first-letter:uppercase">
                      {NOMBRE_FILTRO[f]}
                    </span>
                    : {nombreDe(f)}
                  </span>
                  <Boton
                    variante="texto"
                    className="px-3 text-sm"
                    icono={<X className="h-4 w-4" />}
                    aria-label={`Quitar el filtro de ${NOMBRE_FILTRO[f]}`}
                    onClick={() => poner(f, undefined)}
                  >
                    Quitar
                  </Boton>
                </li>
              ))}
              {activos.length > 1 && (
                <li>
                  <Boton
                    variante="texto"
                    onClick={() => ir(buscar.desde ? { desde: periodo.desde, hasta: periodo.hasta } : {})}
                  >
                    Quitar todos
                  </Boton>
                </li>
              )}
            </ul>
          )}
          <Nota>
            El filtro de localidad se usa solo, sin otros filtros. Aparecen las localidades con al menos 5
            clientes, 5 veterinarios y 5 centros distintos en cada mes con datos. Alguna que los tiene puede
            faltar para proteger a otra más pequeña.
          </Nota>
          {act.datos?.meses && (
            <Mensaje tipo="info">
              Con este filtro solo cuentan las recetas de meses completos: del {fecha(act.datos.meses.desde)}{' '}
              al {fecha(act.datos.meses.hasta)}. Lo que no reúne ese mínimo se agrupa o no se muestra.
            </Mensaje>
          )}
          <p className="flex flex-wrap gap-x-4 text-sm text-texto-atenuado">
            <span>
              Del {fecha(periodo.desde)} al {fecha(periodo.hasta)}
            </span>
            {periodo.hasta === hoy && <span className="font-semibold text-texto">Periodo en curso</span>}
            {horas[0] && (
              <span>
                Datos del {fecha(diaMadrid(new Date(horas[0])))} a las{' '}
                {new Intl.DateTimeFormat('es-ES', {
                  timeZone: 'Europe/Madrid',
                  hour: '2-digit',
                  minute: '2-digit',
                }).format(new Date(horas[0]))}
              </span>
            )}
          </p>
        </div>
      </Tarjeta>

      {grupos.map(
        ({ grupo, texto }) =>
          grupo.error && (
            <Mensaje key={texto} tipo="error">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  No se han podido {grupo.datos ? 'actualizar' : 'cargar'} {texto}.{' '}
                  {grupo.datos && 'Se muestran los datos anteriores. '}
                  {grupo.error instanceof ApiError ? grupo.error.message : 'Comprueba la conexión.'}
                </span>
                <Boton variante="secundario" cargando={grupo.cargando} onClick={grupo.reintentar}>
                  Reintentar
                </Boton>
              </div>
            </Mensaje>
          ),
      )}

      {/* 2. Cifras principales */}
      <section aria-labelledby="cifras" className="flex flex-col gap-3">
        <h2 id="cifras" className="text-xl font-bold text-marca">
          Cifras del periodo
        </h2>
        <Nota>Comparadas con el mismo número de días justo antes. No cuentan las entregas anuladas.</Nota>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Cifra
            titulo="Recetas atendidas"
            grupo={act}
            cifra={act.datos?.cifras.recetas}
            sinComparar={deLocalidad}
          />
          <Cifra
            titulo="Envases dispensados"
            grupo={act}
            cifra={act.datos?.cifras.envasesDispensados}
            sinComparar={deLocalidad}
          >
            {act.datos && <AvisosEnvases cifras={act.datos.cifras} />}
          </Cifra>
          <Cifra titulo="Envases recibidos" grupo={mov} cifra={mov.datos?.cifras.envasesRecibidos}>
            {avisoMov && <Nota>{avisoMov}</Nota>}
          </Cifra>
          <Cifra titulo="Envases retirados" grupo={mov} cifra={mov.datos?.cifras.envasesRetirados}>
            {avisoMov && <Nota>{avisoMov}</Nota>}
          </Cifra>
        </div>
        <div className="flex flex-wrap gap-3">
          {bajar('resumen-actividad', 'cifras principales', SALIDAS)}
          {bajar('resumen-movimientos', 'cifras principales', ENTRADAS)}
        </div>
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-2">
        {/* 3. Evolución */}
        <Bloque
          titulo="Evolución de las salidas"
          definicion="Recetas atendidas, en el día de su primera entrega del periodo, y envases dispensados."
          grupo={act}
          {...sinMinimo}
          vacio={(d) => d.evolucion.every((t) => !t.recetas && !t.envases)}
          descarga={bajar('evolucion-actividad', 'evolución', SALIDAS)}
        >
          {(d) => (
            <Evolucion
              titulo="Evolución de recetas y envases dispensados"
              series={['Recetas', 'Envases dispensados']}
              granularidad={d.granularidad}
              puntos={d.evolucion.map((t) => ({ tramo: t.tramo, valores: [t.recetas, t.envases] }))}
            />
          )}
        </Bloque>
        <Bloque
          titulo="Evolución de las entradas y retiradas"
          definicion="Envases recibidos en recepciones finalizadas y envases retirados."
          grupo={mov}
          sinEfecto={avisoMov}
          vacio={(d) => d.evolucion.every((t) => !t.recibidos && !t.retirados)}
          descarga={bajar('evolucion-movimientos', 'evolución', ENTRADAS)}
        >
          {(d) => (
            <Evolucion
              titulo="Evolución de envases recibidos y retirados"
              series={['Envases recibidos', 'Envases retirados']}
              granularidad={d.granularidad}
              puntos={d.evolucion.map((t) => ({ tramo: t.tramo, valores: [t.recibidos, t.retirados] }))}
            />
          )}
        </Bloque>

        {/* 4. Medicamentos */}
        {(
          [
            [
              'recetados',
              'masRecetados',
              'Más recetados',
              'Lo que indicó el veterinario, contado por recetas.',
              'Recetas',
            ],
            [
              'dispensados',
              'masDispensados',
              'Más dispensados',
              'Lo que se entregó, contado por envases. Las entregas sueltas no suman envases.',
              'Envases',
            ],
          ] as const
        ).map(([bloque, campo, titulo, definicion, medida]) => (
          <Bloque
            key={bloque}
            titulo={titulo}
            definicion={definicion}
            grupo={act}
            {...sinMinimo}
            vacio={(d) => !d[campo].filas.length && !d[campo].agrupadas}
            descarga={bajar(bloque, titulo)}
          >
            {(d) => (
              <Clasificacion
                titulo={titulo}
                columnas={['Medicamento', medida]}
                datos={d[campo]}
                detalle={(i) => codigo(d[campo].filas[i]!.cn)}
                finales={finalesDe(d[campo])}
                activa={buscar.medicamento}
                alFiltrar={filtrar('medicamento')}
              />
            )}
          </Bloque>
        ))}
        <Bloque
          titulo="Sustituciones y antibióticos"
          ancho
          definicion="Recetas en las que se entregó otro medicamento, y recetas con algún antibiótico prescrito."
          grupo={act}
          vacio={(d) => !d.cifras.recetas.actual}
          descarga={bajar('resumen-actividad', 'sustituciones y antibióticos', SALIDAS)}
        >
          {(d) => (
            <dl className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  ['Con sustitución', d.sustituciones, 'Las importadas no lo indican.'],
                  ['Con antibióticos', d.antibioticos, 'No están en el catálogo o no tienen código.'],
                ] as const
              ).map(([titulo, p, motivo]) => (
                <div key={titulo}>
                  <dt className="text-sm font-semibold text-texto-atenuado">{titulo}</dt>
                  <dd>
                    {p ? (
                      <>
                        <span className="block text-3xl font-extrabold">
                          {p.total ? pctDe(p.si, p.total) : '—'}
                        </span>
                        <span className="block text-sm">
                          {numero(p.si)} de {numero(p.total)} recetas
                        </span>
                        {p.sinClasificar > 0 && (
                          <span className="block text-sm text-texto-atenuado">
                            {cuantas(p.sinClasificar, 'receta', 'recetas')} sin clasificar. {motivo}
                          </span>
                        )}
                      </>
                    ) : (
                      'No hay datos suficientes para mostrarlo sin identificar a nadie'
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Bloque>

        {/* 5. Especies y localidades */}
        <Bloque
          titulo="Especies"
          definicion="Solo salidas con receta."
          grupo={act}
          {...sinMinimo}
          vacio={(d) => !d.especies.filas.length && !finalesDe(d.especies).length}
          descarga={bajar('especies', 'especies')}
        >
          {(d) => (
            <>
              {cobertura(d.especies)}
              <Clasificacion
                titulo="Especies"
                columnas={['Especie', 'Recetas']}
                datos={d.especies}
                finales={finalesDe(d.especies)}
                activa={buscar.especie}
                alFiltrar={filtrar('especie')}
              />
            </>
          )}
        </Bloque>
        {(
          [
            [
              'clientes',
              'Localidades de los clientes',
              'Cada medicamento entregado cuenta como una entrega.',
              'entregas',
            ],
            [
              'centros',
              'Localidades de los centros veterinarios',
              'Recetas según la localidad del centro que las emitió.',
              'recetas',
            ],
          ] as const
        ).map(([campo, titulo, definicion, medida]) => (
          <Bloque
            key={campo}
            titulo={titulo}
            definicion={definicion}
            grupo={loc}
            sinEfecto={avisoSinEfecto('localidades', filtros)}
            vacio={({ meses, [campo]: r }) =>
              Boolean(meses) && !r.filas.length && !r.otras && !r.ocultas && r.cobertura === null
            }
            descarga={bajar(`localidades-${campo}`, titulo)}
          >
            {({ meses, [campo]: r }) =>
              meses ? (
                <>
                  <Nota>
                    Solo meses completos: del {fecha(meses.desde)} al {fecha(meses.hasta)}
                  </Nota>
                  {r.cobertura !== null && (
                    <Nota>
                      Localidad conocida en el {pct(r.cobertura)} de las {medida}
                    </Nota>
                  )}
                  {(r.filas.length > 0 || r.otras) && (
                    <Clasificacion
                      titulo={titulo}
                      columnas={['Localidad', medida === 'recetas' ? 'Recetas' : 'Entregas']}
                      datos={r}
                      finales={r.otras ? [{ nombre: 'Otras localidades', ...r.otras }] : []}
                    />
                  )}
                  {r.ocultas && <Nota>Hay localidades que no se muestran para no identificar a nadie</Nota>}
                </>
              ) : (
                <p className="py-4">Elige al menos un mes completo para ver las localidades</p>
              )
            }
          </Bloque>
        ))}

        {/* 6. Entradas, salidas y retiradas */}
        <Bloque
          titulo="Entradas, salidas y retiradas"
          ancho
          definicion="Envases de cada medicamento en el periodo. Esta diferencia no es el stock actual."
          grupo={mov}
          sinEfecto={avisoMov}
          vacio={(d) => !d.porMedicamento.length}
          descarga={bajar('movimientos', 'entradas, salidas y retiradas')}
        >
          {(d) => (
            <>
              {d.sinEnvases > 0 && (
                <Nota>
                  {cuantas(d.sinEnvases, 'salida importada', 'salidas importadas')} sin envases contables.
                </Nota>
              )}
              <TablaBarras
                titulo="Entradas, salidas y retiradas por medicamento"
                columnas={['Medicamento', 'Recibidos', 'Dispensados', 'Retirados']}
                filas={d.porMedicamento.map((m) => {
                  const valores = [m.recibidos, m.dispensados, m.retirados];
                  return {
                    clave: m.clave,
                    nombre: m.nombre,
                    detalle: codigo(m.cn),
                    valores,
                    textos: valores.map(numero),
                  };
                })}
                sumar={(resto) => {
                  const valores = [0, 1, 2].map((i) => total(resto, i));
                  return { valores, textos: valores.map(numero) };
                }}
                barraPorCifra
                activa={buscar.medicamento}
                alFiltrar={filtrar('medicamento')}
              />
            </>
          )}
        </Bloque>
        {(
          [
            ['proveedores', 'Proveedores', 'Envases recibidos de cada proveedor.', 'Proveedor'],
            ['motivos', 'Motivos de retirada', 'Envases retirados por cada motivo.', 'Motivo'],
          ] as const
        ).map(([campo, titulo, definicion, columna]) => (
          <Bloque
            key={campo}
            titulo={titulo}
            definicion={definicion}
            grupo={mov}
            sinEfecto={avisoMov}
            vacio={(d) => !d[campo].filas.length && !d[campo].sinIdentificar}
            descarga={bajar(campo, titulo)}
          >
            {(d) => (
              <Clasificacion
                titulo={titulo}
                columnas={[columna, 'Envases']}
                datos={d[campo]}
                finales={finalesDe(d[campo])}
              />
            )}
          </Bloque>
        ))}
      </div>

      <Oposicion />
    </Pagina>
  );
}

function AvisosEnvases({ cifras }: { cifras: Actividad['cifras'] }) {
  const { fracciones, sinEnvases } = cifras;
  return (
    <>
      {!!fracciones && (
        <Nota>{cuantas(fracciones, 'entrega suelta no suma', 'entregas sueltas no suman')} envases.</Nota>
      )}
      {!!sinEnvases?.actual && (
        <Nota>
          {cuantas(sinEnvases.actual, 'salida importada', 'salidas importadas')} sin envases contables.
        </Nota>
      )}
      {!!sinEnvases?.anterior && (
        <Nota>
          El periodo anterior tiene {numero(sinEnvases.anterior)}; la variación puede no ser exacta.
        </Nota>
      )}
    </>
  );
}
