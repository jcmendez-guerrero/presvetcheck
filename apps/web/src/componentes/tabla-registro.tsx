import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Copy, Eye, Filter, Pill, X } from 'lucide-react';
import { esNumerica, noEsenciales } from '@mmx/shared';
import {
  SIN_FILTROS,
  enPantalla,
  filaComoTexto,
  filaParaHoja,
  filtrar,
  filtrosActivos,
  indexar,
  ordenar,
  type Filtros,
  type Orden,
  type Tabla,
} from '../lib/registros-tabla';
import { useAuth } from '../lib/auth';
import { DialogoDni } from './consulta-dni';
import { DialogoCopia } from './dialogo-copia';
import { FichaMedicamento } from './ficha-medicamento';
import { Boton, CabeceraOrden, Campo, FILA_TABLA, Mensaje, Tarjeta, textoOrden } from './ui';

const POR_PAGINA = 100;
const CN = /^\d{6,7}$/;
/** Ancho de la columna fija: nunca más de la mitad del marco, que es el contenedor de `cqw`. */
const ANCHO_FIJA = 'w-[min(20rem,45cqw)]';
/** Lo que se enfoca fuera de la columna fija guarda su hueco al desplazarse, para no quedar debajo (WCAG 2.4.11). */
const HUECO_FIJA = 'scroll-ml-[min(20rem,45cqw)]';
const BOTON_FILA =
  'inline-flex min-h-11 min-w-11 scroll-mt-32 cursor-pointer items-center justify-center rounded-lg text-marca hover:bg-superficie';

/** Filas de la página. Memorizado: escribir en un filtro no vuelve a pintarlas hasta que cambia el resultado. */
const Filas = memo(function Filas({
  tabla,
  visibles,
  indices,
  onCopiar,
  onVer,
  onDni,
}: {
  tabla: Tabla;
  /** Columnas que se pintan, por su índice oficial; la primera es la fija. */
  visibles: number[];
  indices: number[];
  onCopiar: (fila: number) => void;
  onVer: (cn: string) => void;
  /** Solo administración (specs/023). */
  onDni: ((salidaId: string) => void) | null;
}) {
  const iCn = tabla.columnas.indexOf('CÓDIGO NACIONAL');
  const [fija, ...resto] = visibles;
  return (
    <tbody>
      {indices.map((i) => {
        const fila = tabla.filas[i]!;
        const cn = String(fila[iCn] ?? '').trim();
        const medicamento = String(fila[fija!] ?? '').trim();
        const nombre = medicamento || `fila ${i + 1}`;
        const conDni = onDni && tabla.salidasConDni?.[i];
        return (
          <tr key={i} className={FILA_TABLA}>
            <th
              scope="row"
              aria-label={nombre}
              className="sticky left-0 z-10 bg-inherit p-0 align-top text-sm font-medium normal-case tracking-normal text-texto"
            >
              <div className={`flex flex-wrap items-center gap-x-1 p-1 ${ANCHO_FIJA}`}>
                <span
                  title={medicamento || undefined}
                  // Con foco, entero solo si es de teclado: con el ratón, el botón se movería entre pulsar y soltar y no
                  // haría nada. En pantallas táctiles, entero siempre: ahí no hay otra forma de leerlo.
                  className="line-clamp-2 min-w-24 flex-1 [overflow-wrap:anywhere] group-has-focus-visible:line-clamp-none any-pointer-coarse:line-clamp-none"
                >
                  {medicamento || '—'}
                </span>
                <span className="flex">
                  <button
                    type="button"
                    title="Copiar fila"
                    aria-label={`Copiar fila: ${nombre}`}
                    className={BOTON_FILA}
                    onClick={() => onCopiar(i)}
                  >
                    <Copy aria-hidden className="h-4 w-4" />
                  </button>
                  {CN.test(cn) && (
                    <button
                      type="button"
                      title="Ver medicamento"
                      aria-label={`Ver medicamento: ${nombre}`}
                      className={BOTON_FILA}
                      onClick={() => onVer(cn)}
                    >
                      <Pill aria-hidden className="h-4 w-4" />
                    </button>
                  )}
                  {conDni && (
                    <button
                      type="button"
                      title="Ver DNI completo"
                      aria-label={`Ver DNI completo: ${nombre}`}
                      className={BOTON_FILA}
                      onClick={() => onDni(conDni)}
                    >
                      <Eye aria-hidden className="h-4 w-4" />
                    </button>
                  )}
                </span>
              </div>
            </th>
            {resto.map((j) => (
              <td
                key={j}
                className={`whitespace-nowrap ${esNumerica(tabla.columnas[j]!) ? 'text-right' : ''}`}
              >
                {fila[j]}
              </td>
            ))}
          </tr>
        );
      })}
    </tbody>
  );
});

