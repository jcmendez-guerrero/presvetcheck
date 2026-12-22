import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { AvisoContacto, RecetaConfirmadaInput } from '@mmx/shared';
import { ApiError, get, put } from '../lib/api';
import { Pagina } from '../componentes/layout';
import { Boton, Cargando, Mensaje, Tarjeta } from '../componentes/ui';
import { AvisosContacto } from '../componentes/avisos-contacto';
import { DatosRegistro } from './revision';
import { VisorReceta } from '../componentes/visor-receta';

/**
 * Completar el registro después de dispensar (dispensación ágil): datos del titular, del veterinario,
 * indicación y posología. Lo comprobado antes de dispensar no se puede cambiar aquí.
 */
export function Registro() {
  const { id } = useParams({ from: '/recetas/$id/registro' });
  const nav = useNavigate();
  const q = useQuery({
    queryKey: ['receta-registro', id],
    queryFn: () =>
      get<{
        confirmacion: RecetaConfirmadaInput | null;
        extraccion: { ocrTexto: string | null } | null;
        dudosos: string[];
        imagenes: { pagina: number; url: string; mime: string }[];
      }>(`/api/recetas/${id}`),
    staleTime: 0,
    gcTime: 0,
  });
  const [r, setR] = useState<RecetaConfirmadaInput | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [avisos, setAvisos] = useState<AvisoContacto[]>([]);
  useEffect(() => {
    if (q.data?.confirmacion && q.isFetchedAfterMount && !r) setR(q.data.confirmacion);
  }, [q.data, q.isFetchedAfterMount, r]);

  if (!q.data || !r) return <Cargando />;
  const dud = (k: string) => q.data.dudosos.includes(k);
  const guardar = async () => {
    setGuardando(true);
    setMsg(null);
    try {
      const g = await put<{ avisos?: AvisoContacto[] }>(`/api/recetas/${id}/registro`, r);
      // El registro ya está guardado: con avisos se queda aquí para que se lean.
      if (g.avisos?.length) setAvisos(g.avisos);
      else await nav({ to: '/pendientes' });
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'No se ha podido guardar');
    } finally {
      setGuardando(false);
    }
  };
  return (
    <Pagina
      titulo={`Completar el registro · receta ${r.numero ?? ''}`}
      acciones={
        <Link to="/pendientes" className="font-semibold text-marca underline">
          Volver a Pendientes
        </Link>
      }
    >
      <p className="text-slate-700">
        Transcribe de la receta los datos para el registro. Los campos marcados «Revisar» no se han podido
        leer bien.
      </p>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <VisorReceta imagenes={q.data.imagenes} ocrTexto={q.data.extraccion?.ocrTexto} />
        <div className="flex flex-col gap-5">
          <Tarjeta titulo="Datos para el registro">
            <DatosRegistro r={r} set={(f) => setR((x) => (x ? f(x) : x))} dud={dud} numFijo />
          </Tarjeta>
          {msg && <Mensaje tipo="error">{msg}</Mensaje>}
          {avisos.length > 0 && <Mensaje tipo="ok">El registro se ha guardado.</Mensaje>}
          <AvisosContacto avisos={avisos} />
          <Boton data-testid="guardar-registro" disabled={guardando} onClick={() => void guardar()}>
            {guardando ? 'Guardando…' : 'Guardar el registro'}
          </Boton>
        </div>
      </div>
    </Pagina>
  );
}
