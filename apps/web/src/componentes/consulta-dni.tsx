import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import type {
  ApunteConsultaDni,
  RespuestaConsultaDni,
  RespuestaConsultasDni,
  RespuestaMotivosDni,
  RespuestaVistaPreviaDni,
} from '@mmx/shared';
import { useFocusTrap } from '../lib/a11y';
import { ApiError, descargar, get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fecha } from '../lib/textos';
import { Boton, Campo, Cargando, Mensaje, Tarjeta } from './ui';

/** DNI completo por obligación legal (specs/023). La API vuelve a comprobar el permiso y la justificación. */
const VISIBLE_MS = 120_000;
const LISTA = 'consultas-dni';

const VACIA = { motivo: '', referencia: '', destinatario: '', explicacion: '' };
type Justificacion = typeof VACIA;
/** Mensaje por campo; en `general`, el que no es de ningún campo del formulario. */
type Errores = Partial<Record<keyof Justificacion | 'cn' | 'lote' | 'general', string>>;

const CAMPOS = ['motivo', 'referencia', 'destinatario', 'explicacion', 'cn', 'lote'] as const;
function erroresDe(e: unknown): Errores {
  if (!(e instanceof ApiError)) return { general: 'No se ha podido completar. Inténtalo de nuevo.' };
  const campo = e.detalles?.campo;
  const porCampo: Record<string, string> = typeof campo === 'string' ? { [campo]: e.message } : e.campos;
  return CAMPOS.some((c) => porCampo[c]) ? porCampo : { general: e.message };
}
/** Lleva el foco al primer campo rechazado, para que el lector de pantalla lea su error. */
function useFocoEnError(ref: RefObject<HTMLElement | null>, errores: Errores) {
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [ref, errores]);
}
const cuerpo = (j: Justificacion) => ({ ...j, explicacion: j.explicacion || null });

const SinDobleFactor = () => (
  <Mensaje tipo="aviso">Para ver el DNI completo tienes que entrar con doble factor.</Mensaje>
);

