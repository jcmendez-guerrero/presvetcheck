import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, Clock, Link2Off, ReceiptText } from 'lucide-react';
import type { DetalleTicketMultiReceta } from '@mmx/shared';
import { ApiError, get, post } from '../lib/api';
import { CN } from '../lib/textos';
import { Boton, Cargando, Dialogo, Mensaje, Pildora } from './ui';

export function TicketMultiRxModal({
  ticketId,
  onCerrar,
  onConfirmado,
}: {
  ticketId: string;
  onCerrar: () => void;
  onConfirmado?: () => void;
}) {
  const qc = useQueryClient();
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['ticket-multi-rx', ticketId],
    queryFn: () => get<DetalleTicketMultiReceta>(`/api/conciliacion/tickets/${encodeURIComponent(ticketId)}`),
  });

  const confirmar = async () => {
    setConfirmando(true);
    setError(null);
    try {
      await post(`/api/conciliacion/tickets/${encodeURIComponent(ticketId)}/confirmar`, {});
      setExito(true);
      await qc.invalidateQueries({ queryKey: ['ticket-multi-rx', ticketId] });
      await qc.invalidateQueries({ queryKey: ['conciliacion'] });
      await qc.invalidateQueries({ queryKey: ['pendientes'] });
      onConfirmado?.();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Error al confirmar el ticket');
    } finally {
      setConfirmando(false);
    }
  };

  return (
    <Dialogo
      idTitulo="titulo-ticket-multi-rx"
      titulo="Conciliación consolidada de ticket"
      icono={<ReceiptText className="h-5 w-5" />}
      ancho="max-w-2xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar}>
            Cerrar
          </Boton>
          {data && data.estado !== 'confirmado' && (
            <Boton
              data-testid="confirmar-ticket-multi"
              disabled={!data.puedeConfirmar || confirmando || exito}
              onClick={() => void confirmar()}
            >
              {confirmando ? 'Confirmando…' : 'Confirmar ticket'}
            </Boton>
          )}
        </>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borde pb-3">
        <p className="text-sm text-texto-atenuado">
          {data ? `Ticket ${data.ticketNumero} (ID: ${data.ticketId})` : 'Cargando ticket…'}
        </p>
        {data &&
          (data.estado === 'confirmado' ? (
            <Pildora tono="dispensar" icono={<CircleCheck aria-hidden />}>
              Confirmado
            </Pildora>
          ) : (
            <Pildora tono="pedir" icono={<Clock aria-hidden />}>
              Pendiente de confirmación
            </Pildora>
          ))}
      </div>
      {isLoading && <Cargando />}
      {isError && <Mensaje tipo="error">No se pudo cargar el detalle del ticket.</Mensaje>}

      {data && (
        <div className="flex flex-col gap-4">
          {/* Recetas asociadas */}
          <div>
            <h3 className="text-sm font-semibold text-texto">Recetas asociadas ({data.recetas.length})</h3>
            <ul className="mt-1 divide-y rounded-lg border border-borde bg-fondo p-2 text-sm">
              {data.recetas.map((r) => (
                <li key={r.recetaId} className="flex justify-between py-1 px-2">
                  <span className="font-medium text-texto">Receta {r.numeroReceta ?? '(sin número)'}</span>
                  <span className="text-sm text-texto-atenuado">Emisión: {r.fecha}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Comparativa por líneas */}
          <div>
            <h3 className="text-sm font-semibold text-texto">Líneas y unidades</h3>
            <div className="mt-1 overflow-x-auto rounded-lg border border-borde">
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Medicamento / CN</th>
                    <th className="text-center">Unidades Ticket</th>
                    <th className="text-center">Dispensadas (Total)</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {data.conciliacionLineas.map((l) => (
                    <tr key={l.cn}>
                      <td>
                        <p className="font-medium text-texto">{l.nombre}</p>
                        <p className="text-sm text-texto-atenuado">
                          {CN} {l.cn}
                        </p>
                      </td>
                      <td className="text-center font-mono font-medium">{l.unidadesTicket}</td>
                      <td className="text-center font-mono font-medium">{l.unidadesDispensadasTotal}</td>
                      <td>
                        {l.estadoLinea === 'COINCIDE' && (
                          <Pildora tono="dispensar" icono={<CircleCheck aria-hidden />}>
                            Coincide
                          </Pildora>
                        )}
                        {l.estadoLinea === 'DEFICIT_TICKET' && (
                          <Pildora tono="pedir" icono={<Clock aria-hidden />}>
                            Ticket ampara más uds.
                          </Pildora>
                        )}
                        {l.estadoLinea === 'SIN_DISPENSACION' && (
                          <Pildora tono="neutro" icono={<Link2Off aria-hidden />}>
                            Sin receta vinculada
                          </Pildora>
                        )}
                        {l.estadoLinea === 'EXCESO_DISPENSADO' && (
                          <Pildora tono="noconforme" icono={<CircleAlert aria-hidden />}>
                            Exceso dispensado (Bloqueo)
                          </Pildora>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mensajes de bloqueo si los hay */}
          {data.bloqueos.length > 0 && (
            <div className="flex flex-col gap-1">
              {data.bloqueos.map((b, idx) => (
                <Mensaje key={idx} tipo="error">
                  {b}
                </Mensaje>
              ))}
            </div>
          )}

          {error && <Mensaje tipo="error">{error}</Mensaje>}
          {exito && <Mensaje tipo="ok">Ticket confirmado satisfactoriamente.</Mensaje>}
        </div>
      )}
    </Dialogo>
  );
}
