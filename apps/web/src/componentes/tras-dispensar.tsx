import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AvisoContacto, RecetaConfirmadaInput } from '@mmx/shared';
import { ApiError, get, post, put } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CN } from '../lib/textos';
import { DatosRegistro } from '../paginas/revision';
import { AvisosContacto } from './avisos-contacto';
import type { Cobro } from './bandas';
import { Boton, Campo, Mensaje, Tarjeta } from './ui';
import { TicketMultiRxModal } from './ticket-multi-rx';

type EstadoSalida = 'conciliada' | 'pendiente' | 'discrepancia';
interface RecetaRegistro {
  confirmacion: RecetaConfirmadaInput | null;
  dudosos: string[];
  registroCompletadoAt: string | null;
}

const TEXTO_ESTADO: Record<EstadoSalida, { t: string; c: string }> = {
  conciliada: { t: 'Conciliada con el ticket del TPV', c: 'bg-dispensar-bg text-dispensar' },
  pendiente: {
    t: 'Pendiente de conciliar: aún no hay ticket con este medicamento',
    c: 'bg-pedir-bg text-pedir',
  },
  discrepancia: {
    t: 'Discrepancia con el ticket: revísala en Pendientes',
    c: 'bg-noconforme-bg text-noconforme',
  },
};

/**
 * Tras confirmar la dispensación: datos para el registro de salidas (ahora o «Dejar pendiente») y estado de la
 * conciliación con el ticket del TPV. En la demo, «Simular cobro en TPV» crea el ticket.
 */
export function TrasDispensar({ recetaId, cobro }: { recetaId: string; cobro: Cobro[] }) {
  const { config } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['receta-tras', recetaId],
    queryFn: () => get<RecetaRegistro>(`/api/recetas/${recetaId}`),
    staleTime: 0,
    gcTime: 0,
  });
  const conc = useQuery({
    queryKey: ['conciliacion', recetaId],
    queryFn: () =>
      get<{ configurado: boolean; salidas: { dispensacionId: string; estado: EstadoSalida }[] }>(
        `/api/recetas/${recetaId}/conciliacion`,
      ),
  });
  // El ticket simulado es siempre de cajas: una fracción no se puede simular.
  const cajas = cobro.filter((c) => !c.formato);
  const [r, setR] = useState<RecetaConfirmadaInput | null>(null);
  const [estado, setEstado] = useState<'editando' | 'guardado' | 'pendiente'>('editando');
  const [avisos, setAvisos] = useState<AvisoContacto[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [numTicket, setNumTicket] = useState('');
  const [vinculando, setVinculando] = useState(false);
  const [ticketMsg, setTicketMsg] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [modalTicketId, setModalTicketId] = useState<string | null>(null);

  const vincular = async () => {
    if (!numTicket.trim()) return;
    setVinculando(true);
    setTicketMsg(null);
    try {
      await post('/api/conciliacion/tickets/vincular', {
        ticketId: numTicket.trim(),
        ticketNumero: numTicket.trim(),
        recetaId,
      });
      setTicketMsg({ tipo: 'ok', texto: 'Ticket vinculado a la receta correctamente.' });
      await qc.invalidateQueries({ queryKey: ['conciliacion', recetaId] });
    } catch (e) {
      setTicketMsg({
        tipo: 'error',
        texto: e instanceof ApiError ? e.message : 'Error al vincular el ticket',
      });
    } finally {
      setVinculando(false);
    }
  };
  useEffect(() => {
    if (q.data?.confirmacion && q.isFetchedAfterMount && !r) setR(q.data.confirmacion);
  }, [q.data, q.isFetchedAfterMount, r]);

  const pendienteRegistro =
    !!q.data?.confirmacion?.registroDiferido && !q.data.registroCompletadoAt && estado === 'editando';
  const guardar = async () => {
    setMsg(null);
    try {
      const g = await put<{ avisos?: AvisoContacto[] }>(`/api/recetas/${recetaId}/registro`, r);
      setAvisos(g.avisos ?? []);
      setEstado('guardado');
      await qc.invalidateQueries({ queryKey: ['conciliacion', recetaId] });
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'No se ha podido guardar');
    }
  };

  return (
    <>
      {config?.ventas === 'demo' && cajas.length > 0 && (
        <CobroDemo
          cobro={cajas}
          onCobrado={() => void qc.invalidateQueries({ queryKey: ['conciliacion', recetaId] })}
        />
      )}
      {pendienteRegistro && r && (
        <Tarjeta titulo="Datos para el registro de salidas">
          <p className="mb-3 text-texto">
            Ya está dispensado. Transcribe ahora los datos de la receta o déjalo pendiente para más tarde.
          </p>
          <DatosRegistro
            r={r}
            set={(f) => setR((x) => (x ? f(x) : x))}
            dud={(k) => q.data?.dudosos.includes(k) ?? false}
            numFijo
          />
          {msg && <Mensaje tipo="error">{msg}</Mensaje>}
          <div className="mt-4 flex flex-wrap gap-3">
            <Boton data-testid="guardar-registro" onClick={() => void guardar()}>
              Guardar el registro
            </Boton>
            <Boton variante="secundario" data-testid="dejar-pendiente" onClick={() => setEstado('pendiente')}>
              Dejar pendiente
            </Boton>
          </div>
        </Tarjeta>
      )}
      {estado === 'guardado' && <Mensaje tipo="ok">Registro guardado.</Mensaje>}
      <AvisosContacto avisos={avisos} />
      {estado === 'pendiente' && (
        <Mensaje tipo="aviso">
          Registro pendiente: lo tienes en{' '}
          <Link to="/pendientes" className="font-semibold underline">
            Pendientes
          </Link>
          .
        </Mensaje>
      )}
      {conc.data?.configurado && (
        <Tarjeta titulo="Conciliación con el TPV">
          <ul className="flex flex-col gap-2">
            {conc.data.salidas.map((s, i) => (
              <li
                key={s.dispensacionId}
                data-testid="estado-conciliacion"
                className={`rounded-lg px-3 py-2 font-semibold ${TEXTO_ESTADO[s.estado].c}`}
              >
                Salida {i + 1}: {TEXTO_ESTADO[s.estado].t}
              </li>
            ))}
          </ul>
          <Boton
            className="mt-3"
            variante="secundario"
            onClick={() =>
              void post('/api/conciliacion', {}).then(() =>
                qc.invalidateQueries({ queryKey: ['conciliacion', recetaId] }),
              )
            }
          >
            Comprobar ahora
          </Boton>
          <div className="mt-4 border-t border-borde pt-3">
            <p className="mb-2 text-sm font-medium text-texto">
              Vincular a ticket de venta (soporta multi-receta):
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <Campo
                etiqueta="Número o ID de ticket"
                value={numTicket}
                placeholder="Ej. TKT-2026-000042"
                onChange={(e) => setNumTicket(e.target.value)}
              />
              <Boton
                variante="secundario"
                disabled={vinculando || !numTicket.trim()}
                onClick={() => void vincular()}
              >
                {vinculando ? 'Vinculando…' : 'Vincular ticket'}
              </Boton>
            </div>
            {ticketMsg && (
              <div className="mt-2 flex flex-col gap-2">
                <Mensaje tipo={ticketMsg.tipo}>{ticketMsg.texto}</Mensaje>
                {ticketMsg.tipo === 'ok' && (
                  <div>
                    <Boton variante="secundario" onClick={() => setModalTicketId(numTicket.trim())}>
                      Ver conciliación del ticket
                    </Boton>
                  </div>
                )}
              </div>
            )}
          </div>
        </Tarjeta>
      )}
      {modalTicketId && (
        <TicketMultiRxModal
          ticketId={modalTicketId}
          onCerrar={() => setModalTicketId(null)}
          onConfirmado={() => void qc.invalidateQueries({ queryKey: ['conciliacion', recetaId] })}
        />
      )}
    </>
  );
}

