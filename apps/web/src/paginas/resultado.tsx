import { useState } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Repeat, Search } from 'lucide-react';
import { estadoRecetaSegunLineas } from '@mmx/domain';
import type { CodigoIncidencia, RespuestaCompararMedicamentos } from '@mmx/shared';
import { ApiError, get, post, put } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useBusquedaMedicamentos } from '../lib/busqueda';
import { guardarForzado } from '../lib/flujo';
import { CN, fecha } from '../lib/textos';
import type { Evaluacion, LineaEvaluada } from '../lib/tipos';
import { EstadoDecision, ListaMotivos } from '../componentes/estado';
import { FormatosDisponibles } from '../componentes/fraccion';
import { ModalForzado } from '../componentes/forzado';
import { EstadoBusqueda, ListaResultados } from '../componentes/estado-busqueda';
import { Pagina } from '../componentes/layout';
import { RelacionarSiweb } from '../componentes/relacionar-siweb';
import { SelectorEspecie } from '../componentes/selector-especie';
import { AvisosContacto } from '../componentes/avisos-contacto';
import { ConReceta } from '../componentes/visor-receta';
import { ACCIONES_FIJAS, Boton, Cargando, Dialogo, Mensaje, Tarjeta } from '../componentes/ui';
import { BotonPreguntarLinea, TablaComparativaCriterios } from '../componentes/asistente';