function CamposJustificacion({
  valor,
  onCambio,
  errores,
}: {
  valor: Justificacion;
  onCambio: (j: Justificacion) => void;
  errores: Errores;
}) {
  const id = useId();
  const q = useQuery({
    queryKey: ['motivos-dni'],
    queryFn: () => get<RespuestaMotivosDni>('/api/registros/dni/motivos'),
  });
  const motivos = q.data?.motivos ?? [];
  const control = 'min-h-11 rounded-xl border border-borde bg-superficie px-3 text-base text-texto';
  const error = (campo: 'motivo' | 'explicacion') =>
    errores[campo] && (
      <span id={`${id}-${campo}`} className="text-xs font-semibold text-noconforme">
        {errores[campo]}
      </span>
    );
  return (
    <>
      <Mensaje tipo="info">
        No escribas nombres, DNI ni otros datos personales. Esta consulta queda registrada.
      </Mensaje>
      {q.isError && (
        <Mensaje tipo="error">
          No se han podido cargar los motivos.{' '}
          <Boton variante="texto" onClick={() => void q.refetch()}>
            Reintentar
          </Boton>
        </Mensaje>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Motivo legal</span>
        <select
          required
          data-autofocus
          className={control}
          value={valor.motivo}
          aria-invalid={errores.motivo ? true : undefined}
          aria-describedby={errores.motivo ? `${id}-motivo` : undefined}
          onChange={(e) => onCambio({ ...valor, motivo: e.target.value, explicacion: '' })}
        >
          <option value="">Elige un motivo</option>
          {motivos.map((m) => (
            <option key={m.codigo} value={m.codigo}>
              {m.texto}
            </option>
          ))}
        </select>
        {error('motivo')}
      </label>
      <Campo
        etiqueta="Referencia"
        ayuda="Número de expediente o del requerimiento."
        required
        minLength={3}
        maxLength={100}
        autoComplete="off"
        value={valor.referencia}
        error={errores.referencia}
        onChange={(e) => onCambio({ ...valor, referencia: e.target.value })}
      />
      <Campo
        etiqueta="Organismo o destinatario"
        ayuda="Quién lo pide, sin nombres de personas."
        required
        minLength={3}
        maxLength={150}
        autoComplete="off"
        value={valor.destinatario}
        error={errores.destinatario}
        onChange={(e) => onCambio({ ...valor, destinatario: e.target.value })}
      />
      {motivos.find((m) => m.codigo === valor.motivo)?.exigeExplicacion && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Explicación</span>
          <textarea
            required
            minLength={10}
            maxLength={500}
            rows={3}
            className={`${control} py-2`}
            value={valor.explicacion}
            aria-invalid={errores.explicacion ? true : undefined}
            aria-describedby={errores.explicacion ? `${id}-explicacion` : undefined}
            onChange={(e) => onCambio({ ...valor, explicacion: e.target.value })}
          />
          {error('explicacion')}
        </label>
      )}
      {errores.general && <Mensaje tipo="error">{errores.general}</Mensaje>}
    </>
  );
}

/**
 * Ver el DNI de una salida. El dato vive solo en el estado de este diálogo (nunca en la caché de consultas): se borra a
 * los 2 minutos, al cerrar y al cambiar de pantalla. `onCerrar` debe ser estable: de él depende la trampa de foco.
 */
export function DialogoDni({ salidaId, onCerrar }: { salidaId: string; onCerrar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  useFocusTrap(ref, true, onCerrar);
  const { usuario } = useAuth();
  const qc = useQueryClient();
  const [justificacion, setJustificacion] = useState(VACIA);
  const [errores, setErrores] = useState<Errores>({});
  const [enviando, setEnviando] = useState(false);
  const [dni, setDni] = useState<RespuestaConsultaDni | null>(null);
  const [restante, setRestante] = useState(0);
  const [oculto, setOculto] = useState(false);
  useFocoEnError(ref, errores);

  useEffect(() => {
    if (!dni) return;
    // El botón que tenía el foco ya no está.
    titulo.current?.focus();
    const fin = Date.now() + VISIBLE_MS;
    const t = setInterval(() => {
      const ms = fin - Date.now();
      setRestante(ms);
      if (ms > 0) return;
      setDni(null);
      setOculto(true);
    }, 1000);
    return () => clearInterval(t);
  }, [dni]);

  const ver = async () => {
    setEnviando(true);
    setErrores({});
    try {
      const r = await post<RespuestaConsultaDni>('/api/registros/dni/consulta', {
        salidaId,
        ...cuerpo(justificacion),
      });
      setRestante(VISIBLE_MS);
      setDni(r);
      void qc.invalidateQueries({ queryKey: [LISTA] });
    } catch (e) {
      setErrores(erroresDe(e));
    } finally {
      setEnviando(false);
    }
  };

  const segundos = Math.max(0, Math.ceil(restante / 1000));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label="Ver DNI completo"
        className="flex max-h-full w-full max-w-md flex-col gap-3 overflow-auto rounded-2xl bg-superficie p-5 text-texto shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2
            ref={titulo}
            tabIndex={-1}
            className="text-lg font-bold text-marca outline-none dark:text-acento"
          >
            Ver DNI completo
          </h2>
          <button
            type="button"
            aria-label="Cerrar"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg"
            onClick={onCerrar}
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>
        {/* Solo avisa al mostrar y al ocultar; la cuenta atrás va fuera para no leerse cada segundo. */}
        <p role="status" className={oculto ? 'font-medium' : 'sr-only'}>
          {dni ? 'DNI a la vista durante 2 minutos.' : oculto ? 'El DNI se ha vuelto a ocultar.' : ''}
        </p>
        {!usuario?.mfa ? (
          <SinDobleFactor />
        ) : dni ? (
          <>
            <dl className="flex flex-col gap-3" data-testid="dni-completo">
              {(
                [
                  ['Propietario', dni.propietario],
                  ['Persona que retiró el medicamento', dni.retira],
                ] as const
              ).map(
                ([etiqueta, valor]) =>
                  valor && (
                    <div key={etiqueta}>
                      <dt className="text-sm font-medium">{etiqueta}</dt>
                      <dd className="font-mono text-xl font-bold">{valor}</dd>
                    </div>
                  ),
              )}
            </dl>
            <p className="text-sm text-texto-muted">
              Se ocultará en {Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, '0')}
            </p>
          </>
        ) : (
          !oculto && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (!enviando) void ver();
              }}
            >
              <CamposJustificacion valor={justificacion} onCambio={setJustificacion} errores={errores} />
              <Boton type="submit" cargando={enviando}>
                Ver DNI completo
              </Boton>
            </form>
          )
        )}
      </div>
    </div>
  );
}