/** Elegir qué columnas se ven (specs/025). La del medicamento siempre está. */
function ControlColumnas({
  columnas,
  visibles,
  onOcultas,
}: {
  columnas: string[];
  visibles: number[];
  onOcultas: (ocultas: string[]) => void;
}) {
  const ocultas = columnas.filter((_, i) => !visibles.includes(i));
  return (
    <details className="mb-3 rounded-xl border border-borde">
      <summary className="min-h-11 cursor-pointer px-3 py-2 font-semibold text-marca">Columnas</summary>
      <div className="border-t border-borde p-3">
        <div className="mb-2 flex flex-wrap gap-2">
          <Boton variante="contorno" tamano="sm" onClick={() => onOcultas(noEsenciales(columnas))}>
            Solo lo esencial
          </Boton>
          <Boton variante="contorno" tamano="sm" onClick={() => onOcultas([])}>
            Mostrar todas
          </Boton>
        </div>
        <fieldset className="grid max-h-60 gap-x-4 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
          <legend className="sr-only">Columnas a la vista</legend>
          {columnas.map((c, i) => (
            <label key={c} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0"
                checked={visibles.includes(i)}
                disabled={i === visibles[0]}
                onChange={(e) =>
                  onOcultas(e.target.checked ? ocultas.filter((x) => x !== c) : [...ocultas, c])
                }
              />
              {c}
            </label>
          ))}
        </fieldset>
      </div>
    </details>
  );
}

/** Ir a una página por su número (specs/025). El error lo guarda la tabla, que lo quita al cambiar de página. */
function IrAPagina({
  paginas,
  error,
  onError,
  onIr,
}: {
  paginas: number;
  error: boolean;
  onError: () => void;
  onIr: (pagina: number) => void;
}) {
  const id = useId();
  const [texto, setTexto] = useState('');
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const n = /^\d+$/.test(texto.trim()) ? Number(texto) : 0;
        if (n < 1 || n > paginas) return onError();
        setTexto('');
        onIr(n);
      }}
    >
      <label htmlFor={id}>Ir a la página</label>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        className={`min-h-11 w-20 rounded-lg border px-2 ${error ? 'border-noconforme' : 'border-borde-campo'}`}
        value={texto}
        aria-invalid={error || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => setTexto(e.target.value)}
      />
      <Boton type="submit" variante="texto">
        Ir
      </Boton>
      {error && (
        <span id={`${id}-error`} role="alert" className="font-semibold text-noconforme">
          Escribe un número entre 1 y {paginas}.
        </span>
      )}
    </form>
  );
}

/**
 * Tabla de un registro (specs/020): buscar, filtrar y ordenar en pantalla, copiar una fila y ver un medicamento.
 * `desde` y `hasta` son los del periodo con el que se cargó. Con otra `key` empieza sin filtros.
 * El medicamento va fijo a la izquierda y se pueden ocultar columnas (specs/025). Eso solo cambia lo que se pinta:
 * filtros, orden y copia usan siempre la tabla completa, en su orden oficial.
 */
