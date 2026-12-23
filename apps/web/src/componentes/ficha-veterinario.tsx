import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  BuscarContactosRespuesta,
  CampoDeFicha,
  ContactoEncontrado,
  EntidadContacto,
  VeterinarioConocido,
} from '@mmx/shared';
import { ApiError, get, post } from '../lib/api';
import { AYUDA } from '../lib/ayudas';
import { MIN_LETRAS_BUSQUEDA, PAUSA_BUSQUEDA_MS } from '../lib/busqueda';
import {
  ETIQUETA_CAMPO_FICHA,
  consta,
  distintos,
  editar,
  huecos,
  propuestasDe,
  rellenar,
  sigueElegido,
  type DatosVeterinario,
  type PropuestaFicha,
} from '../lib/ficha-veterinario';
import { Boton, Campo, Info, Mensaje } from './ui';

type Cambiar = (f: (v: DatosVeterinario) => DatosVeterinario) => void;

const conocido = (numColegiado: string, colegio: string | null) =>
  post<{ veterinario: VeterinarioConocido | null }>('/api/veterinarios/conocido', { numColegiado, colegio });

/** Campo del veterinario que puede venir de su ficha: mientras no conste en la receta, lo dice. */
export function CampoDeVeterinario({
  campo,
  v,
  cambiar,
  ...p
}: {
  campo: CampoDeFicha;
  v: DatosVeterinario;
  cambiar: Cambiar;
  etiqueta: string;
  info: string;
  dudoso?: boolean;
  ayuda?: string | undefined;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Campo
        {...p}
        value={v[campo] ?? ''}
        onChange={(e) => {
          const valor = e.target.value.trim() === '' ? null : e.target.value;
          cambiar((x) => editar(x, campo, valor));
        }}
      />
      {v.deFicha?.includes(campo) && (
        <div className="flex flex-wrap items-center gap-x-3 text-sm" data-testid={`de-ficha-${campo}`}>
          <span className="font-semibold text-sustituir">
            No consta en la receta <Info texto={AYUDA.deFicha} />
          </span>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={false}
              onChange={() => cambiar((x) => consta(x, campo))}
            />
            Consta en la receta
          </label>
        </div>
      )}
    </div>
  );
}