/** Exportación del periodo de la pantalla: primero se comprueba qué llevará y después se descarga. */
function ExportarDni({ desde, hasta }: { desde: string; hasta: string }) {
  const form = useRef<HTMLFormElement>(null);
  const qc = useQueryClient();
  const [cn, setCn] = useState('');
  const [lote, setLote] = useState('');
  const [justificacion, setJustificacion] = useState(VACIA);
  const [errores, setErrores] = useState<Errores>({});
  useFocoEnError(form, errores);
  const [ocupado, setOcupado] = useState(false);
  const [descargado, setDescargado] = useState(false);
  const [recuento, setRecuento] = useState<(RespuestaVistaPreviaDni & { filtros: string }) | null>(null);
  const filtros = { desde, hasta, cn: cn.trim() || null, lote: lote.trim() || null };
  const clave = JSON.stringify(filtros);
  // Si cambia un filtro (también el periodo), el recuento deja de valer y hay que comprobar otra vez.
  const vigente = recuento?.filtros === clave ? recuento : null;

  const hacer = async (accion: () => Promise<void>) => {
    setOcupado(true);
    setErrores({});
    setDescargado(false);
    try {
      await accion();
    } catch (e) {
      setErrores(erroresDe(e));
    } finally {
      setOcupado(false);
    }
  };
  const comprobar = () =>
    hacer(async () => {
      const r = await post<RespuestaVistaPreviaDni>('/api/registros/dni/exportacion/vista-previa', filtros);
      setRecuento({ filtros: clave, ...r });
    });
  const limpiar = () => {
    setRecuento(null);
    setJustificacion(VACIA);
    setErrores({});
  };
  const bajar = (formato: 'xlsx' | 'csv') => {
    if (!form.current?.reportValidity()) return;
    void hacer(async () => {
      await descargar('/api/registros/dni/exportacion', `salidas-dni-completo-${desde}_${hasta}.${formato}`, {
        ...filtros,
        ...cuerpo(justificacion),
        formato,
      });
      limpiar();
      setDescargado(true);
      void qc.invalidateQueries({ queryKey: [LISTA] });
    });
  };

  return (
    <form
      ref={form}
      className="flex max-w-2xl flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ocupado) void comprobar();
      }}
    >
      <h3 className="font-bold">Exportar</h3>
      <p className="text-sm">
        Salidas del {fecha(desde)} al {fecha(hasta)} (el periodo elegido arriba). Acota por medicamento o lote
        para entregar solo lo que se pide.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo
          etiqueta="Código nacional (opcional)"
          inputMode="numeric"
          value={cn}
          error={errores.cn}
          onChange={(e) => setCn(e.target.value)}
        />
        <Campo
          etiqueta="Lote (opcional)"
          value={lote}
          maxLength={60}
          error={errores.lote}
          onChange={(e) => setLote(e.target.value)}
        />
      </div>
      <CamposJustificacion valor={justificacion} onCambio={setJustificacion} errores={errores} />
      {vigente ? (
        <>
          <Mensaje tipo={vigente.dnis ? 'aviso' : 'info'}>
            Se incluirán {vigente.salidas} salidas con {vigente.dnis} DNI
          </Mensaje>
          <div className="flex flex-wrap gap-3">
            <Boton disabled={!vigente.dnis} cargando={ocupado} onClick={() => bajar('xlsx')}>
              Descargar Excel
            </Boton>
            <Boton
              variante="secundario"
              disabled={!vigente.dnis}
              cargando={ocupado}
              onClick={() => bajar('csv')}
            >
              Descargar CSV
            </Boton>
            <Boton variante="texto" onClick={limpiar}>
              Cancelar
            </Boton>
          </div>
        </>
      ) : (
        // Contar no exige la justificación; descargar, sí.
        <Boton type="submit" formNoValidate variante="secundario" className="self-start" cargando={ocupado}>
          Comprobar
        </Boton>
      )}
      {descargado && (
        <Mensaje tipo="ok">Fichero descargado. Bórralo de este equipo cuando lo hayas entregado.</Mensaje>
      )}
    </form>
  );
}