/** Resultado por línea (SPEC §8.4): estado con icono y texto, motivos legibles y acción principal. */
export function Resultado() {
  const { id } = useParams({ from: '/recetas/$id/resultado' });
  const { avisos } = useSearch({ from: '/recetas/$id/resultado' });
  // Líneas en las que el propietario no quiere la fracción: se propone la siguiente opción.
  const [sinFraccion, setSinFraccion] = useState<number[]>([]);
  const q = useQuery({
    queryKey: ['evaluacion', id, sinFraccion],
    queryFn: () => post<Evaluacion>(`/api/recetas/${id}/evaluar`, { sinFraccion }),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    // Al volver no se enseña la comprobación anterior: ofrecería entregar lo que ya se ha entregado.
    gcTime: 0,
  });
  const qReceta = useQuery({
    queryKey: ['receta', id],
    queryFn: () =>
      get<{
        estado: string;
        tipo: string;
        confirmacion?: {
          especie?: { especieId?: number | null };
          indicacion?: string | null;
          lineas?: { orden: number; medicamentoTexto: string | null }[];
        };
      }>(`/api/recetas/${id}`),
    refetchOnWindowFocus: false,
    // Entregar o renunciar cambia su estado.
    staleTime: 0,
  });
  if (q.isLoading) return <Cargando texto="Comprobando la receta…" />;
  if (q.error) return <Mensaje tipo="error">{(q.error as Error).message}</Mensaje>;
  const e = q.data!;
  return (
    <Pagina
      titulo="Resultado"
      acciones={
        <Link
          to="/recetas/$id/revision"
          params={{ id }}
          className="inline-flex min-h-11 items-center font-semibold text-marca underline"
        >
          Volver a la revisión
        </Link>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        {e.resumen && <EstadoDecision decision={e.resumen} grande />}
        {e.validez && <span>Válida hasta el {fecha(e.validez.efectiva)}</span>}
      </div>
      <AvisosContacto avisos={avisos?.split(',') ?? []} />
      <ConReceta recetaId={id}>
        {e.lineas.map((l) => (
          <TarjetaLinea
            key={l.orden}
            l={l}
            recetaId={id}
            receta={qReceta.data}
            todas={e.lineas}
            sinFraccion={sinFraccion}
            onSinFraccion={(quiere) =>
              setSinFraccion((x) => (quiere ? x.filter((o) => o !== l.orden) : [...x, l.orden]))
            }
            medicamento={
              qReceta.data?.confirmacion?.lineas?.find((x) => x.orden === l.orden)?.medicamentoTexto ??
              undefined
            }
            especieId={qReceta.data?.confirmacion?.especie?.especieId}
            indicacionTexto={qReceta.data?.confirmacion?.indicacion ?? undefined}
          />
        ))}
      </ConReceta>
    </Pagina>
  );
}

export function TarjetaLinea({
  l,
  recetaId,
  receta,
  todas,
  sinFraccion,
  onSinFraccion,
  medicamento,
  especieId,
  indicacionTexto,
}: {
  l: LineaEvaluada;
  recetaId: string;
  receta: { estado: string; tipo: string } | undefined;
  todas: LineaEvaluada[];
  sinFraccion: number[];
  /** true = vuelve a ofrecer la fracción; false = el propietario no la quiere. */
  onSinFraccion: (quiere: boolean) => void;
  medicamento?: string | undefined;
  especieId?: number | null | undefined;
  indicacionTexto?: string | undefined;
}) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { usuario } = useAuth();
  const [forzar, setForzar] = useState(false);
  const [clasificar, setClasificar] = useState(false);
  const [preguntarNoQuerida, setPreguntarNoQuerida] = useState(false);
  const [msg, setMsg] = useState<{ t: 'ok' | 'error'; m: string } | null>(null);
  const ev = l.resultado.evidencias;
  const decision = l.resultado.decision;
  const forzables = [
    ...new Set(l.incidencias.filter((i) => i.severidad === 'BLOQUEANTE_FORMA').map((i) => i.code)),
  ] as CodigoIncidencia[];
  const pendientes = todas
    .filter(
      (x) =>
        x.orden !== l.orden &&
        x.estado !== 'DISPENSADA' &&
        x.estado !== 'NO_QUERIDA' &&
        !['DISPENSAR', 'DISPENSAR_FRACCION', 'DISPENSAR_CON_AVISO', 'SUSTITUIR'].includes(
          x.resultado.decision,
        ),
    )
    .map((x) => x.orden);

  const irADispensar = (extra: Record<string, unknown> = {}) =>
    nav({
      to: '/recetas/$id/dispensar/$linea',
      params: { id: recetaId, linea: String(l.orden) },
      search: {
        pendientes: pendientes.join(','),
        ...(sinFraccion.includes(l.orden) ? { sinFraccion: '1' } : {}),
        ...extra,
      },
    });

  const sustituir = async (cn: string) => {
    try {
      const s = await post<{ id: string }>('/api/sustituciones', { recetaId, lineaOrden: l.orden, cn });
      await nav({ to: '/sustituciones/$id', params: { id: s.id } });
    } catch (e) {
      setMsg({ t: 'error', m: e instanceof ApiError ? e.message : 'Error' });
    }
  };

  const pedir = async (cn: string) => {
    try {
      const r = await post<{ creado?: boolean }>('/api/pedidos', { cn, recetaLineaId: l.lineaId });
      setMsg({
        t: 'ok',
        m:
          r.creado === false
            ? 'Ya estaba en la lista de pedido'
            : 'Añadido a la lista de pedido. La receta queda en Pendientes hasta completarla.',
      });
    } catch (e) {
      setMsg({ t: 'error', m: e instanceof ApiError ? e.message : 'Error' });
    }
  };

  /** El propietario no lo quiere, o se deshace (specs/032). */
  const marcarNoQuerida = async (noQuerida: boolean) => {
    setPreguntarNoQuerida(false);
    setMsg(null);
    try {
      await put(`/api/recetas/${recetaId}/lineas/${l.orden}/no-querida`, { noQuerida });
    } catch (e) {
      setMsg({ t: 'error', m: e instanceof ApiError ? e.message : 'Error' });
    }
    await Promise.all(['evaluacion', 'receta'].map((k) => qc.invalidateQueries({ queryKey: [k, recetaId] })));
  };
  // Lo último que falta de una receta ya empezada: renunciar a ello la cierra.
  const cierra =
    receta?.estado === 'DISPENSADA_PARCIAL' &&
    estadoRecetaSegunLineas(
      todas.map((x) => (x.orden === l.orden ? 'NO_QUERIDA' : (x.estado ?? 'PENDIENTE'))),
      true,
    ) === 'DISPENSADA';

  if (l.estado === 'NO_QUERIDA')
    return (
      <Tarjeta titulo={`Medicamento ${l.orden}`}>
        {medicamento && <p className="mb-1 text-base font-semibold">{medicamento}</p>}
        <p className="font-semibold">No entregado: el propietario no lo quiere</p>
        {l.noQuerida && (
          <p className="text-sm text-texto-atenuado">
            Marcado por {l.noQuerida.porNombre} el {fecha(l.noQuerida.at)}
          </p>
        )}
        {msg && <Mensaje tipo={msg.t}>{msg.m}</Mensaje>}
        {receta && receta.estado !== 'DISPENSADA' && (
          <Boton className="mt-2" variante="secundario" onClick={() => void marcarNoQuerida(false)}>
            Deshacer
          </Boton>
        )}
      </Tarjeta>
    );

  if (l.estado === 'DISPENSADA')
    return (
      <Tarjeta titulo={`Medicamento ${l.orden}`}>
        <p className="font-semibold text-dispensar">Ya entregado</p>
      </Tarjeta>
    );

  return (
    <Tarjeta
      titulo={
        <span className="flex flex-wrap items-center gap-3">
          Medicamento {l.orden} <EstadoDecision decision={decision} />
        </span>
      }
    >
      {medicamento && <p className="mb-3 text-base font-semibold">{medicamento}</p>}
      <AvisoSuministro motivos={l.resultado.motivos.map((m) => m.code)} />
      {ev.psicotropo && (
        <p className="mb-2 font-semibold text-psicotropo">
          Psicótropo: un envase por receta, documento de quien lo retira y receta apartada.
        </p>
      )}
      <ListaMotivos motivos={l.resultado.motivos} />
      {decision === 'DISPENSAR' && ev.lotes?.recomendado && (
        <p className="mt-3">
          Lote recomendado <strong className="font-mono">{ev.lotes.recomendado.lote}</strong> (caduca el{' '}
          {fecha(ev.lotes.recomendado.caducidad)})
        </p>
      )}
      {decision === 'DISPENSAR_FRACCION' && ev.fraccion && <FormatosDisponibles fraccion={ev.fraccion} />}
      {!!ev.fraccion?.porClasificar && (
        <Mensaje tipo="aviso">
          Hay productos por clasificar como caja o fracción en Siweb360: sus existencias no se tienen en
          cuenta.{' '}
          {ev.cn && !clasificar && (
            <Boton variante="texto" onClick={() => setClasificar(true)}>
              Clasificar productos
            </Boton>
          )}
        </Mensaje>
      )}
      {clasificar && ev.cn && (
        <RelacionarSiweb
          cn={ev.cn}
          estado="POR_CLASIFICAR"
          onRelacionado={() => void qc.invalidateQueries({ queryKey: ['evaluacion', recetaId] })}
        />
      )}
      {sinFraccion.includes(l.orden) && (
        <Boton variante="texto" onClick={() => onSinFraccion(true)}>
          Volver a ofrecer la fracción
        </Boton>
      )}
      {decision === 'DISPENSAR_CON_AVISO' && ev.alternativaFormato && (
        <div className="mt-3 rounded-xl bg-dispensar-bg p-3">
          <p>
            Se puede dispensar <strong>{ev.alternativaFormato.envases}</strong> envase(s) de{' '}
            {ev.alternativaFormato.nombre} ({CN} {ev.alternativaFormato.cn}).
          </p>
          {ev.alternativaFormato.nota && <p className="mt-1 font-semibold">{ev.alternativaFormato.nota}</p>}
        </div>
      )}
      {decision === 'SUSTITUIR' && (
        <div className="mt-3 flex flex-col gap-2">
          <p className="font-semibold">El prescrito no está disponible. Sustitutos equivalentes con stock:</p>
          {ev.sustitutos.map((s, i) => (
            <div
              key={s.cn}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sustituir-bg p-3"
            >
              <span>
                {s.nombre} · {s.labtitular} · {CN} {s.cn} · caduca {fecha(s.caducidadFefo)}
                <strong className="ml-2">
                  Hasta {s.envases} {s.envases === 1 ? 'envase' : 'envases'}
                </strong>
                {s.psum && <strong className="ml-2 text-noconforme">Problemas de suministro</strong>}
                {s.modo === 'PRE' && (
                  <strong className="ml-2">
                    Necesita aprobación previa del garante (consúltale y regístrala)
                  </strong>
                )}
              </span>
              <Boton variante={i === 0 ? 'principal' : 'secundario'} onClick={() => void sustituir(s.cn)}>
                Iniciar sustitución
              </Boton>
            </div>
          ))}
        </div>
      )}
      {decision === 'PEDIR' && ev.pedido && (
        <div className="mt-3 rounded-xl bg-pedir-bg p-3">
          <p>
            Pedir {ev.pedido.nombre} ({CN} {ev.pedido.cn}, {ev.pedido.labtitular ?? '—'})
            {ev.pedido.psum && ' · con problemas de suministro'}
          </p>
          {ev.pedido.equivalentes.length > 0 && (
            <p className="mt-1 text-sm">
              Equivalentes sin stock:{' '}
              {ev.pedido.equivalentes
                .map((x) => `${x.nombre} (${x.cn})${x.psum ? ' · problemas de suministro' : ''}`)
                .join(', ')}
            </p>
          )}
          {ev.sustitucionBloqueada.length > 0 && (
            <p className="mt-1 text-sm">No se puede sustituir (ver motivos).</p>
          )}
          <Boton className="mt-2" variante="secundario" onClick={() => void pedir(ev.pedido!.cn)}>
            Añadir a lista de pedido
          </Boton>
        </div>
      )}
      {decision === 'PENDIENTE_STOCK' && (
        <>
          <p className="mt-3">
            No se ha podido confirmar el stock en Siweb360. Si sabes qué producto de Siweb360 vas a dispensar,
            relaciónalo y se vuelve a comprobar.
          </p>
          {ev.cn && (
            <RelacionarSiweb
              cn={ev.cn}
              estado={null}
              onRelacionado={() => void qc.invalidateQueries({ queryKey: ['evaluacion', recetaId] })}
            />
          )}
        </>
      )}
      {l.opcionesSoloPA && (
        <div className="mt-3">
          <p className="font-semibold">Opciones con ese principio activo (para llamar al veterinario):</p>
          <ul className="list-disc pl-6 text-sm">
            {l.opcionesSoloPA.map((o) => (
              <li key={o.cn}>
                {o.nombre} · {o.labtitular} · {CN} {o.cn} {o.enStock ? '· en stock' : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
      {msg && <Mensaje tipo={msg.t}>{msg.m}</Mensaje>}
      {(decision === 'DISPENSAR' || decision === 'DISPENSAR_CON_AVISO') && (
        <div className={ACCIONES_FIJAS}>
          <Boton data-testid={`dispensar-${l.orden}`} onClick={() => void irADispensar()}>
            Dispensar
          </Boton>
        </div>
      )}
      {decision === 'DISPENSAR_FRACCION' && (
        <div className={ACCIONES_FIJAS}>
          <Boton data-testid={`dispensar-fraccion-${l.orden}`} onClick={() => void irADispensar()}>
            Dispensar en fracción
          </Boton>
          <Boton
            variante="secundario"
            data-testid={`sin-fraccion-${l.orden}`}
            onClick={() => onSinFraccion(false)}
          >
            El propietario no quiere la fracción
          </Boton>
        </div>
      )}
      {decision === 'NO_CONFORME' && ev.forzable && (
        <div className="mt-4">
          <Boton variante="peligro" onClick={() => setForzar(true)}>
            Dispensar igualmente
          </Boton>
        </div>
      )}
      {l.lineaId && (
        <div className="mt-3">
          <BotonPreguntarLinea recetaLineaId={l.lineaId} etiqueta={`el medicamento ${l.orden}`} />
        </div>
      )}

      <BuscadorSustitutoLinea
        recetaId={recetaId}
        linea={l}
        prescritoNregistro={ev.cn ?? ev.pedido?.cn ?? null}
        especieId={especieId}
        indicacionTexto={indicacionTexto}
        onSustituido={async (sustitucionId) => {
          setMsg({
            t: 'ok',
            m: 'Sustitución registrada con éxito. Receta apartada en bandeja para firma del garante.',
          });
          await qc.invalidateQueries({ queryKey: ['evaluacion', recetaId] });
          void nav({
            to: '/recetas/$id/dispensar/$linea',
            params: { id: recetaId, linea: String(l.orden) },
            search: { sustitucion: sustitucionId },
          });
        }}
      />
      {receta && (todas.length > 1 || l.estado === 'PENDIENTE_ENTREGA') && (
        <Boton className="mt-3" variante="secundario" onClick={() => setPreguntarNoQuerida(true)}>
          El propietario no lo quiere
        </Boton>
      )}
      {preguntarNoQuerida && (
        <Dialogo
          titulo="El propietario no lo quiere"
          alEscape={() => setPreguntarNoQuerida(false)}
          pie={
            <>
              <Boton variante="secundario" onClick={() => setPreguntarNoQuerida(false)}>
                Cancelar
              </Boton>
              <Boton onClick={() => void marcarNoQuerida(true)}>Confirmar que no lo quiere</Boton>
            </>
          }
        >
          <p>
            <strong>{medicamento ?? `El medicamento ${l.orden}`}</strong> constará como recetado y no
            entregado. Si está pedido, el pedido se cancelará.
          </p>
          {receta?.tipo === 'papel' && (
            <p>
              La receta en papel se queda en la farmacia al entregar el resto: no servirá para recogerlo más
              adelante.
            </p>
          )}
          {cierra && (
            <p className="font-semibold">
              Es lo último que falta de esta receta: se cerrará y no se podrá deshacer.
            </p>
          )}
        </Dialogo>
      )}
      {forzar && (
        <ModalForzado
          codigos={forzables}
          usuario={usuario?.nombre ?? ''}
          onCancelar={() => setForzar(false)}
          onConfirmar={async (s) => {
            setForzar(false);
            try {
              const r = await post<Evaluacion>(`/api/recetas/${recetaId}/evaluar`, {
                forzados: { [l.orden]: s },
                sinFraccion,
              });
              const nueva = r.lineas.find((x) => x.orden === l.orden)!;
              if (
                !['DISPENSAR', 'DISPENSAR_FRACCION', 'DISPENSAR_CON_AVISO'].includes(nueva.resultado.decision)
              ) {
                setMsg({
                  t: 'error',
                  m: `Tras forzar, la línea queda en «${nueva.resultado.decision}»: no hay stock para dispensar.`,
                });
                return;
              }
              guardarForzado(recetaId, l.orden, s);
              await irADispensar({ forzado: '1' });
            } catch (e) {
              setMsg({ t: 'error', m: e instanceof ApiError ? e.message : 'Error' });
            }
          }}
        />
      )}
    </Tarjeta>
  );
}

/** Banda destacada con los problemas de suministro que informa CIMAVet (o que no se han podido comprobar). */
function AvisoSuministro({ motivos }: { motivos: string[] }) {
  if (motivos.includes('PROBLEMA_SUMINISTRO'))
    return (
      <p
        data-testid="aviso-suministro"
        className="mb-3 rounded-xl bg-noconforme-bg px-3 py-2 font-semibold text-noconforme"
      >
        Problemas de suministro según CIMAVet: si hay que pedirlo puede tardar o no llegar; valora sustituir.
      </p>
    );
  if (motivos.includes('SUMINISTRO_NO_COMPROBADO'))
    return (
      <p data-testid="aviso-suministro" className="mb-3 rounded-xl bg-fondo px-3 py-2 text-sm text-texto">
        No se ha podido comprobar en CIMAVet si hay problemas de suministro.
      </p>
    );
  return null;
}

interface ResultadoBusquedaItem {
  cn: string;
  nregistro: string;
  nombre: string;
  medicamento: string;
  labtitular: string | null;
  comerc?: boolean;
}

export function ModalSustitucionManual({
  candidatoNombre,
  candidatoCn,
  onCancelar,
  onConfirmar,
}: {
  candidatoNombre: string;
  candidatoCn: string;
  onCancelar: () => void;
  onConfirmar: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const valido = motivo.trim().length >= 5;
  return (
    <Dialogo
      idTitulo="titulo-sustitucion-manual"
      titulo="Confirmar sustitución por falta de existencias"
      icono={<Repeat className="h-5 w-5" />}
      ancho="max-w-lg"
      pie={
        <>
          <Boton variante="secundario" onClick={onCancelar}>
            Cancelar
          </Boton>
          <Boton disabled={!valido} onClick={() => onConfirmar(motivo.trim())}>
            Confirmar y sustituir
          </Boton>
        </>
      }
    >
      <p>
        Vas a sustituir el medicamento prescrito por <strong>{candidatoNombre}</strong> ({CN} {candidatoCn}).
      </p>
      <p className="text-sm text-texto-atenuado">
        La receta quedará separada para la firma posterior del farmacéutico garante (modo POST). Recuerda
        recabar la conformidad del tutor del animal y notificar al veterinario prescriptor.
      </p>
      <label className="flex flex-col gap-1">
        <span className="font-medium">
          Razón / Justificación de la sustitución <span className="text-noconforme">*</span>
        </span>
        <textarea
          className="min-h-20 rounded-lg border p-2.5 text-sm"
          placeholder="Ej.: Sin existencias del prescrito; sustituido por equivalente con acuerdo del cliente..."
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
        <span className="text-sm text-texto-atenuado">Mínimo 5 caracteres ({motivo.trim().length}/5).</span>
      </label>
    </Dialogo>
  );
}

export function BuscadorSustitutoLinea({
  recetaId,
  linea,
  prescritoNregistro,
  especieId: especieReceta,
  indicacionTexto,
  onSustituido,
}: {
  recetaId: string;
  linea: LineaEvaluada;
  prescritoNregistro?: string | null | undefined;
  especieId?: number | null | undefined;
  indicacionTexto?: string | undefined;
  onSustituido: (sustitucionId: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [candidatoElegido, setCandidatoElegido] = useState<ResultadoBusquedaItem | null>(null);
  const [comparando, setComparando] = useState(false);
  const [comparacion, setComparacion] = useState<RespuestaCompararMedicamentos | null>(null);
  const [mostrarModal, setMostrarModal] = useState(false);
  const [errorComp, setErrorComp] = useState<string | null>(null);
  const [especieElegida, setEspecieElegida] = useState<number | null>(null);
  const especieId = especieReceta ?? especieElegida;

  const cand = useBusquedaMedicamentos<ResultadoBusquedaItem>(busqueda, {
    activo: abierto && !candidatoElegido,
  });

  const seleccionarCandidato = async (c: ResultadoBusquedaItem) => {
    setCandidatoElegido(c);
    setComparando(true);
    setErrorComp(null);
    try {
      const prescrito = prescritoNregistro || c.nregistro;
      const res = await post<RespuestaCompararMedicamentos>('/api/medicamentos/comparar', {
        prescritoNregistro: prescrito,
        candidatoNregistro: c.nregistro,
        especieId,
        indicacion: indicacionTexto || undefined,
      });
      setComparacion(res);
    } catch (e) {
      setErrorComp(e instanceof ApiError ? e.message : 'Error al comparar medicamentos');
      setComparacion(null);
    } finally {
      setComparando(false);
    }
  };

  const confirmarSustitucion = async (motivo: string) => {
    if (!candidatoElegido) return;
    try {
      const r = await post<{ ok: boolean; sustitucionId: string }>(
        `/api/recetas/${recetaId}/lineas/${linea.orden}/sustituir-manual`,
        {
          cn: candidatoElegido.cn,
          nregistro: candidatoElegido.nregistro,
          motivo,
        },
      );
      setMostrarModal(false);
      onSustituido(r.sustitucionId);
    } catch (e) {
      setErrorComp(e instanceof ApiError ? e.message : 'Error al guardar la sustitución');
    }
  };

  return (
    <div className="mt-3 border-t border-borde pt-3">
      {!abierto ? (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-marca hover:underline"
          data-testid={`btn-buscar-sustituto-${linea.orden}`}
        >
          <Search aria-hidden className="h-4 w-4" />
          Buscar sustituto en vademécum o almacén
        </button>
      ) : (
        <div className="rounded-xl border border-marca/30 bg-superficie p-3.5 space-y-3 text-texto">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold text-sm text-marca">
              Comparador y selección de sustituto (Línea {linea.orden})
            </h4>
            <button
              type="button"
              onClick={() => {
                setAbierto(false);
                setCandidatoElegido(null);
                setComparacion(null);
              }}
              className="text-sm text-texto-atenuado hover:text-texto"
            >
              Cerrar
            </button>
          </div>
          {!especieReceta && (
            <SelectorEspecie
              etiqueta="La receta no tiene una especie de CIMAVet. Elígela para comparar:"
              valor={especieElegida}
              onElegir={(e) => {
                setEspecieElegida(e?.id ?? null);
                setCandidatoElegido(null);
                setComparacion(null);
              }}
            />
          )}
          <div>
            <label htmlFor={`busqueda-sust-${linea.orden}`} className="sr-only">
              Buscar medicamento sustituto
            </label>
            <input
              id={`busqueda-sust-${linea.orden}`}
              type="search"
              placeholder="Buscar por nombre, principio activo o Código nacional..."
              className="min-h-11 w-full rounded-lg border border-borde-campo p-2 text-sm"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              data-testid={`input-busqueda-sust-${linea.orden}`}
            />
            {!candidatoElegido && (
              <EstadoBusqueda
                estado={cand.estado}
                texto={busqueda}
                resultados={cand.resultados.length}
                onReintentar={cand.reintentar}
              />
            )}
          </div>

          {cand.resultados.length > 0 && !candidatoElegido && (
            <ListaResultados desfasada={cand.desfasada}>
              <ul className="divide-y divide-borde max-h-48 overflow-y-auto border rounded-lg text-sm">
                {cand.resultados.slice(0, 8).map((c) => (
                  <li key={c.cn} className="p-2 hover:bg-fondo flex items-center justify-between gap-2">
                    <div>
                      <strong className="block text-texto">{c.nombre}</strong>
                      <span className="text-sm text-texto-atenuado">
                        CN {c.cn} · {c.labtitular ?? '—'}
                      </span>
                    </div>
                    <Boton
                      variante="secundario"
                      tamano="sm"
                      disabled={especieId === null}
                      onClick={() => void seleccionarCandidato(c)}
                      data-testid={`btn-seleccionar-${c.cn}`}
                    >
                      Evaluar
                    </Boton>
                  </li>
                ))}
              </ul>
            </ListaResultados>
          )}

          {comparando && <Cargando texto="Evaluando equivalencia con el motor..." />}
          {errorComp && <Mensaje tipo="error">{errorComp}</Mensaje>}

          {comparacion && candidatoElegido && (
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between bg-fondo p-2 rounded-lg">
                <div>
                  <span className="text-xs font-semibold uppercase text-texto-atenuado">
                    Candidato evaluado
                  </span>
                  <p className="font-semibold text-texto">
                    {candidatoElegido.nombre} (CN {candidatoElegido.cn})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCandidatoElegido(null);
                    setComparacion(null);
                  }}
                  className="text-sm text-marca underline"
                >
                  Cambiar
                </button>
              </div>

              <div className="text-sm">
                <span className="font-semibold">Resultado de la evaluación: </span>
                <span
                  className={
                    comparacion.decision === 'EQUIVALENTE'
                      ? 'font-bold text-dispensar'
                      : 'font-bold text-noconforme'
                  }
                >
                  {comparacion.decision === 'EQUIVALENTE'
                    ? '✓ Equivalente reglamentario'
                    : '✗ No equivalente reglamentario'}
                </span>
                {comparacion.motivos.length > 0 && (
                  <p className="text-sm text-texto-atenuado mt-1">{comparacion.motivos.join(' · ')}</p>
                )}
              </div>

              <TablaComparativaCriterios comparativa={comparacion.evidencias.comparativa} />

              {comparacion.esBloqueanteDuro ? (
                <p className="rounded-lg bg-noconforme-bg p-2 text-sm font-semibold text-noconforme">
                  Bloqueo normativo estricto: este medicamento no admite sustitución por ley (medicamento
                  biológico, inmunológico o prescripción en cascada).
                </p>
              ) : (
                <div className="flex justify-end pt-1">
                  <Boton
                    variante="secundario"
                    onClick={() => setMostrarModal(true)}
                    data-testid={`btn-sustituir-motivo-${linea.orden}`}
                  >
                    Sustituir con motivo
                  </Boton>
                </div>
              )}
            </div>
          )}

          {mostrarModal && candidatoElegido && (
            <ModalSustitucionManual
              candidatoNombre={candidatoElegido.nombre}
              candidatoCn={candidatoElegido.cn}
              onCancelar={() => setMostrarModal(false)}
              onConfirmar={(motivo) => void confirmarSustitucion(motivo)}
            />
          )}
        </div>
      )}
    </div>
  );
}
