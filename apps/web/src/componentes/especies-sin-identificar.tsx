import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { ConciliacionEspecies } from '@mmx/shared';
import { ApiError, get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fecha } from '../lib/textos';
import { SelectorEspecie } from './selector-especie';
import { Boton, Mensaje, Tarjeta } from './ui';

const salidas = (n: number) => `${n} ${n === 1 ? 'salida' : 'salidas'}`;

/** Especies escritas en salidas anteriores que CIMAVet no reconoce (specs/037). Solo la veterinaria responsable. */
export function EspeciesSinIdentificar() {
  const puede = useAuth().tiene('veterinaria_responsable');
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['especies-conciliacion'],
    queryFn: () => get<ConciliacionEspecies>('/api/especies/conciliacion'),
    enabled: puede,
    staleTime: 0,
  });
  const [texto, setTexto] = useState<string | null>(null);
  const [especieId, setEspecieId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!puede) return null;

  const abrir = (t: string | null, id: number | null = null) => {
    setTexto(t);
    setEspecieId(id);
    setError(null);
  };
  const asignar = async (t: string, id: number | null) => {
    setError(null);
    try {
      await post('/api/especies/conciliacion', { texto: t, especieId: id });
      abrir(null);
      // Cambia la especie en registros, Análisis y pendientes.
      await qc.invalidateQueries();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se ha podido guardar');
    }
  };
  const formulario = (
    <div className="mt-2 grid gap-2">
      <SelectorEspecie
        etiqueta={`Especie para «${texto}»`}
        valor={especieId}
        onElegir={(e) => setEspecieId(e?.id ?? null)}
      />
      <div className="flex gap-2">
        <Boton disabled={especieId === null} onClick={() => void asignar(texto!, especieId)}>
          Guardar
        </Boton>
        <Boton variante="texto" onClick={() => abrir(null)}>
          Cancelar
        </Boton>
      </div>
    </div>
  );
  const { pendientes = [], asignadas = [] } = q.data ?? {};

  return (
    <Tarjeta
      titulo={`Especies sin identificar${q.data ? ` (${pendientes.length})` : ''}`}
      subtitulo="Especies escritas en salidas anteriores que CIMAVet no reconoce. Al asignarlas, los registros y Análisis usan el nombre de CIMAVet; la salida guardada no cambia."
    >
      {error && <Mensaje tipo="error">{error}</Mensaje>}
      {q.isError && (
        <Mensaje tipo="error">
          No se han podido cargar las especies.{' '}
          <Boton variante="texto" onClick={() => void q.refetch()}>
            Reintentar
          </Boton>
        </Mensaje>
      )}
      {q.data && !pendientes.length && <Mensaje tipo="info">No hay especies sin identificar.</Mensaje>}
      <ul className="divide-y">
        {pendientes.map((p) => (
          <li key={p.texto} className="py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                «{p.texto}» · {salidas(p.salidas)}
              </span>
              <Boton
                variante="secundario"
                tamano="sm"
                aria-label={`Asignar especie a «${p.texto}»`}
                onClick={() => abrir(p.texto)}
              >
                Asignar especie
              </Boton>
            </div>
            {texto === p.texto && formulario}
          </li>
        ))}
      </ul>
      {asignadas.length > 0 && (
        <details className="mt-3">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-marca">
            Especies asignadas ({asignadas.length})
          </summary>
          <ul className="divide-y">
            {asignadas.map((a) => (
              <li key={a.texto} className="py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    «{a.texto}» → <strong>{a.especie.nombre}</strong> · {salidas(a.salidas)}
                  </span>
                  <span className="flex gap-2">
                    <Boton
                      variante="secundario"
                      tamano="sm"
                      aria-label={`Cambiar la especie de «${a.texto}»`}
                      onClick={() => abrir(a.texto, a.especie.id)}
                    >
                      Cambiar
                    </Boton>
                    <Boton
                      variante="texto"
                      tamano="sm"
                      aria-label={`Quitar la especie de «${a.texto}»`}
                      onClick={() => void asignar(a.texto, null)}
                    >
                      Quitar
                    </Boton>
                  </span>
                </div>
                <ul className="text-sm text-texto-atenuado">
                  {a.historial.map((h, i) => (
                    <li key={i}>
                      {fecha(h.fecha.slice(0, 10))} · {h.por} · {h.especie?.nombre ?? 'Asignación retirada'}
                    </li>
                  ))}
                </ul>
                {texto === a.texto && formulario}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Tarjeta>
  );
}