function alcance(a: ApunteConsultaDni['alcance']): string {
  if (a.salidaId) return `Una salida (ID ${a.salidaId})`;
  if (!a.desde || !a.hasta) return '—';
  return [
    `Del ${fecha(a.desde)} al ${fecha(a.hasta)}`,
    ...(a.cn ? [`código nacional ${a.cn}`] : []),
    ...(a.lote ? [`lote ${a.lote}`] : []),
    ...(a.numSalidas === null ? [] : [`${a.numSalidas} salidas`]),
  ].join(', ');
}

function ListaConsultasDni({ desde, hasta }: { desde: string; hasta: string }) {
  const q = useQuery({
    queryKey: [LISTA, desde, hasta],
    queryFn: () => get<RespuestaConsultasDni>(`/api/registros/dni/consultas?desde=${desde}&hasta=${hasta}`),
    enabled: !!desde && !!hasta && desde <= hasta,
  });
  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-bold">Consultas de DNI</h3>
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
              Consultas de DNI del {fecha(desde)} al {fecha(hasta)}
            </caption>
            <thead className="border-b border-borde text-left">
              <tr>
                {[
                  'Fecha y hora',
                  'Persona',
                  'Resultado',
                  'Motivo',
                  'Referencia',
                  'Destinatario',
                  'Alcance',
                  'Número de DNI',
                ].map((c) => (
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
                  <td className="p-2">
                    {c.tipo === 'consulta' ? 'Consulta' : 'Exportación'}{' '}
                    {c.resultado === 'concedida' ? 'concedida' : 'denegada'}
                  </td>
                  <td className="p-2">
                    {c.motivoTexto ?? c.motivo ?? '—'}
                    {c.explicacion && <span className="block text-texto-muted">{c.explicacion}</span>}
                  </td>
                  <td className="p-2">{c.referencia ?? '—'}</td>
                  <td className="p-2">{c.destinatario ?? '—'}</td>
                  <td className="p-2">{alcance(c.alcance)}</td>
                  <td className="p-2">{c.numDni ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Administración exporta y ve la lista; la veterinaria responsable, solo la lista; el resto no ve la tarjeta. */
export function TarjetaDni({ desde, hasta }: { desde: string; hasta: string }) {
  const { usuario, tiene } = useAuth();
  if (!tiene('admin', 'veterinaria_responsable')) return null;
  return (
    <Tarjeta titulo="DNI completo por obligación legal">
      <div className="flex flex-col gap-6">
        {tiene('admin') && (usuario?.mfa ? <ExportarDni desde={desde} hasta={hasta} /> : <SinDobleFactor />)}
        <ListaConsultasDni desde={desde} hasta={hasta} />
      </div>
    </Tarjeta>
  );
}
