import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Granularidad } from '@mmx/shared';
import { PRIMEROS, numero, primeros } from '../lib/analisis';
import { fecha } from '../lib/textos';
import { Boton } from './ui';

/** Gráficos del panel de análisis (specs/026): la cifra es el dato; el dibujo solo ayuda a comparar. */

export interface FilaBarras {
  clave: string;
  nombre: string;
  detalle?: string | null;
  /** Cifras de la fila; la primera ordena y, si no se indica otra cosa, da el largo de la barra. */
  valores: number[];
  textos: string[];
}

const Barra = ({ parte }: { parte: number }) => (
  <span aria-hidden className="mt-1 block h-2 w-full">
    <span
      className="block h-full rounded-r bg-marca dark:bg-acento"
      style={{ width: `${Math.min(100, parte * 100)}%` }}
    />
  </span>
);

/**
 * Tabla con barras desde cero: diez primeras filas, el resto en «Otros» y «Ver todos». Con `alFiltrar`, el nombre es
 * un botón que aplica el filtro. `barraPorCifra`: una barra en cada columna, todas a la misma escala.
 */
export function TablaBarras({
  titulo,
  columnas,
  filas,
  sumar,
  finales = [],
  activa,
  alFiltrar,
  barraPorCifra = false,
}: {
  titulo: string;
  columnas: string[];
  filas: FilaBarras[];
  /** Textos de «Otros» a partir de las filas que agrupa. */
  sumar: (resto: FilaBarras[]) => Pick<FilaBarras, 'valores' | 'textos'>;
  /** Filas fijas al final («Sin identificar», «Otras localidades»): no se filtra por ellas. */
  finales?: FilaBarras[];
  activa?: string | undefined;
  alFiltrar?: (clave: string) => void;
  barraPorCifra?: boolean;
}) {
  const [todos, setTodos] = useState(false);
  const { visibles, resto } = primeros(filas, todos);
  const otros: FilaBarras[] = resto.length
    ? [{ clave: '_otros', nombre: `Otros (${numero(resto.length)})`, ...sumar(resto) }]
    : [];
  const maximo = Math.max(
    1,
    ...[...visibles, ...finales].flatMap((f) => (barraPorCifra ? f.valores : f.valores.slice(0, 1))),
  );
  const nombre = (f: FilaBarras, filtra: boolean): ReactNode => {
    const texto = (
      <>
        <span className="block break-words font-medium">{f.nombre}</span>
        {f.detalle && <span className="block text-xs text-texto-atenuado">{f.detalle}</span>}
      </>
    );
    if (!filtra || !alFiltrar) return <span className="block py-1">{texto}</span>;
    return (
      <button
        type="button"
        aria-pressed={activa === f.clave}
        title={`Filtrar por ${f.nombre}`}
        onClick={() => alFiltrar(f.clave)}
        className={`flex min-h-11 w-full cursor-pointer flex-col justify-center rounded-lg px-1 text-left hover:bg-pedir-bg hover:underline dark:hover:bg-white/5 ${
          activa === f.clave ? 'bg-pedir-bg dark:bg-white/10' : ''
        }`}
      >
        {texto}
      </button>
    );
  };
  const fila = (f: FilaBarras, filtra: boolean, conBarra = true) => (
    <tr key={f.clave} className="border-t border-borde align-top">
      <th scope="row" className="py-1.5 pr-1 text-left font-normal sm:pr-3">
        {nombre(f, filtra)}
        {!barraPorCifra && conBarra && <Barra parte={f.valores[0]! / maximo} />}
      </th>
      {f.textos.map((t, i) => (
        <td key={columnas[i + 1]} className="py-2.5 pl-1 text-right tabular-nums sm:pl-2">
          {t}
          {barraPorCifra && conBarra && <Barra parte={f.valores[i]! / maximo} />}
        </td>
      ))}
    </tr>
  );
  return (
    <div>
      <table className="w-full table-fixed text-sm">
        <caption className="sr-only">{titulo}</caption>
        <thead>
          <tr className="align-bottom text-[11px] text-texto-atenuado sm:text-xs">
            {columnas.map((c, i) => (
              <th
                key={c}
                scope="col"
                className={`pb-1 font-semibold ${i ? 'w-16 pl-1 text-right sm:w-24 sm:pl-2' : 'text-left'}`}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibles.map((f) => fila(f, true))}
          {/* «Otros» no lleva barra: reúne muchas filas y encogería las demás. */}
          {otros.map((f) => fila(f, false, false))}
          {finales.map((f) => fila(f, false))}
        </tbody>
      </table>
      {filas.length > PRIMEROS && (
        <Boton variante="texto" className="mt-1" aria-expanded={todos} onClick={() => setTodos(!todos)}>
          {todos ? 'Ver solo los diez primeros' : `Ver todos (${numero(filas.length)})`}
        </Boton>
      )}
    </div>
  );
}

const ALTO = 200;
const MARGEN = { arriba: 10, derecha: 10, abajo: 24, izquierda: 44 };
/** Máximo redondo para el eje: 1, 2 o 5 por una potencia de diez. */
const techo = (n: number) => {
  const p = 10 ** Math.floor(Math.log10(Math.max(n, 1)));
  return [1, 2, 5, 10].map((k) => k * p).find((x) => x >= n)!;
};
const TRAMO: Record<Granularidad, string> = { dia: 'Día', semana: 'Semana del', mes: 'Mes' };
const MES = new Intl.DateTimeFormat('es-ES', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const textoTramo = (t: string, g: Granularidad) =>
  g === 'mes' ? MES.format(new Date(`${t}T00:00:00Z`)) : fecha(t);

/** Dos series por color, trazo y marca (nunca solo color), en un único eje desde cero. */
const ESTILO = [
  { linea: 'stroke-marca dark:stroke-acento', relleno: 'fill-marca dark:fill-acento', trazo: undefined },
  { linea: 'stroke-dorado', relleno: 'fill-dorado', trazo: '6 4' },
] as const;
function Marca({ serie, x, y }: { serie: number; x: number; y: number }) {
  const c = `${ESTILO[serie]!.relleno} stroke-superficie`;
  return serie ? (
    <rect x={x - 4} y={y - 4} width={8} height={8} className={c} strokeWidth={1.5} />
  ) : (
    <circle cx={x} cy={y} r={4.5} className={c} strokeWidth={1.5} />
  );
}

export function Evolucion({
  titulo,
  series,
  puntos,
  granularidad,
}: {
  titulo: string;
  series: [string, string];
  puntos: { tramo: string; valores: [number, number] }[];
  granularidad: Granularidad;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(600);
  const [sobre, setSobre] = useState<number | null>(null);
  const idTabla = useId();
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setAncho(Math.max(240, e!.contentRect.width)));
    o.observe(caja.current!);
    return () => o.disconnect();
  }, []);

  const max = techo(Math.max(...puntos.flatMap((p) => p.valores)));
  const util = ancho - MARGEN.izquierda - MARGEN.derecha;
  const alto = ALTO - MARGEN.arriba - MARGEN.abajo;
  const x = (i: number) =>
    MARGEN.izquierda + (puntos.length > 1 ? (i / (puntos.length - 1)) * util : util / 2);
  const y = (v: number) => MARGEN.arriba + alto - (v / max) * alto;
  const marcas = max >= 2 ? [0, max / 2, max] : [0, max];
  const elegido = sobre === null ? undefined : puntos[sobre];

  return (
    <div>
      <ul aria-hidden className="mb-1 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {series.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <svg width={28} height={12}>
              <line
                x1={0}
                x2={28}
                y1={6}
                y2={6}
                strokeWidth={2}
                className={ESTILO[i]!.linea}
                strokeDasharray={ESTILO[i]!.trazo}
              />
              <Marca serie={i} x={14} y={6} />
            </svg>
            {s}
          </li>
        ))}
      </ul>
      <div ref={caja} className="relative">
        <svg
          role="img"
          aria-label={`${titulo}. Las cifras están en la tabla.`}
          aria-describedby={idTabla}
          width={ancho}
          height={ALTO}
          className="block max-w-full touch-pan-y"
          onPointerMove={(e) => {
            const px = e.clientX - e.currentTarget.getBoundingClientRect().left - MARGEN.izquierda;
            const i = Math.round((px / util) * (puntos.length - 1));
            setSobre(Math.max(0, Math.min(puntos.length - 1, i)));
          }}
          onPointerLeave={() => setSobre(null)}
        >
          {marcas.map((m) => (
            <g key={m}>
              <line
                x1={MARGEN.izquierda}
                x2={ancho - MARGEN.derecha}
                y1={y(m)}
                y2={y(m)}
                className="stroke-borde"
              />
              <text
                x={MARGEN.izquierda - 8}
                y={y(m) + 4}
                textAnchor="end"
                className="fill-texto-atenuado text-[11px]"
              >
                {numero(m)}
              </text>
            </g>
          ))}
          {[0, puntos.length - 1]
            .filter((i, k) => k === 0 || i > 0)
            .map((i, k) => (
              <text
                key={i}
                x={k ? ancho - MARGEN.derecha : puntos.length > 1 ? MARGEN.izquierda : x(0)}
                y={ALTO - 6}
                textAnchor={k ? 'end' : puntos.length > 1 ? 'start' : 'middle'}
                className="fill-texto-atenuado text-[11px]"
              >
                {textoTramo(puntos[i]!.tramo, granularidad)}
              </text>
            ))}
          {elegido && (
            <line
              x1={x(sobre!)}
              x2={x(sobre!)}
              y1={MARGEN.arriba}
              y2={MARGEN.arriba + alto}
              className="stroke-texto-atenuado"
            />
          )}
          {series.map((s, k) => (
            <g key={s}>
              <polyline
                fill="none"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeDasharray={ESTILO[k]!.trazo}
                className={ESTILO[k]!.linea}
                points={puntos.map((p, i) => `${x(i)},${y(p.valores[k]!)}`).join(' ')}
              />
              {/* Con muchos tramos, solo la marca del elegido: una por punto taparía la línea. */}
              {puntos.map((p, i) =>
                puntos.length <= 14 || i === sobre ? (
                  <Marca key={p.tramo} serie={k} x={x(i)} y={y(p.valores[k]!)} />
                ) : null,
              )}
            </g>
          ))}
        </svg>
        {elegido && (
          <div
            aria-hidden
            className={`pointer-events-none absolute top-0 rounded-lg bg-mmx-noche px-3 py-2 text-xs text-white shadow-lg ring-1 ring-white/10 ${
              x(sobre!) > ancho / 2 ? 'left-12' : 'right-2'
            }`}
          >
            <p className="font-semibold">{textoTramo(elegido.tramo, granularidad)}</p>
            {series.map((s, k) => (
              <p key={s}>
                {s}: <span className="font-semibold">{numero(elegido.valores[k]!)}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="mt-1 text-sm">
        <summary
          id={idTabla}
          className="flex min-h-11 cursor-pointer items-center font-semibold text-marca underline dark:text-acento"
        >
          Ver las cifras en una tabla
        </summary>
        <div className="max-h-80 overflow-y-auto" tabIndex={0} role="region" aria-label={`Tabla: ${titulo}`}>
          <table className="w-full">
            <caption className="sr-only">{titulo}</caption>
            <thead>
              <tr className="text-xs text-texto-atenuado">
                <th scope="col" className="py-1 text-left">
                  {TRAMO[granularidad]}
                </th>
                {series.map((s) => (
                  <th key={s} scope="col" className="py-1 pl-2 text-right">
                    {s}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {puntos.map((p) => (
                <tr key={p.tramo} className="border-t border-borde">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {textoTramo(p.tramo, granularidad)}
                  </th>
                  {p.valores.map((v, k) => (
                    <td key={series[k]} className="py-1.5 pl-2 text-right tabular-nums">
                      {numero(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