/** Demo: simula el cobro en el TPV (crea el ticket) para ver la conciliación. Las unidades se pueden cambiar. */
function CobroDemo({
  cobro,
  onCobrado,
}: {
  cobro: { cn: string; unidades: number }[];
  onCobrado: () => void;
}) {
  const [uds, setUds] = useState(() => cobro.map((c) => c.unidades));
  const [hecho, setHecho] = useState<string | null>(null);
  return (
    <Tarjeta titulo="Demo: cobro en el TPV" className="border-2 border-dashed border-dorado">
      <p className="mb-2 text-sm text-texto">
        En la tienda esto lo hace el TPV de Siweb360. Aquí puedes simular el ticket (cambia las unidades para
        provocar una discrepancia).
      </p>
      {cobro.map((c, i) => (
        <div key={i} className="flex flex-wrap items-end gap-3">
          <span className="pb-3">
            {CN} {c.cn}
          </span>
          <Campo
            etiqueta="Unidades cobradas"
            type="number"
            min={1}
            value={uds[i] ?? 1}
            onChange={(e) => setUds((u) => u.map((x, j) => (j === i ? Number(e.target.value) || 1 : x)))}
          />
        </div>
      ))}
      <Boton
        variante="secundario"
        className="mt-3"
        data-testid="simular-cobro"
        disabled={!!hecho}
        onClick={async () => {
          const tickets = [];
          for (const [i, c] of cobro.entries())
            tickets.push(
              (await post<{ numero: string }>('/api/demo/tpv', { cn: c.cn, unidades: uds[i] ?? c.unidades }))
                .numero,
            );
          setHecho(tickets.join(', '));
          // Con el ticket ya creado se intenta conciliar (como haría el job o «Comprobar ahora»).
          await post('/api/conciliacion', {});
          onCobrado();
        }}
      >
        Simular cobro en TPV
      </Boton>
      {hecho && <p className="mt-2 text-sm">Ticket simulado: {hecho}</p>}
    </Tarjeta>
  );
}
