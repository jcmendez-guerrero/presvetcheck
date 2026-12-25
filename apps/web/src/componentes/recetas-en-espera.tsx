import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { normalizeText } from '@mmx/shared';
import { ApiError, post, put } from '../lib/api';
import { CN, fecha } from '../lib/textos';
import { Boton, Campo, Mensaje, Tarjeta } from './ui';

export interface RecetaEnEspera {
  recetaId: string;
  numero: string | null;
  fecha: string;
  entregadaEnParte: boolean;
  haLlegado: boolean;
  lineas: Array<{
    orden: number;
    cn: string | null;
    nombre: string;
    faltanEnvases: number;
    faltanUnidadesForma: number | null;
    situacion: 'recibido' | 'pedido' | 'sin_pedido';
  }>;
}

const SITUACION = {
  recibido: { texto: 'Ha llegado', clase: 'text-dispensar' },
  pedido: { texto: 'Pedido', clase: 'text-pedir' },
  sin_pedido: { texto: 'No consta pedido', clase: 'text-texto-atenuado' },
};

/** Recetas cuyo número, medicamento o código nacional contiene el texto, sin distinguir mayúsculas ni tildes. */
export function filtrarEnEspera(recetas: RecetaEnEspera[], texto: string): RecetaEnEspera[] {
  const t = normalizeText(texto);
  return recetas.filter((r) =>
    [r.numero, ...r.lineas.flatMap((l) => [l.nombre, l.cn])].some((v) => v && normalizeText(v).includes(t)),
  );
}

/** Recetas a la espera de pedido (specs/024): encontrarlas para completarlas, o dejar de esperarlas. */
export function RecetasEnEspera({ recetas }: { recetas: RecetaEnEspera[] }) {
  const qc = useQueryClient();
  const [filtro, setFiltro] = useState('');
  const [error, setError] = useState<string | null>(null);
  const visibles = filtro.trim() ? filtrarEnEspera(recetas, filtro) : recetas;

  const dejarDeEsperar = async (r: RecetaEnEspera, l: RecetaEnEspera['lineas'][number]) => {
    // Con la receta ya usada, dejar de esperar es renunciar: se cierra en vez de quedar a medias (specs/032).
    const renuncia = r.entregadaEnParte;
    const aviso = renuncia
      ? `¿El propietario no quiere ${l.nombre}? La receta ya se ha usado: no servirá para recogerlo más adelante. ` +
        'Se cancelará su pedido y, si es lo último que falta, la receta se cerrará y no se podrá deshacer.'
      : `¿Dejar de esperar ${l.nombre}? Se quitará de esta lista y se cancelará su pedido.`;
    if (!window.confirm(aviso)) return;
    setError(null);
    try {
      const linea = `/api/recetas/${r.recetaId}/lineas/${l.orden}`;
      await (renuncia ? put(`${linea}/no-querida`, { noQuerida: true }) : post(`${linea}/dejar-de-esperar`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Error');
    }
    await qc.invalidateQueries({ queryKey: ['pendientes'] });
  };

  return (
    <Tarjeta
      titulo={`Recetas a la espera de pedido (${recetas.length})`}
      subtitulo="Abre la receta para entregar lo que falta. «Ha llegado» no reserva existencias."
    >
      {error && <Mensaje tipo="error">{error}</Mensaje>}
      {recetas.length === 0 ? (
        <p>No hay recetas a la espera de pedido.</p>
      ) : (
        <Campo
          etiqueta="Buscar por número de receta, medicamento o código nacional"
          type="search"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        />
      )}
      {recetas.length > 0 && visibles.length === 0 && (
        <p className="mt-3" role="status">
          Ninguna receta coincide con la búsqueda.
        </p>
      )}
      <ul className="divide-y">
        {visibles.map((r) => (
          <li key={r.recetaId} className="py-3" data-testid="receta-en-espera">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Receta {r.numero ?? 'sin número'}</strong> · {fecha(r.fecha)}
                {r.entregadaEnParte && ' · entregada en parte'}
              </span>
              <Link
                to="/recetas/$id/resultado"
                params={{ id: r.recetaId }}
                className="font-semibold text-marca underline"
              >
                Abrir la receta
              </Link>
            </div>
            <ul>
              {r.lineas.map((l) => (
                <li key={l.orden} className="flex flex-wrap items-center justify-between gap-x-3">
                  <span>
                    {l.nombre}
                    {l.cn && ` · ${CN} ${l.cn}`} · {falta(l)} ·{' '}
                    <strong className={SITUACION[l.situacion].clase}>{SITUACION[l.situacion].texto}</strong>
                  </span>
                  <Boton
                    variante="texto"
                    aria-label={`${r.entregadaEnParte ? 'El propietario no quiere' : 'Ya no se espera'} ${l.nombre}`}
                    onClick={() => void dejarDeEsperar(r, l)}
                  >
                    {r.entregadaEnParte ? 'El propietario no lo quiere' : 'Ya no se espera'}
                  </Boton>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Tarjeta>
  );
}

function falta(l: RecetaEnEspera['lineas'][number]): string {
  const forma = l.faltanUnidadesForma !== null;
  const n = l.faltanUnidadesForma ?? l.faltanEnvases;
  const unidad = forma ? (n === 1 ? 'unidad' : 'unidades') : n === 1 ? 'envase' : 'envases';
  return `${n === 1 ? 'falta' : 'faltan'} ${n} ${unidad}`;
}
