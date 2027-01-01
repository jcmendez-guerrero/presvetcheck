import { useQuery } from '@tanstack/react-query';
import type { ConsultasDestinatariosResponse } from '@mmx/shared';
import { get } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CN, fecha } from '../lib/textos';
import { Boton, Cargando, Mensaje, Tarjeta } from './ui';

type Consulta = ConsultasDestinatariosResponse['consultas'][number];
const ACCION: Record<Consulta['accion'], string> = {
  pantalla: 'Vio el recorrido',
  lista: 'Descargó la lista de personas a avisar',
  informe: 'Descargó el informe con destinatarios',
  impreso: 'Imprimió el informe con destinatarios',
  borrado: 'Borró el contacto de una venta',
};

/** Quién ha visto a las personas destinatarias de un lote (specs/036). La API vuelve a comprobar el permiso. */
export function TarjetaDestinatarios({ desde, hasta }: { desde: string; hasta: string }) {
  const { tiene } = useAuth();
  const puede = tiene('admin', 'veterinaria_responsable');
  const q = useQuery({
    queryKey: ['consultas-destinatarios', desde, hasta],
    queryFn: () =>
      get<ConsultasDestinatariosResponse>(
        `/api/trazabilidad/destinatarios/consultas?desde=${desde}&hasta=${hasta}`,
      ),
    enabled: puede && !!desde && !!hasta && desde <= hasta,
  });
  if (!puede) return null;
  return (
    <Tarjeta titulo="Consultas de destinatarios">
      {q.isLoading && <Cargando />}
      {q.isError && (
        <Mensaje tipo="error">
          No se ha podido cargar la lista.{' '}
          <Boton variante="texto" onClick={() => void q.refetch()}>
            Reintentar
          </Boton>
        </Mensaje>
      )}
      {q.data?.consultas.length === 0 && <p>No hay consultas en este periodo.</p>}
      {!!q.data?.consultas.length && (
        <div className="max-h-[60vh] overflow-auto">
          <table className="text-sm">
            <caption className="sr-only">
              Consultas de destinatarios del {fecha(desde)} al {fecha(hasta)}
            </caption>
            <thead className="border-b border-borde text-left">
              <tr>
                {['Fecha y hora', 'Persona', 'Acción', CN, 'Lote', 'Entregas'].map((c) => (
                  <th key={c} scope="col" className="whitespace-nowrap p-2">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data.consultas.map((c, i) => (
                <tr key={i} className="border-b border-borde align-top">
                  <td className="whitespace-nowrap p-2">{fecha(c.at)}</td>
                  <td className="p-2">{c.nombre}</td>
                  <td className="p-2">{ACCION[c.accion]}</td>
                  <td className="p-2">{c.cn}</td>
                  <td className="p-2">{c.lote ?? '—'}</td>
                  <td className="p-2">{c.entregas}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}
