import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { normalizeText, type EspecieOfrecidaDto } from '@mmx/shared';
import { get } from '../lib/api';
import { Boton, Etiqueta, Mensaje } from './ui';

/** Especies de destino de CIMAVet que se pueden elegir (specs/037). */
export const useEspecies = () =>
  useQuery({
    queryKey: ['especies'],
    queryFn: () => get<EspecieOfrecidaDto[]>('/api/especies'),
    staleTime: 60 * 60_000,
  });

/** Las que contienen lo buscado, sin contar tildes ni mayúsculas. La elegida no desaparece de la lista. */
export function filtrarEspecies(especies: EspecieOfrecidaDto[], busqueda: string, elegida: number | null) {
  const t = normalizeText(busqueda);
  return especies.filter((e) => e.id === elegida || normalizeText(e.nombre).includes(t));
}

/** Elige una especie de la lista de CIMAVet: habituales primero y búsqueda por parte del nombre. */
export function SelectorEspecie({
  etiqueta,
  info,
  valor,
  nombre,
  vacio = '(Elegir)',
  onElegir,
}: {
  etiqueta: string;
  info?: string | undefined;
  valor: number | null;
  /** Nombre guardado, por si CIMAVet ha retirado la especie elegida. */
  nombre?: string | null | undefined;
  vacio?: string;
  onElegir: (e: EspecieOfrecidaDto | null) => void;
}) {
  const q = useEspecies();
  const [busqueda, setBusqueda] = useState('');
  const todas = q.data ?? [];
  const visibles = filtrarEspecies(todas, busqueda, valor);
  const grupos = [
    ['Habituales', visibles.filter((e) => e.habitual)],
    ['Todas', visibles.filter((e) => !e.habitual)],
  ] as const;
  const encontradas = filtrarEspecies(todas, busqueda, null);

  return (
    <div className="flex flex-col gap-2 text-sm">
      <label className="flex flex-col gap-1">
        <Etiqueta texto={etiqueta} info={info} />
        <select
          data-testid="especie"
          className="min-h-11 rounded-lg border border-borde-campo bg-superficie px-2 text-texto"
          value={valor ?? ''}
          onChange={(e) => onElegir(todas.find((x) => x.id === Number(e.target.value)) ?? null)}
        >
          <option value="">{q.isLoading ? 'Cargando especies…' : vacio}</option>
          {valor !== null && !todas.some((e) => e.id === valor) && (
            <option value={valor}>{nombre ?? 'Especie guardada'}</option>
          )}
          {grupos.map(
            ([titulo, especies]) =>
              especies.length > 0 && (
                <optgroup key={titulo} label={titulo}>
                  {especies.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nombre}
                    </option>
                  ))}
                </optgroup>
              ),
          )}
        </select>
      </label>
      {todas.length > 0 && (
        <input
          type="search"
          aria-label="Buscar especie"
          placeholder="Buscar especie…"
          className="min-h-11 rounded-lg border border-borde-campo bg-superficie px-3 text-texto"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
      )}
      {busqueda && (
        <p role="status" className="text-texto-atenuado">
          {encontradas.length === 0
            ? 'Ninguna especie coincide con la búsqueda.'
            : `${encontradas.length} ${encontradas.length === 1 ? 'especie' : 'especies'} en la lista.`}
        </p>
      )}
      {q.isError && (
        <Mensaje tipo="error">
          No se ha podido cargar la lista de especies.{' '}
          <Boton variante="texto" onClick={() => void q.refetch()}>
            Reintentar
          </Boton>
        </Mensaje>
      )}
      {q.isSuccess && !todas.length && (
        <Mensaje tipo="aviso">Aún no se han cargado las especies de CIMAVet. Avisa a administración.</Mensaje>
      )}
    </div>
  );
}
