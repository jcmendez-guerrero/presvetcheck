import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type { FichaMedicamento as Ficha, MovimientoFicha } from '@mmx/shared';
import { useFocusTrap } from '../lib/a11y';
import { get } from '../lib/api';
import { copiarAlPortapapeles } from '../lib/portapapeles';
import { datosFicha, fichaComoTexto, textoTotales } from '../lib/registros-tabla';
import { fecha } from '../lib/textos';
import { CopiaManual } from './dialogo-copia';
import { Boton, Cargando, Mensaje } from './ui';

const TIPO: Record<MovimientoFicha['tipo'], string> = {
  entrada: 'Entrada',
  salida_con_receta: 'Salida con receta',
  salida_presencial: 'Salida sin receta (presencial)',
  salida_online: 'Salida sin receta (online)',
  baja: 'Baja',
  anulacion_baja: 'Anulación de baja',
  alta: 'Alta justificada',
  anulacion_alta: 'Anulación de alta',
};

/**
 * Ficha de un medicamento desde Registros (specs/020): datos del catálogo y movimientos del periodo por lote.
 * `onCerrar` debe ser estable: de él depende la trampa de foco.
 */
export function FichaMedicamento({
  cn,
  desde,
  hasta,
  onCerrar,
  onFiltrar,
}: {
  cn: string;
  desde: string;
  hasta: string;
  onCerrar: () => void;
  onFiltrar: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true, onCerrar);
  const q = useQuery({
    queryKey: ['ficha-medicamento', cn, desde, hasta],
    queryFn: ({ signal }) =>
      get<Ficha>(`/api/registros/medicamento/${cn}?desde=${desde}&hasta=${hasta}`, signal),
  });
  const [copia, setCopia] = useState<'ok' | 'manual' | null>(null);
  const f = q.data;
  const copiar = async (boton: HTMLElement) => {
    const ok = await copiarAlPortapapeles(fichaComoTexto(f!));
    // El método alternativo de copia se lleva el foco fuera del panel.
    if (ok) boton.focus();
    setCopia(ok ? 'ok' : 'manual');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40" onClick={onCerrar}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Ficha del medicamento"
        className="absolute inset-y-0 right-0 flex w-full flex-col gap-4 overflow-auto bg-superficie p-5 text-texto shadow-2xl sm:w-[36rem]"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2
              tabIndex={-1}
              data-autofocus
              className="text-xl font-bold text-marca outline-none dark:text-acento"
            >
              {f?.nombre || `Código nacional ${cn}`}
            </h2>
            <p className="text-sm text-texto-muted">
              Movimientos del {fecha(desde)} al {fecha(hasta)}
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar la ficha"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg"
            onClick={onCerrar}
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </header>

        {q.isPending && <Cargando />}
        {q.isError && (
          <Mensaje tipo="error">
            No se han podido cargar los datos del medicamento.{' '}
            <Boton variante="texto" onClick={() => void q.refetch()}>
              Reintentar
            </Boton>
          </Mensaje>
        )}
        {f && (
          <>
            {!f.catalogo && (
              <Mensaje tipo="aviso">
                Este medicamento no figura en el catálogo actual. Se muestran los datos de los movimientos.
              </Mensaje>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {datosFicha(f).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="font-medium">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-3">
              <Boton variante="secundario" tamano="sm" onClick={onFiltrar}>
                Filtrar la tabla por este medicamento
              </Boton>
              <Boton variante="secundario" tamano="sm" onClick={(e) => void copiar(e.currentTarget)}>
                Copiar ficha
              </Boton>
              <span role="status" className="self-center text-sm font-semibold text-dispensar">
                {copia === 'ok' && 'Ficha copiada'}
              </span>
            </div>
            {copia === 'manual' && <CopiaManual texto={fichaComoTexto(f)} />}
            <Mensaje tipo="info">
              Son los movimientos registrados en este periodo, no el stock actual.
            </Mensaje>
            {f.lotes.length === 0 && <p>No hay movimientos en este periodo.</p>}
            {f.lotes.map((l) => (
              <section key={l.lote} className="rounded-xl border border-borde p-3">
                <h3 className="font-bold">{l.lote ? `Lote ${l.lote}` : 'Sin lote'}</h3>
                <p className="text-sm">Caducidad: {l.caducidades.map(fecha).join(', ') || '—'}</p>
                <p className="text-sm font-medium">Total: {textoTotales(l.totales)}</p>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-borde text-left">
                        {['Fecha', 'Movimiento', 'Unidades', 'Referencia'].map((c) => (
                          <th key={c} scope="col" className="p-1">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {l.movimientos.map((m, i) => (
                        <tr key={i} className="border-t border-borde">
                          <td className="whitespace-nowrap p-1">{fecha(m.fecha)}</td>
                          <td className="p-1">
                            {TIPO[m.tipo]}
                            {m.importado && ' · importado'}
                            {m.anulado && <strong> · Anulada, no cuenta</strong>}
                          </td>
                          <td className="p-1">{m.unidadesTexto ?? m.unidades}</td>
                          <td className="p-1">{m.referencia ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
            {f.lotes.length > 0 && (
              <p className="font-semibold">Total del periodo: {textoTotales(f.totales)}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
