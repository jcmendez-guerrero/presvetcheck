import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Eye, Pill } from 'lucide-react';
import {
  SIN_FILTROS,
  filaComoTexto,
  filaParaHoja,
  filtrar,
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
import { Boton, Campo, Mensaje, Tarjeta } from './ui';

const POR_PAGINA = 100;
const CN = /^\d{6,7}$/;
const ACCIONES = 'sticky left-0 bg-superficie p-1';
const BOTON_FILA =
  'inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg text-marca hover:bg-pedir-bg dark:hover:bg-pedir-bg/20';

/** Filas de la página. Memorizado: escribir en un filtro no vuelve a pintarlas hasta que cambia el resultado. */
const Filas = memo(function Filas({
  tabla,
  indices,
  onCopiar,
  onVer,
  onDni,
}: {
  tabla: Tabla;
  indices: number[];
  onCopiar: (fila: number) => void;
  onVer: (cn: string) => void;
  /** Solo administración (specs/023). */
  onDni: ((salidaId: string) => void) | null;
}) {
  const iCn = tabla.columnas.indexOf('CÓDIGO NACIONAL');
  const iNombre = tabla.columnas.findIndex((c) => c === 'NOMBRE DEL FÁRMACO' || c === 'MEDICAMENTO');
  return (
    <tbody>
      {indices.map((i) => {
        const fila = tabla.filas[i]!;
        const cn = String(fila[iCn] ?? '').trim();
        const nombre = String(fila[iNombre] ?? '') || `fila ${i + 1}`;
        const conDni = onDni && tabla.salidasConDni?.[i];
        return (
          <tr key={i} className="border-t border-borde">
            <td className={`${ACCIONES} whitespace-nowrap`}>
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
            </td>
            {fila.map((v, j) => (
              <td key={j} className="whitespace-nowrap p-1">
                {v}
              </td>
            ))}
          </tr>
        );
      })}
    </tbody>
  );
});

/**
 * Tabla de un registro (specs/020): buscar, filtrar y ordenar en pantalla, copiar una fila y ver un medicamento.
 * `desde` y `hasta` son los del periodo con el que se cargó. Con otra `key` empieza sin filtros.
 */
export function TablaRegistro({ tabla, desde, hasta }: { tabla: Tabla; desde: string; hasta: string }) {
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const [orden, setOrden] = useState<Orden | null>(null);
  const [pagina, setPagina] = useState(1);
  const [copiando, setCopiando] = useState<number | null>(null);
  const [copiada, setCopiada] = useState(false);
  const [cn, setCn] = useState<string | null>(null);
  const [salidaDni, setSalidaDni] = useState<string | null>(null);
  const esAdmin = useAuth().tiene('admin');
  const marco = useRef<HTMLDivElement>(null);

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
  const conFiltros = !!filtros.general || Object.values(filtros.porColumna).some(Boolean);

  const irA = (p: number) => {
    setPagina(p);
    if (marco.current) marco.current.scrollTop = 0;
  };
  const cambiar = (f: Filtros) => {
    setFiltros(f);
    irA(1);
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
        <p role="status" data-testid="recuento" className="py-2 text-sm font-medium">
          {filas.length} de {tabla.filas.length} filas
        </p>
        {conFiltros && (
          <Boton variante="texto" onClick={() => cambiar(SIN_FILTROS)}>
            Quitar filtros
          </Boton>
        )}
      </div>
      <div ref={marco} className="max-h-[60vh] overflow-auto">
        <table className="text-xs">
          <caption className="sr-only">
            {tabla.nombre}. Pulsa una cabecera para ordenar; debajo de cada una hay un filtro.
          </caption>
          <thead className="sticky top-0 z-20 border-b border-borde bg-superficie text-texto">
            <tr>
              <th scope="col" className={ACCIONES}>
                Acciones
              </th>
              {tabla.columnas.map((c, i) => {
                const sentido = orden?.columna === i ? orden.sentido : null;
                return (
                  <th
                    key={i}
                    scope="col"
                    className="whitespace-nowrap p-1 text-left align-bottom"
                    aria-sort={sentido === 'asc' ? 'ascending' : sentido ? 'descending' : 'none'}
                  >
                    <button
                      type="button"
                      className="min-h-9 cursor-pointer font-semibold hover:underline"
                      onClick={() => {
                        setOrden({ columna: i, sentido: sentido === 'asc' ? 'desc' : 'asc' });
                        irA(1);
                      }}
                    >
                      {c} <span aria-hidden>{sentido === 'asc' ? '↑' : sentido ? '↓' : '↕'}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
            <tr>
              <td className={ACCIONES} />
              {tabla.columnas.map((c, i) => (
                <td key={i} className="p-1">
                  <input
                    type="search"
                    aria-label={`Filtrar por ${c}`}
                    placeholder="Filtrar"
                    className="min-h-9 w-full min-w-24 rounded-lg border border-borde bg-superficie px-2 text-texto"
                    value={filtros.porColumna[i] ?? ''}
                    onChange={(e) =>
                      cambiar({ ...filtros, porColumna: { ...filtros.porColumna, [i]: e.target.value } })
                    }
                  />
                </td>
              ))}
            </tr>
          </thead>
          <Filas
            tabla={tabla}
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
          <span>
            Página {pagina} de {paginas}
          </span>
          <Boton variante="texto" disabled={pagina <= 1} onClick={() => irA(pagina - 1)}>
            Anterior
          </Boton>
          <Boton variante="texto" disabled={pagina >= paginas} onClick={() => irA(pagina + 1)}>
            Siguiente
          </Boton>
        </div>
      )}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center">
        {copiada && (
          <span className="rounded-xl bg-mmx-noche px-5 py-3 font-semibold text-white shadow-lg">
            Fila copiada
          </span>
        )}
      </div>
      {fila && (
        <DialogoCopia
          titulo="Copiar fila"
          aviso="Al pegar, la hoja de cálculo puede quitar ceros a la izquierda. Si pasa, pon la columna en formato de texto."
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