/** Lo que ya se sabe del veterinario, para rellenar los campos vacíos (specs/027). Nunca escribe sin que se pida. */
export function FichaVeterinario({
  v,
  cambiar,
  numFijo,
}: {
  v: DatosVeterinario;
  cambiar: Cambiar;
  /** El número de colegiado ya no se puede cambiar (registro posterior a la dispensación). */
  numFijo: boolean;
}) {
  const num = v.numColegiado?.trim() ?? '';
  const colegio = v.colegio?.trim() || null;
  const clave = JSON.stringify([num, colegio]);
  const [estable, setEstable] = useState(clave);
  useEffect(() => {
    const t = setTimeout(() => setEstable(clave), PAUSA_BUSQUEDA_MS);
    return () => clearTimeout(t);
  }, [clave]);
  const q = useQuery({
    queryKey: ['veterinario-conocido', num, colegio],
    queryFn: async () => (await conocido(num, colegio)).veterinario,
    enabled: num !== '' && clave === estable,
    retry: false,
  });
  const [ultimo, setUltimo] = useState<{
    nombre: string;
    num: string;
    propuestas: PropuestaFicha[];
  } | null>(null);
  const elegido = ultimo && sigueElegido(ultimo, num) ? ultimo : null;
  const propuestas = elegido?.propuestas ?? (q.data ? propuestasDe(q.data, v) : []);
  const rellenables = propuestas.filter((p) => huecos(v, p).length > 0);
  const primera = propuestas[0];
  // Con varias clínicas y ninguna en la receta no hay nada que contradiga la clínica.
  const difieren = primera ? distintos(v, primera) : [];
  const identidad = primera
    ? (['nombre', 'numColegiado'] as const).filter(
        (k) => primera[k]?.trim() && !v[k]?.trim() && !(k === 'numColegiado' && numFijo),
      )
    : [];

  return (
    <div className="flex flex-col gap-2 sm:col-span-2" data-testid="ficha-veterinario">
      {primera && (rellenables.length > 0 || difieren.length > 0 || identidad.length > 0) && (
        <div className="flex flex-col gap-2 rounded-xl border border-borde p-3 text-sm">
          <p className="font-semibold">
            {elegido ? 'Contacto elegido' : 'Veterinario ya conocido'}: {elegido?.nombre ?? q.data?.nombre}
          </p>
          {identidad.map((k) => (
            <Boton
              key={k}
              variante="contorno"
              tamano="sm"
              className="self-start"
              onClick={() => cambiar((x) => ({ ...x, [k]: primera[k] ?? null }))}
            >
              Consta en la receta: {ETIQUETA_CAMPO_FICHA[k].toLowerCase()} «{primera[k]}»
            </Boton>
          ))}
          {rellenables.map((p) => (
            <Boton
              key={p.clinica ?? ''}
              variante="secundario"
              tamano="sm"
              className="self-start"
              onClick={() => cambiar((x) => rellenar(x, p))}
            >
              Rellenar desde la ficha{rellenables.length > 1 && ` · ${p.clinica}`}
            </Boton>
          ))}
          {difieren.length > 0 && (
            <div role="status" className="text-sustituir">
              <p className="font-semibold">
                La receta no coincide con la ficha. Se mantiene lo que dice la receta:
              </p>
              <ul className="list-disc pl-5">
                {difieren.map((k) => (
                  <li key={k}>
                    {ETIQUETA_CAMPO_FICHA[k]} en la ficha: {primera[k]}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <BuscadorContactos
        v={v}
        onElegir={(nombre, p) => setUltimo({ nombre, num, propuestas: p })}
        onAbrir={() => setUltimo(null)}
      />
    </div>
  );
}

function BuscadorContactos({
  v,
  onElegir,
  onAbrir,
}: {
  v: DatosVeterinario;
  onElegir: (nombre: string, p: PropuestaFicha[]) => void;
  onAbrir: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState<EntidadContacto>('veterinario');
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [r, setR] = useState<BuscarContactosRespuesta | null>(null);
  const con = async (f: () => Promise<void>) => {
    setOcupado(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se ha podido buscar');
    } finally {
      setOcupado(false);
    }
  };
  const buscar = () =>
    con(async () => {
      setR(null);
      setR(await post<BuscarContactosRespuesta>('/api/contactos/buscar', { texto: texto.trim(), tipo }));
    });
  const elegir = (c: ContactoEncontrado) =>
    con(async () => {
      // Si la app ya lo conoce, sus clínicas vigentes; si no, lo que tenga Siweb360.
      const vet =
        tipo === 'veterinario' && c.numColegiado
          ? (await conocido(c.numColegiado, c.colegio)).veterinario
          : null;
      if (vet) onElegir(vet.nombre, propuestasDe(vet, v));
      else {
        const d =
          c.contactId === null ? c : await get<ContactoEncontrado>(`/api/contactos/${c.contactId}/datos`);
        onElegir(d.nombre, [
          tipo === 'clinica'
            ? { clinica: d.nombre, direccion: d.direccion }
            : {
                nombre: d.nombre,
                numColegiado: d.numColegiado,
                colegio: d.colegio,
                telefono: d.telefono,
                email: d.email,
              },
        ]);
      }
      setAbierto(false);
      setR(null);
    });

  if (!abierto)
    return (
      <Boton
        variante="texto"
        tamano="sm"
        className="self-start"
        onClick={() => {
          onAbrir();
          setTexto(v.nombre ?? '');
          setAbierto(true);
        }}
      >
        Buscar el veterinario o la clínica por nombre
      </Boton>
    );
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-borde p-3 text-sm">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="font-medium">Buscar</span>
          <select
            className="min-h-11 rounded-lg border border-borde-campo bg-superficie px-3 text-base"
            value={tipo}
            onChange={(e) => {
              setTipo(e.target.value as EntidadContacto);
              setR(null);
            }}
          >
            <option value="veterinario">Veterinario</option>
            <option value="clinica">Clínica</option>
          </select>
        </label>
        <Campo
          etiqueta="Nombre que buscas"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (texto.trim().length >= MIN_LETRAS_BUSQUEDA) void buscar();
          }}
        />
        <Boton
          cargando={ocupado}
          disabled={texto.trim().length < MIN_LETRAS_BUSQUEDA}
          onClick={() => void buscar()}
        >
          Buscar
        </Boton>
        <Boton variante="texto" onClick={() => setAbierto(false)}>
          Cancelar
        </Boton>
      </div>
      {error && <Mensaje tipo="error">{error}</Mensaje>}
      <div role="status">
        {r && !r.siwebDisponible && (
          <p className="font-semibold text-sustituir">
            Siweb360 no responde: solo se muestran los que ya conoce la app.
          </p>
        )}
        {r && !r.resultados.length && <p>No se ha encontrado ninguno. Escribe los datos a mano.</p>}
      </div>
      {r && r.resultados.length > 0 && (
        <ul className="divide-y">
          {r.resultados.map((c) => (
            <li
              key={`${c.origen}-${c.contactId ?? c.nombre}-${c.numColegiado ?? c.direccion ?? ''}`}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <DatosContacto c={c} />
              <Boton
                variante="secundario"
                tamano="sm"
                disabled={ocupado}
                aria-label={`Elegir ${c.nombre}`}
                onClick={() => void elegir(c)}
              >
                Elegir
              </Boton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Nombre y los datos que ayudan a distinguir un contacto de otro. */
export function DatosContacto({ c }: { c: ContactoEncontrado }) {
  const datos = [
    c.numColegiado && `Colegiado ${c.numColegiado}`,
    c.colegio,
    c.cif && `CIF ${c.cif}`,
    c.direccion,
    c.ciudad,
    c.telefono,
    c.email,
    c.tipoRelacion && `${c.tipoRelacion} en Siweb360`,
  ].filter(Boolean);
  return (
    <span>
      <strong>{c.nombre}</strong>
      <span className="block text-texto-atenuado">{datos.join(' · ') || 'Sin más datos'}</span>
    </span>
  );
}
