import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CircleAlert, CircleDashed } from 'lucide-react';
import {
  MAX_UNIDADES_INFORME,
  MOTIVOS_JUSTIFICACION,
  TEXTO_MOTIVO,
  claveLote,
  type InformeAnual,
  type LineaInforme,
  type MotivoJustificacion,
} from '@mmx/shared';
import { ApiError, api, get, post } from '../lib/api';
import { CN, fecha } from '../lib/textos';
import { MovimientosSinJustificar } from './movimientos-siweb';
import { Boton, Campo, Cargando, Dialogo, FILA_TABLA, Mensaje, Pildora, Tarjeta } from './ui';

export const SIN_DATOS_PERSONALES = 'No escribas nombres ni datos de clientes.';

const AVISO: Record<NonNullable<LineaInforme['aviso']>, string> = {
  SIN_RELACIONAR: 'Sin relacionar con un medicamento',
  SIN_LOTE: 'Siweb360 no dice el lote',
  SIN_CADUCIDAD: 'Siweb360 no dice la caducidad',
  ILIMITADO: 'Stock ilimitado en Siweb360: escribe las unidades que hay',
  NEGATIVO: 'Unidades negativas en Siweb360: escribe las que hay',
};
const ESTADO = {
  sin_confirmar: { texto: 'Sin confirmar', tono: 'neutro', icono: <CircleDashed aria-hidden /> },
  por_revisar: { texto: 'Por revisar', tono: 'sustituir', icono: <CircleAlert aria-hidden /> },
  confirmada: { texto: 'Confirmado', tono: 'dispensar', icono: <Check aria-hidden /> },
} as const;
const FILTROS = {
  sin_confirmar: 'Sin confirmar',
  por_revisar: 'Por revisar',
  diferencias: 'Con diferencias',
  todas: 'Todas',
} as const;
type Filtro = keyof typeof FILTROS;

const conDiferencias = (l: LineaInforme) =>
  l.unidadesCierre !== null && l.unidadesCierre !== (l.unidadesSiweb ?? 0) + l.ajusteLista;

/** «Coincide» solo vale si Siweb360 lo dice todo y nadie tiene que justificar nada. */
const puedeCoincidir = (l: LineaInforme) =>
  l.origen !== 'manual' &&
  l.cn !== null &&
  l.unidadesSiweb !== null &&
  l.unidadesSiweb >= 0 &&
  Boolean(l.loteSiweb ?? l.lote) &&
  Boolean(l.caducidadSiweb ?? l.caducidad);

/** «Hoy hay 8. Como desde el 1 de enero han salido 2, a 31 de diciembre había 10». */
function fraseAjuste(anio: number, unidades: number, ajuste: number): string | null {
  if (!ajuste) return null;
  const n = Math.abs(ajuste);
  const verbo = ajuste > 0 ? (n === 1 ? 'ha salido' : 'han salido') : n === 1 ? 'ha entrado' : 'han entrado';
  const cierre = unidades + ajuste;
  // No se corrige a 0: en un lote con dos caducidades, todo el ajuste va en una sola línea.
  const aviso =
    cierre < 0
      ? ` Sale una cantidad negativa: puede faltar por registrar una salida de ${anio + 1}, o el resto estar en otra línea del mismo lote.`
      : '';
  return `Hoy hay ${unidades}. Como desde el 1 de enero de ${anio + 1} ${verbo} ${n}, a 31 de diciembre había ${cierre}.${aviso}`;
}

const NO_CONFORMES: ReadonlySet<string> = new Set([
  'CADUCADO',
  'ROTURA',
  'ALERTA_SANITARIA',
  'DEVOLUCION_PROVEEDOR',
]);
/** El motivo de una línea no cambia las cifras: el no conforme se registra como retirada (FR-019). */
function AvisoNoConforme({ motivo, anioTerminado }: { motivo: string | null; anioTerminado: boolean }) {
  if (!motivo || !NO_CONFORMES.has(motivo)) return null;
  return (
    <p className="text-sm">
      Esto no cuenta como no conforme hasta que se registre.{' '}
      {anioTerminado ? (
        <>
          Una retirada nueva contaría en el año en curso. Si fue del año del informe,{' '}
          <Link to="/registros" className="underline">
            impórtala como retirada anterior
          </Link>
          .
        </>
      ) : (
        <Link to="/retiradas/nueva" className="underline">
          Registrar una nueva retirada
        </Link>
      )}
    </p>
  );
}

