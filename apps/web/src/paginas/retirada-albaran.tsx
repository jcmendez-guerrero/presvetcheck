import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  TEXTO_MOTIVO_RETIRADA,
  type AnularRetiradaResponse,
  type EstadoLineaRetirada,
  type RetiradaResponse,
} from '@mmx/shared';
import { Boton, Campo, Cargando, Mensaje } from '../componentes/ui';
import { ApiError, get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CN, fecha } from '../lib/textos';

const TEXTO_ESTADO: Record<EstadoLineaRetirada, string> = {
  vinculada: 'Dada de baja en Siweb360',
  enviada: 'Enviada a Siweb360',
  pendiente: 'Pendiente de dar de baja en Siweb360',
  en_plazo: 'Esperando la baja en Siweb360',
  importada: 'Importada',
  anulada: 'Retirada anulada: no hay que darla de baja',
};

/**
 * Albarán de retirada imprimible (specs/018). La marca «Copia» sale en todas las aperturas salvo la que sigue a
 * confirmar (`?original=1`, que se quita de la dirección al abrir: recargar o reutilizar el enlace ya es una copia).
 */
export function RetiradaAlbaran() {
  const { id } = useParams({ from: '/retiradas/$id' });
  const busqueda = useSearch({ from: '/retiradas/$id' });
  const [original] = useState(busqueda.original);
  const navigate = useNavigate();
  useEffect(() => {
    if (busqueda.original) void navigate({ to: '/retiradas/$id', params: { id }, search: {}, replace: true });
  }, [busqueda.original, id, navigate]);
  const { tiene } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['retirada', id],
    queryFn: () => get<RetiradaResponse>(`/api/retiradas/${id}`),
  });
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [recordatorios, setRecordatorios] = useState<AnularRetiradaResponse['recordatorios'] | null>(null);

  if (q.isLoading) return <Cargando />;
  if (q.error || !q.data)
    return <Mensaje tipo="error">{(q.error as Error | null)?.message ?? 'No encontrada'}</Mensaje>;
  const r = q.data;

  const anular = async () => {
    setError(null);
    try {
      const res = await post<AnularRetiradaResponse>(`/api/retiradas/${id}/anular`, {
        motivo: motivo.trim(),
      });
      setRecordatorios(res.recordatorios);
      setAnulando(false);
      await qc.invalidateQueries({ queryKey: ['retirada', id] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se ha podido anular');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 print:hidden">
        <Link to="/retiradas">
          <Boton variante="secundario">Volver a las retiradas</Boton>
        </Link>
        <Boton onClick={() => window.print()}>Imprimir</Boton>
        {r.estado === 'vigente' && tiene('empleado', 'veterinaria_responsable', 'admin') && (
          <Boton variante="secundario" onClick={() => setAnulando((x) => !x)}>
            Anular la retirada
          </Boton>
        )}
      </div>
      {anulando && (
        <div className="flex flex-col gap-2 print:hidden">
          <Campo
            etiqueta="Motivo de la anulación"
            ayuda="Anular no devuelve stock a Siweb360: si hace falta, da la entrada a mano."
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
          <div>
            <Boton variante="peligro" onClick={() => void anular()} disabled={motivo.trim().length < 5}>
              Confirmar anulación
            </Boton>
          </div>
        </div>
      )}
      {error && <Mensaje tipo="error">{error}</Mensaje>}
      {recordatorios && recordatorios.length > 0 && (
        <Mensaje tipo="aviso">
          Comprueba en Siweb360 si estas unidades se dieron de baja. Si es así y vuelven al stock, da la
          entrada a mano.
          <ul className="mt-1 list-disc pl-5">
            {recordatorios.map((x, i) => (
              <li key={i}>
                {CN} {x.cn} · lote {x.lote} · {x.unidades} {x.unidades === 1 ? 'unidad' : 'unidades'}
              </li>
            ))}
          </ul>
        </Mensaje>
      )}

      <article className="relative flex flex-col gap-3 bg-white p-6 text-black">
        {!original && (
          <p className="absolute right-6 top-6 rounded border-2 border-black px-3 py-1 text-xl font-extrabold">
            COPIA
          </p>
        )}
        <h1 className="text-2xl font-extrabold">Albarán de retirada de medicamentos</h1>
        <p>
          <strong>Nº {r.numero}</strong> · Fecha {fecha(r.fecha)} · Registrado por {r.creadaPor}
          {r.importada && ' · Importado'}
        </p>
        {r.nota && <p>Nota: {r.nota}</p>}
        {r.anulacion && (
          <p className="rounded border-2 border-black p-2 font-bold">
            ANULADA el {fecha(r.anulacion.at)} por {r.anulacion.actor}: {r.anulacion.motivo}
          </p>
        )}
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b-2 border-black text-left">
              <th className="p-1">Unidades</th>
              <th className="p-1">Medicamento (CIMAVet)</th>
              <th className="p-1">{CN}</th>
              <th className="p-1">Lote</th>
              <th className="p-1">Caducidad</th>
              <th className="p-1">Motivo</th>
              <th className="p-1">Proveedor</th>
              <th className="p-1 print:hidden">Siweb360</th>
            </tr>
          </thead>
          <tbody>
            {r.lineas.map((l) => (
              <tr key={l.numero} className="border-b border-black/40 align-top">
                <td className="p-1">{l.unidades}</td>
                <td className="p-1">{l.nombre}</td>
                <td className="p-1">{l.cn}</td>
                <td className="p-1">{l.lote}</td>
                <td className="p-1">{fecha(l.caducidad)}</td>
                <td className="p-1">
                  {TEXTO_MOTIVO_RETIRADA[l.motivo]}
                  {l.referenciaAlerta && ` (ref. ${l.referenciaAlerta})`}
                  {l.nota && <div className="text-xs">{l.nota}</div>}
                </td>
                <td className="p-1">{l.proveedor ?? 'Desconocido'}</td>
                <td className="p-1 text-xs print:hidden">
                  {l.actualizarStock ? TEXTO_ESTADO[l.estado] : `No marcada · ${TEXTO_ESTADO[l.estado]}`}
                  {l.avisoStock === 'STOCK_INSUFICIENTE' && (
                    <div>Aviso: Siweb360 tenía {l.stockLeido} de este lote</div>
                  )}
                  {l.avisoStock === 'STOCK_NO_CONSULTADO' && <div>Aviso: no se pudo consultar el stock</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    </div>
  );
}