export function TablaRegistro({
  tabla,
  desde,
  hasta,
  ocultas,
  onOcultas,
}: {
  tabla: Tabla;
  desde: string;
  hasta: string;
  /** Nombres de las columnas ocultas; la lista debe ser la misma mientras no cambien. */
  ocultas: string[];
  onOcultas: (ocultas: string[]) => void;
}) {
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const [orden, setOrden] = useState<Orden | null>(null);
  const [pagina, setPagina] = useState(1);
  const [errorPagina, setErrorPagina] = useState(false);
  const [copiando, setCopiando] = useState<number | null>(null);
  const [copiada, setCopiada] = useState(false);
  const [cn, setCn] = useState<string | null>(null);
  const [salidaDni, setSalidaDni] = useState<string | null>(null);
  const esAdmin = useAuth().tiene('admin');
  const marco = useRef<HTMLDivElement>(null);
  const textoRecuento = useRef<HTMLParagraphElement>(null);
  const textoPagina = useRef<HTMLSpanElement>(null);

  const indice = useMemo(() => indexar(tabla), [tabla]);
  const aplicados = useDeferredValue(filtros);
  const filas = useMemo(
    () => ordenar(tabla, filtrar(indice, aplicados), orden),
    [tabla, indice, aplicados, orden],
  );
  const paginas = Math.max(1, Math.ceil(filas.length / POR_PAGINA));
  const enPagina = useMemo(
    () => filas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA),
    [filas, pagina],
  );
  const activos = filtrosActivos(tabla.columnas, filtros);
  const visibles = useMemo(() => enPantalla(tabla.columnas, ocultas), [tabla, ocultas]);
  const nOcultas = tabla.columnas.length - visibles.length;

  const irA = (p: number) => {
    setPagina(p);
    setErrorPagina(false);
    if (marco.current) marco.current.scrollTop = 0;
  };
  const cambiar = (f: Filtros) => {
    setFiltros(f);
    irA(1);
  };
  /** En la primera y en la última, el botón pulsado se desactiva y perdería el foco: pasa al texto de la página. */
  const irConBoton = (p: number) => {
    irA(p);
    if (p === 1 || p === paginas) textoPagina.current?.focus();
  };
  /** El botón pulsado desaparece: el foco pasa al recuento; un campo de texto abriría el teclado en una tableta. */
  const quitar = (f: Filtros) => {
    cambiar(f);
    textoRecuento.current?.focus();
  };
  const cerrarCopia = useCallback((hecha?: boolean) => {
    setCopiando(null);
    if (hecha) setCopiada(true);
  }, []);
  const cerrarFicha = useCallback(() => setCn(null), []);
  const cerrarDni = useCallback(() => setSalidaDni(null), []);
  useEffect(() => {
    if (!copiada) return;
    const t = setTimeout(() => setCopiada(false), 4000);
    return () => clearTimeout(t);
  }, [copiada]);

  const fila = copiando === null ? null : tabla.filas[copiando]!;
  return (
    <Tarjeta titulo={tabla.nombre}>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Campo
          etiqueta="Buscar en toda la tabla"
          type="search"
          value={filtros.general}
          onChange={(e) => cambiar({ ...filtros, general: e.target.value })}
        />
        <p ref={textoRecuento} tabIndex={-1} role="status" className="py-2 text-sm font-medium">
          <span data-testid="recuento">
            {filas.length} de {tabla.filas.length} filas
          </span>
          {nOcultas > 0 && ` · ${nOcultas} ${nOcultas === 1 ? 'columna oculta' : 'columnas ocultas'}`}
          {orden && ` · ${textoOrden(tabla.columnas[orden.columna]!, orden.sentido)}`}
        </p>
        {activos.length > 0 && (
          <Boton variante="texto" onClick={() => quitar(SIN_FILTROS)}>
            Quitar filtros
          </Boton>
        )}
      </div>
      {activos.length > 0 && (
        <ul aria-label="Filtros activos" className="mb-3 flex flex-wrap gap-2">
          {activos.map(({ columna, nombre, texto }) => (
            <li key={columna ?? 'general'} className="max-w-full">
              <button
                type="button"
                title={`${nombre}: ${texto}`}
                aria-label={`Quitar el filtro ${nombre}: ${texto}`}
                className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-full border border-marca px-3 text-sm text-marca hover:bg-pedir-bg"
                onClick={() =>
                  quitar(
                    columna === null
                      ? { ...filtros, general: '' }
                      : { ...filtros, porColumna: { ...filtros.porColumna, [columna]: '' } },
                  )
                }
              >
                <span className="truncate">
                  {nombre}: {texto}
                </span>
                <X aria-hidden className="h-4 w-4 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {nOcultas > 0 && activos[0]?.columna === null && (
        <p className="mb-3 text-sm">La búsqueda incluye las columnas ocultas.</p>
      )}
      <ControlColumnas columnas={tabla.columnas} visibles={visibles} onOcultas={onOcultas} />
      <div
        ref={marco}
        className="@container max-h-[60vh] overflow-auto"
        // Chrome no desplaza un control que ya se ve en parte. Los botones, solo con teclado: con el ratón se moverían al
        // pulsarlos. Los campos de texto son `:focus-visible` también con el ratón, y ahí no molesta.
        onFocus={(e) => {
          if (e.target.matches(':focus-visible'))
            e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }}
      >
        <table className="tabla">
          <caption className="sr-only">
            {tabla.nombre}. Pulsa una cabecera para ordenar; debajo de cada una hay un filtro.
          </caption>
          <thead className="sticky top-0 z-20 border-b border-borde bg-superficie">
            <tr>
              {visibles.map((i, k) => {
                const c = tabla.columnas[i]!;
                const sentido = orden?.columna === i ? orden.sentido : null;
                return (
                  <CabeceraOrden
                    key={i}
                    nombre={c}
                    sentido={sentido}
                    // Fija: `w-px` y sin `nowrap` para que el ancho lo dé la celda del filtro, no el título.
                    className={`align-bottom ${
                      k === 0 ? 'sticky left-0 z-10 w-px bg-superficie px-1' : 'whitespace-nowrap'
                    } ${esNumerica(c) ? 'text-right' : 'text-left'}`}
                    classNameBoton={`[text-align:inherit] ${k === 0 ? '' : HUECO_FIJA}`}
                    onOrdenar={() => {
                      setOrden({ columna: i, sentido: sentido === 'asc' ? 'desc' : 'asc' });
                      irA(1);
                    }}
                  >
                    {activos.some((f) => f.columna === i) && (
                      <>
                        <Filter aria-hidden className="ml-1 inline h-4 w-4 fill-current text-marca" />
                        <span className="sr-only">con filtro</span>
                      </>
                    )}
                  </CabeceraOrden>
                );
              })}
            </tr>
            <tr>
              {visibles.map((i, k) => (
                <td key={i} className={k === 0 ? 'sticky left-0 z-10 bg-superficie p-0' : 'px-2 py-1'}>
                  <div className={k === 0 ? `p-1 ${ANCHO_FIJA}` : undefined}>
                    <input
                      type="search"
                      aria-label={`Filtrar por ${tabla.columnas[i]}`}
                      placeholder="Filtrar"
                      className={`min-h-11 w-full min-w-24 rounded-lg border px-2 ${k === 0 ? '' : HUECO_FIJA}`}
                      value={filtros.porColumna[i] ?? ''}
                      onChange={(e) =>
                        cambiar({ ...filtros, porColumna: { ...filtros.porColumna, [i]: e.target.value } })
                      }
                    />
                  </div>
                </td>
              ))}
            </tr>
          </thead>
          <Filas
            tabla={tabla}
            visibles={visibles}
            indices={enPagina}
            onCopiar={setCopiando}
            onVer={setCn}
            onDni={esAdmin ? setSalidaDni : null}
          />
        </table>
      </div>
      {filas.length === 0 && (
        <div className="mt-3">
          <Mensaje tipo="info">
            {tabla.filas.length ? 'No hay filas con estos filtros.' : 'No hay filas en este periodo.'}
          </Mensaje>
        </div>
      )}
      {paginas > 1 && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <Boton variante="texto" disabled={pagina <= 1} onClick={() => irConBoton(1)}>
            Primera
          </Boton>
          <Boton variante="texto" disabled={pagina <= 1} onClick={() => irConBoton(pagina - 1)}>
            Anterior
          </Boton>
          <span ref={textoPagina} tabIndex={-1} role="status">
            Página {pagina} de {paginas}
          </span>
          <Boton variante="texto" disabled={pagina >= paginas} onClick={() => irConBoton(pagina + 1)}>
            Siguiente
          </Boton>
          <Boton variante="texto" disabled={pagina >= paginas} onClick={() => irConBoton(paginas)}>
            Última
          </Boton>
          <IrAPagina paginas={paginas} error={errorPagina} onError={() => setErrorPagina(true)} onIr={irA} />
        </div>
      )}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--altura-barra)+24px)] z-50 flex justify-center"
      >
        {copiada && (
          <span className="rounded-xl bg-texto px-5 py-3 font-semibold text-superficie shadow-lg">
            Fila copiada
          </span>
        )}
      </div>
      {fila && (
        <DialogoCopia
          titulo="Copiar fila"
          aviso={`${nOcultas ? 'Se copian todas las columnas, también las ocultas. ' : ''}Al pegar, la hoja de cálculo puede quitar ceros a la izquierda. Si pasa, pon la columna en formato de texto.`}
          opciones={[
            { etiqueta: 'Para hoja de cálculo', texto: filaParaHoja(tabla.columnas, fila, false) },
            {
              etiqueta: 'Para hoja de cálculo con cabecera',
              texto: filaParaHoja(tabla.columnas, fila, true),
            },
            { etiqueta: 'Como texto', texto: filaComoTexto(tabla.columnas, fila) },
          ]}
          onCerrar={cerrarCopia}
        />
      )}
      {salidaDni && <DialogoDni salidaId={salidaDni} onCerrar={cerrarDni} />}
      {cn && (
        <FichaMedicamento
          cn={cn}
          desde={desde}
          hasta={hasta}
          onCerrar={cerrarFicha}
          onFiltrar={() => {
            cambiar({
              general: '',
              // Sin el 7.º dígito (de control): el mismo medicamento puede constar con 6 o con 7.
              porColumna: { [tabla.columnas.indexOf('CÓDIGO NACIONAL')]: cn.slice(0, 6) },
            });
            cerrarFicha();
          }}
        />
      )}
    </Tarjeta>
  );
}