const mensajeDe = (e: unknown) => (e instanceof ApiError ? e.message : 'No se ha podido guardar.');

/** Paso 2 del informe anual (specs/030): una persona confirma cada lote. No hay botón para confirmarlos todos (FR-017). */
export function ConfirmarExistencias({ informe }: { informe: InformeAnual }) {
  const { anio, confirmacion: c } = informe;
  const url = `/api/informe-anual/${anio}`;
  const qc = useQueryClient();
  const q = useQuery({
    // Al acabar una lectura cambian el estado y la hora de la lista: se piden las líneas de nuevo.
    queryKey: ['informe-anual', anio, 'lineas', c.listaEstado, c.listaAt],
    queryFn: () => get<{ lineas: LineaInforme[] }>(`${url}/lineas`),
    placeholderData: (previas) => previas,
    staleTime: 0,
  });
  const terminada = c.terminadaAt !== null;
  const [filtro, setFiltro] = useState<Filtro>(terminada ? 'todas' : 'sin_confirmar');
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState(false);
  const [editando, setEditando] = useState<LineaInforme | 'nueva' | null>(null);
  const [reabriendo, setReabriendo] = useState(false);

  const hacer = async (accion: () => Promise<unknown>) => {
    setError(null);
    setEnCurso(true);
    try {
      await accion();
      await qc.invalidateQueries({ queryKey: ['informe-anual'] });
      return true;
    } catch (e) {
      setError(mensajeDe(e));
      return false;
    } finally {
      setEnCurso(false);
    }
  };

  const lineas = q.data?.lineas ?? [];
  const en = (l: LineaInforme, f: Filtro) =>
    f === 'todas' || (f === 'diferencias' ? conDiferencias(l) : l.estado === f);
  const buscado = texto.trim().toLowerCase();
  const visibles = lineas.filter(
    (l) =>
      en(l, filtro) &&
      [l.nombre, l.cn, l.loteSiweb, l.lote].some((x) => (x ?? '').toLowerCase().includes(buscado)),
  );
  const pendientes = c.total - c.confirmadas;
  const leyendo = c.listaEstado === 'leyendo';

  return (
    <Tarjeta titulo="Paso 2. Confirmar existencias">
      <div className="flex flex-col gap-5">
        <Mensaje tipo="info">
          Cuenta solo cajas enteras. No cuentes las cajas empezadas ni los envases devueltos por clientes: ya
          constan como salidas.
        </Mensaje>
        {!terminada && (
          <div className="flex flex-wrap items-center gap-3">
            <Boton
              variante="secundario"
              cargando={leyendo}
              disabled={enCurso}
              onClick={() => void hacer(() => post(`${url}/lista`))}
            >
              {c.listaAt ? 'Actualizar la lista' : 'Traer la lista de Siweb360'}
            </Boton>
            <Boton variante="contorno" disabled={enCurso} onClick={() => setEditando('nueva')}>
              Añadir un lote que falta
            </Boton>
          </div>
        )}
        <p role="status" aria-live="polite" className="text-sm">
          {leyendo
            ? 'Leyendo Siweb360. Puede tardar unos minutos; puedes seguir en otra pantalla.'
            : c.listaEstado === 'error'
              ? 'No se ha podido leer Siweb360. La lista anterior y lo confirmado siguen igual. Inténtalo otra vez.'
              : c.listaAt
                ? `Lista de Siweb360 del ${fecha(c.listaAt)}. ${c.confirmadas} de ${c.total} lotes confirmados.`
                : 'Todavía no se ha traído la lista de Siweb360.'}
        </p>
        {c.listaOmitidos > 0 && (
          <p className="text-sm text-texto-atenuado">
            {c.listaOmitidos === 1
              ? '1 producto con stock ilimitado no está relacionado con ningún medicamento y no aparece.'
              : `${c.listaOmitidos} productos con stock ilimitado no están relacionados con ningún medicamento y no aparecen.`}{' '}
            Si alguno lo es, añade su lote.
          </p>
        )}
        <div id="movimientos-sin-confirmar">
          <MovimientosSinJustificar anio={anio} />
        </div>
        {error && <Mensaje tipo="error">{error}</Mensaje>}
        {q.error && <Mensaje tipo="error">No se han podido cargar los lotes.</Mensaje>}
        {q.isLoading && <Cargando />}
        {lineas.length > 0 && (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <div role="group" aria-label="Lotes que se ven" className="flex flex-wrap gap-2">
                {(Object.keys(FILTROS) as Filtro[]).map((f) => (
                  <Boton
                    key={f}
                    variante={filtro === f ? 'principal' : 'contorno'}
                    aria-pressed={filtro === f}
                    onClick={() => setFiltro(f)}
                  >
                    {FILTROS[f]} ({lineas.filter((l) => en(l, f)).length})
                  </Boton>
                ))}
              </div>
              <Campo
                etiqueta="Buscar medicamento o lote"
                type="search"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
              />
            </div>
            {visibles.length === 0 ? (
              <p>No hay ningún lote en esta vista.</p>
            ) : (
              <div className="overflow-x-auto" role="region" aria-label="Lotes" tabIndex={0}>
                <table className="tabla">
                  <caption className="sr-only">Existencias por medicamento, lote y caducidad</caption>
                  <thead>
                    <tr>
                      {[
                        'Medicamento',
                        'Lote',
                        'Caducidad',
                        'En Siweb360',
                        'Según los registros',
                        'Hay',
                        'Estado',
                      ].map((t) => (
                        <th key={t} scope="col">
                          {t}
                        </th>
                      ))}
                      {!terminada && <th scope="col">Acciones</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.map((l) => (
                      <Fila
                        key={l.id}
                        l={l}
                        informe={informe}
                        acciones={
                          !terminada && (
                            <>
                              {puedeCoincidir(l) && l.estado !== 'confirmada' && (
                                <Boton
                                  tamano="sm"
                                  disabled={enCurso}
                                  onClick={() =>
                                    void hacer(() =>
                                      post(`${url}/lineas/${l.id}/confirmar`, {
                                        lote: l.loteSiweb ?? l.lote,
                                        caducidad: l.caducidadSiweb ?? l.caducidad,
                                        unidades: l.unidadesSiweb,
                                      }),
                                    )
                                  }
                                >
                                  Coincide
                                </Boton>
                              )}
                              <Boton
                                tamano="sm"
                                variante="contorno"
                                disabled={enCurso}
                                onClick={() => setEditando(l)}
                              >
                                {l.estado === 'confirmada' ? 'Cambiar' : 'Hay otra cantidad'}
                              </Boton>
                              {l.aviso === 'SIN_RELACIONAR' && !l.noEsMedicamento && (
                                <Boton
                                  tamano="sm"
                                  variante="texto"
                                  disabled={enCurso}
                                  onClick={() =>
                                    void hacer(() =>
                                      post(`${url}/lineas/${l.id}/confirmar`, { noEsMedicamento: true }),
                                    )
                                  }
                                >
                                  No es un medicamento
                                </Boton>
                              )}
                              {l.origen === 'manual' && !l.unidadesSiweb && (
                                <Boton
                                  tamano="sm"
                                  variante="texto"
                                  disabled={enCurso}
                                  onClick={() => void hacer(() => api('DELETE', `${url}/lineas/${l.id}`))}
                                >
                                  Quitar
                                </Boton>
                              )}
                            </>
                          )
                        }
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
        {terminada ? (
          <div className="flex flex-wrap items-center gap-3">
            <p>
              Confirmación terminada el {fecha(c.terminadaAt)}: <strong>{c.existencias} unidades</strong> a 31
              de diciembre.
            </p>
            <Boton variante="contorno" onClick={() => setReabriendo(true)}>
              Abrir otra vez la confirmación
            </Boton>
          </div>
        ) : pendientes > 0 ? (
          <Boton
            className="self-start"
            variante="secundario"
            onClick={() => {
              setTexto('');
              setFiltro(c.porRevisar === pendientes ? 'por_revisar' : 'sin_confirmar');
            }}
          >
            Para terminar {pendientes === 1 ? 'falta 1 lote' : `faltan ${pendientes} lotes`}: ver
          </Boton>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <Boton
              disabled={enCurso || leyendo || !informe.anioTerminado}
              onClick={() => void hacer(() => post(`${url}/terminar`))}
            >
              Terminar la confirmación
            </Boton>
            {!informe.anioTerminado && (
              <p className="text-sm text-texto-atenuado">
                Se puede terminar a partir del 1 de enero de {anio + 1}, con la lista de Siweb360 actualizada.
              </p>
            )}
          </div>
        )}
      </div>
      {editando && (
        <DialogoLote
          linea={editando === 'nueva' ? null : editando}
          informe={informe}
          onCerrar={() => setEditando(null)}
        />
      )}
      {reabriendo && (
        <DialogoMotivo
          titulo="Abrir otra vez la confirmación"
          etiqueta="Motivo"
          aceptar="Abrir otra vez"
          onAceptar={(motivo) => post(`${url}/reabrir`, { motivo })}
          onCerrar={() => setReabriendo(false)}
        >
          <p>Lo confirmado se conserva. Después habrá que terminarla de nuevo.</p>
        </DialogoMotivo>
      )}
    </Tarjeta>
  );
}

function Fila({ l, informe, acciones }: { l: LineaInforme; informe: InformeAnual; acciones: ReactNode }) {
  const estado = ESTADO[l.estado];
  const lote = l.lote ?? l.loteSiweb;
  const movimientos = informe.movimientosSinConfirmar.filter(
    (m) => m.cn === l.cn && m.lote && lote && claveLote(m.lote) === claveLote(lote),
  );
  const ajuste =
    l.unidades !== null
      ? fraseAjuste(informe.anio, l.unidades, l.ajuste ?? 0)
      : l.unidadesSiweb !== null
        ? fraseAjuste(informe.anio, l.unidadesSiweb, l.ajusteLista)
        : null;
  return (
    <tr className={FILA_TABLA}>
      <td>
        <strong>{l.nombre}</strong>
        {l.cn && (
          <span className="block text-sm">
            {CN} {l.cn}
          </span>
        )}
        {l.aviso && l.estado !== 'confirmada' && <span className="block text-sm">{AVISO[l.aviso]}</span>}
        {movimientos.map((m) => (
          <a key={m.id} href="#movimientos-sin-confirmar" className="block text-sm underline">
            {m.unidades > 0 ? `Entrada de ${m.unidades}` : `Salida de ${-m.unidades}`} el {fecha(m.fecha)} sin
            confirmar
          </a>
        ))}
        {l.noEsMedicamento && l.estado === 'por_revisar' && (
          <span className="block text-sm">
            Se marcó como «No es un medicamento», pero ahora está relacionado con uno
          </span>
        )}
        {ajuste && !l.noEsMedicamento && <span className="block text-sm">{ajuste}</span>}
        <AvisoNoConforme motivo={l.motivo} anioTerminado={informe.anioTerminado} />
      </td>
      <td>{lote ?? '—'}</td>
      <td>{fecha(l.caducidad ?? l.caducidadSiweb)}</td>
      <td>{l.unidadesSiweb ?? 'Ilimitado'}</td>
      <td>
        {l.saldoRegistro ?? '—'}
        {l.saldoIncompleto && <span className="block text-sm">Registros incompletos</span>}
      </td>
      <td>{l.noEsMedicamento ? 'No es un medicamento' : (l.unidades ?? '—')}</td>
      <td>
        <Pildora tono={estado.tono} icono={estado.icono}>
          {estado.texto}
        </Pildora>
        {l.motivo && <span className="block text-sm">{TEXTO_MOTIVO[l.motivo]}</span>}
        {l.nota && <span className="block text-sm">{l.nota}</span>}
        {l.confirmadaAt && (
          <span className="block text-sm">
            Por {l.confirmadaPor}, {fecha(l.confirmadaAt)}
          </span>
        )}
      </td>
      {acciones && (
        <td>
          <div className="flex flex-wrap gap-2">{acciones}</div>
        </td>
      )}
    </tr>
  );
}

function DialogoLote({
  linea: l,
  informe,
  onCerrar,
}: {
  linea: LineaInforme | null;
  informe: InformeAnual;
  onCerrar: () => void;
}) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    cn: l?.cn ?? '',
    lote: l?.lote ?? l?.loteSiweb ?? '',
    caducidad: l?.caducidad ?? l?.caducidadSiweb ?? '',
    unidades: String(l?.unidades ?? (l?.unidadesSiweb != null ? Math.max(0, l.unidadesSiweb) : '')),
    motivo: (l?.motivo ?? '') as MotivoJustificacion | '',
    nota: l?.nota ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const pideCn = !l || l.aviso === 'SIN_RELACIONAR';
  const campo = (k: keyof typeof v) => ({
    value: v[k],
    onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }),
  });
  const ajuste = l && v.unidades ? fraseAjuste(informe.anio, Number(v.unidades), l.ajusteLista) : null;
  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setGuardando(true);
    try {
      await post(`/api/informe-anual/${informe.anio}/lineas${l ? `/${l.id}/confirmar` : ''}`, {
        ...(pideCn ? { cn: v.cn } : {}),
        lote: v.lote,
        caducidad: v.caducidad,
        unidades: Number(v.unidades),
        ...(v.motivo ? { motivo: v.motivo } : {}),
        ...(v.nota.trim() ? { nota: v.nota } : {}),
      });
      await qc.invalidateQueries({ queryKey: ['informe-anual'] });
      onCerrar();
    } catch (err) {
      setError(mensajeDe(err));
      setGuardando(false);
    }
  };
  return (
    <Dialogo
      titulo={l ? `${l.nombre}: lo que hay` : 'Añadir un lote que falta'}
      alEscape={onCerrar}
      pie={
        <>
          <Boton variante="contorno" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" form="form-lote" cargando={guardando}>
            Guardar
          </Boton>
        </>
      }
    >
      <form
        id="form-lote"
        className="flex min-h-0 flex-col gap-3 overflow-y-auto p-1"
        onSubmit={(e) => void guardar(e)}
      >
        {error && <Mensaje tipo="error">{error}</Mensaje>}
        {pideCn && (
          <Campo
            etiqueta={CN}
            required
            inputMode="numeric"
            pattern="\d{6,7}"
            title="6 o 7 cifras"
            {...campo('cn')}
          />
        )}
        <Campo
          etiqueta="Lote"
          required
          maxLength={60}
          readOnly={l?.origen === 'registro'}
          {...campo('lote')}
        />
        <Campo etiqueta="Caducidad" type="date" required {...campo('caducidad')} />
        <Campo
          etiqueta="Unidades que hay"
          ayuda="Solo cajas enteras, sin empezar."
          type="number"
          min={0}
          max={MAX_UNIDADES_INFORME}
          step={1}
          required
          {...campo('unidades')}
        />
        {ajuste && <p className="text-sm">{ajuste}</p>}
        <label className="flex flex-col gap-1 text-sm font-medium">
          {l ? 'Motivo, si no coincide con Siweb360' : 'Motivo'}
          <select
            className="min-h-11 rounded-lg border border-borde-campo bg-superficie px-3 text-base"
            required={!l || l.origen === 'manual'}
            {...campo('motivo')}
          >
            <option value="">Elige un motivo</option>
            {MOTIVOS_JUSTIFICACION.map((m) => (
              <option key={m} value={m}>
                {TEXTO_MOTIVO[m]}
              </option>
            ))}
          </select>
        </label>
        <AvisoNoConforme motivo={v.motivo} anioTerminado={informe.anioTerminado} />
        <Campo
          etiqueta="Nota"
          ayuda={SIN_DATOS_PERSONALES}
          maxLength={500}
          required={v.motivo === 'OTRO'}
          {...campo('nota')}
        />
      </form>
    </Dialogo>
  );
}

/** Acción que se explica con un motivo (o sin él, si `etiqueta` es nula). */
export function DialogoMotivo({
  titulo,
  etiqueta,
  aceptar,
  children,
  onAceptar,
  onCerrar,
}: {
  titulo: string;
  etiqueta: string | null;
  aceptar: string;
  children: ReactNode;
  onAceptar: (motivo: string) => Promise<unknown>;
  onCerrar: () => void;
}) {
  const qc = useQueryClient();
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setGuardando(true);
    try {
      await onAceptar(motivo);
      await qc.invalidateQueries({ queryKey: ['informe-anual'] });
      onCerrar();
    } catch (err) {
      setError(mensajeDe(err));
      setGuardando(false);
      // Si las cifras han cambiado, el diálogo enseña ya las nuevas.
      await qc.invalidateQueries({ queryKey: ['informe-anual'] });
    }
  };
  return (
    <Dialogo
      titulo={titulo}
      enfocarTitulo
      alEscape={onCerrar}
      pie={
        <>
          <Boton variante="contorno" onClick={onCerrar}>
            Cancelar
          </Boton>
          <Boton type="submit" form="form-motivo" cargando={guardando}>
            {aceptar}
          </Boton>
        </>
      }
    >
      <form
        id="form-motivo"
        className="flex min-h-0 flex-col gap-3 overflow-y-auto p-1"
        onSubmit={(e) => void enviar(e)}
      >
        {children}
        {error && <Mensaje tipo="error">{error}</Mensaje>}
        {etiqueta && (
          <Campo
            etiqueta={etiqueta}
            ayuda={SIN_DATOS_PERSONALES}
            required
            minLength={5}
            maxLength={500}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
        )}
      </form>
    </Dialogo>
  );
}
