import { useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { textoAvisoInforme, type Establecimiento, type InformeAnual as Informe } from '@mmx/shared';
import { DocumentoInformeAnual } from '../componentes/documento-informe-anual';
import { Pagina } from '../componentes/layout';
import { MovimientosSinJustificar } from '../componentes/movimientos-siweb';
import { Boton, Campo, Cargando, Mensaje, Pildora, Tarjeta } from '../componentes/ui';
import { FilePenLine } from 'lucide-react';
import { ApiError, get, patch, put } from '../lib/api';
import { useAuth } from '../lib/auth';
import { hoyIso } from '../lib/textos';

const consulta = (anio: number) => ({
  queryKey: ['informe-anual', anio],
  queryFn: () => get<Informe>(`/api/informe-anual/${anio}`),
  // Las cifras cambian con cualquier registro: se piden de nuevo al volver a la pantalla.
  staleTime: 0,
});

/** Informe anual de existencias (specs/030): datos, balance y documento en borrador. */
export function InformeAnual() {
  const { tiene } = useAuth();
  const permitido = tiene('veterinaria_responsable', 'admin');
  const { anio: elegido } = useSearch({ from: '/informe-anual' });
  const navigate = useNavigate();
  const actual = Number(hoyIso().slice(0, 4));
  // Sin año en la dirección: el anterior si está empezado y sin cerrar; si no, el actual.
  const qActual = useQuery({ ...consulta(actual), enabled: permitido && !elegido });
  const anterior = qActual.data?.calculo.avisos.some((a) => a.codigo === 'ANIO_ANTERIOR_SIN_CERRAR');
  const anio = elegido ?? (qActual.data ? (anterior ? actual - 1 : actual) : null);
  const q = useQuery({ ...consulta(anio ?? actual), enabled: permitido && anio !== null });

  if (!permitido) return <Mensaje tipo="error">No tienes permiso para ver el informe anual.</Mensaje>;
  const error = q.error ?? qActual.error;
  if (error)
    return (
      <Mensaje tipo="error">
        {error instanceof ApiError ? error.message : 'No se ha podido cargar el informe.'}
      </Mensaje>
    );
  if (!q.data || !anio) return <Cargando />;
  const anios = [...new Set([...Array.from({ length: 6 }, (_, i) => actual - i), anio])].sort(
    (a, b) => b - a,
  );
  return (
    <>
      <div className="print:hidden">
        <Pagina
          titulo="Informe anual"
          descripcion="Inspección anual de medicamentos veterinarios, con las cifras de los registros de la app."
          acciones={
            <div className="flex items-center gap-3">
              <Pildora tono="sustituir" icono={<FilePenLine aria-hidden />}>
                Borrador
              </Pildora>
              <label className="flex items-center gap-2 text-sm font-medium">
                Año
                <select
                  className="min-h-11 rounded-lg border border-borde-campo bg-superficie px-3"
                  value={anio}
                  onChange={(e) =>
                    void navigate({ to: '/informe-anual', search: { anio: Number(e.target.value) } })
                  }
                >
                  {anios.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
            </div>
          }
        >
          <Avisos informe={q.data} />
          {/* Otro año empieza con los formularios limpios. */}
          <DatosYBalance key={anio} informe={q.data} />
          <MovimientosSinJustificar key={`mov-${anio}`} anio={anio} />
          <div>
            <Boton onClick={() => window.print()}>Imprimir o guardar en PDF</Boton>
          </div>
        </Pagina>
      </div>
      <div className="mt-5 print:mt-0">
        <DocumentoInformeAnual informe={q.data} />
      </div>
    </>
  );
}

function Avisos({ informe }: { informe: Informe }) {
  const { avisos } = informe.calculo;
  if (!avisos.length) return null;
  return (
    <Mensaje tipo="aviso">
      <ul className="flex list-disc flex-col gap-1 pl-5" aria-label="Avisos">
        {avisos.map((a) => (
          <li key={a.codigo}>
            {textoAvisoInforme(a)}{' '}
            {a.codigo === 'REGISTROS_INCOMPLETOS' && (
              <Link to="/registros" className="underline">
                Ir a los registros
              </Link>
            )}
            {a.codigo === 'ANIO_ANTERIOR_SIN_CERRAR' && (
              <Link to="/informe-anual" search={{ anio: informe.anio - 1 }} className="underline">
                Abrir el informe de {informe.anio - 1}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </Mensaje>
  );
}

const CAMPOS: [keyof Establecimiento, string][] = [
  ['nombre', 'Nombre del establecimiento'],
  ['nif', 'NIF'],
  ['direccion', 'Dirección'],
  ['poblacion', 'Población'],
];
const VACIO: Establecimiento = { nombre: '', nif: '', direccion: '', poblacion: '' };
const ORIGEN: Record<Informe['iniciales']['origen'], string> = {
  primer_informe: 'Es el primer informe: se parte de 0.',
  anio_anterior: 'Son las existencias confirmadas del año anterior.',
  manual: 'Escritas a mano.',
  falta: 'No hay informe definitivo del año anterior: escríbelas.',
};

function DatosYBalance({ informe }: { informe: Informe }) {
  const { iniciales, calculo } = informe;
  const qc = useQueryClient();
  const [datos, setDatos] = useState(informe.establecimiento ?? VACIO);
  const [valor, setValor] = useState(String(iniciales.valor ?? ''));
  const [motivo, setMotivo] = useState(iniciales.motivo ?? '');
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  const guardar = async (accion: () => Promise<unknown>, texto: string) => {
    setMensaje(null);
    setGuardando(true);
    try {
      await accion();
      await qc.invalidateQueries({ queryKey: ['informe-anual'] });
      setMensaje({ tipo: 'ok', texto });
    } catch (e) {
      setMensaje({ tipo: 'error', texto: e instanceof ApiError ? e.message : 'No se ha podido guardar.' });
    } finally {
      setGuardando(false);
    }
  };
  const cambiarIniciales = (body: { iniciales: number | null; inicialesMotivo: string | null }) =>
    guardar(() => patch(`/api/informe-anual/${informe.anio}`, body), 'Existencias iniciales guardadas.');

  // El documento ya lleva el resto de las cifras; estas no salen en él (FR-013).
  const soloPantalla: [string, number][] = [
    ['Robo o pérdida (incluidos en las salidas)', calculo.otrasSalidas.roboPerdida],
    ['Otros motivos (incluidos en las salidas)', calculo.otrasSalidas.otros],
    ['Revisiones de inventario que suman (no cuentan)', calculo.revisiones.entradas],
    ['Revisiones de inventario que restan (no cuentan)', calculo.revisiones.salidas],
  ];
  return (
    <Tarjeta titulo="Datos y balance">
      <div className="flex flex-col gap-6">
        {mensaje && <Mensaje tipo={mensaje.tipo}>{mensaje.texto}</Mensaje>}
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar(
              () => put('/api/informe-anual/establecimiento', datos),
              'Datos del establecimiento guardados.',
            );
          }}
        >
          <h3 className="font-bold">Datos del establecimiento</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {CAMPOS.map(([campo, etiqueta]) => (
              <Campo
                key={campo}
                etiqueta={etiqueta}
                required
                value={datos[campo]}
                onChange={(e) => setDatos({ ...datos, [campo]: e.target.value })}
              />
            ))}
          </div>
          <div>
            <Boton type="submit" variante="secundario" disabled={guardando}>
              Guardar los datos
            </Boton>
          </div>
        </form>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void cambiarIniciales({ iniciales: Number(valor), inicialesMotivo: motivo });
          }}
        >
          <h3 className="font-bold">Existencias a 1 de enero</h3>
          <p className="text-sm text-texto-atenuado">{ORIGEN[iniciales.origen]}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo
              etiqueta="Existencias iniciales (unidades)"
              type="number"
              min={0}
              step={1}
              required
              value={valor}
              onChange={(e) => setValor(e.target.value)}
            />
            <Campo
              etiqueta="Motivo del cambio"
              ayuda="No escribas nombres ni datos de clientes."
              required
              minLength={5}
              maxLength={500}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <Boton type="submit" variante="secundario" disabled={guardando}>
              Cambiar las existencias iniciales
            </Boton>
            {iniciales.origen === 'manual' && (
              <Boton
                variante="texto"
                disabled={guardando}
                onClick={() => {
                  setValor('0');
                  setMotivo('');
                  void cambiarIniciales({ iniciales: null, inicialesMotivo: null });
                }}
              >
                Quitar el cambio
              </Boton>
            )}
          </div>
        </form>
        <div>
          <h3 className="font-bold">Otras cifras del año</h3>
          <p className="text-sm text-texto-atenuado">Solo se ven aquí: no salen en el documento.</p>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm sm:max-w-lg">
            {soloPantalla.map(([concepto, n]) => (
              <div key={concepto} className="contents">
                <dt>{concepto}</dt>
                <dd className="text-right font-semibold">{n}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Tarjeta>
  );
}
