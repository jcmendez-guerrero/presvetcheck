import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@tanstack/react-router';
import { Loader2, Smartphone } from 'lucide-react';
import { segundosRestantes } from '../lib/codigos-pendientes';
import { enlaceMovil, useMovil } from '../lib/movil';
import { qrSvg } from '../lib/zxing';
import { Boton, Cargando, Dialogo, Mensaje } from './ui';

/** Botón de la cabecera: empareja un móvil con este PC mediante un código QR. */
export function BotonMovil() {
  const m = useMovil();
  const [abierto, setAbierto] = useState(false);
  // Al cerrar el diálogo, el motivo del fin del emparejamiento anterior ya se ha visto.
  const descartarMotivo = m?.descartarMotivoFin;
  const cerrar = useCallback(() => {
    setAbierto(false);
    descartarMotivo?.();
  }, [descartarMotivo]);
  if (!m) return null;
  return (
    <>
      <button
        type="button"
        data-testid="boton-movil"
        className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold hover:bg-fondo"
        onClick={() => setAbierto(true)}
        title={m.conectado ? 'Móvil conectado' : 'Usar el móvil para fotos y códigos'}
      >
        <Smartphone aria-hidden className="h-5 w-5" />
        Móvil
        {m.sesion && <span aria-label={m.conectado ? 'conectado' : 'esperando'} className={`h-2.5 w-2.5 rounded-full ${m.conectado ? 'bg-dispensar' : 'bg-dorado'}`} />}
      </button>
      {/* Portal a <body>: la cabecera es adhesiva y tiene su propia capa; dentro de ella, el menú taparía el velo. */}
      {abierto && createPortal(<DialogoMovil onCerrar={cerrar} />, document.body)}
    </>
  );
}

function DialogoMovil({ onCerrar }: { onCerrar: () => void }) {
  const m = useMovil()!;
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { sesion, abrir, conectado } = m;
  // Cuando el móvil se conecta mientras se muestra el QR, el diálogo sobra: se cierra solo.
  const yaConectado = useRef(conectado);
  useEffect(() => {
    if (!conectado || yaConectado.current) return;
    const t = setTimeout(onCerrar, 1500);
    return () => clearTimeout(t);
  }, [conectado, onCerrar]);

  useEffect(() => {
    if (!sesion) void abrir().catch(() => setError('No se ha podido preparar el emparejamiento'));
  }, [sesion, abrir]);
  useEffect(() => {
    if (sesion) void qrSvg(enlaceMovil(sesion)).then(setSvg, () => setError('No se ha podido generar el código QR'));
  }, [sesion]);

  return (
    <Dialogo
      titulo="Usar el móvil"
      icono={<Smartphone className="h-5 w-5" />}
      ancho="max-w-md"
      enfocarTitulo
      alEscape={onCerrar}
      pie={
        <>
          {sesion && (
            <Boton
              variante="secundario"
              onClick={() => {
                void m.cerrar();
                onCerrar();
              }}
            >
              Desconectar el móvil
            </Boton>
          )}
          <Boton onClick={onCerrar}>Cerrar</Boton>
        </>
      }
    >
      {m.motivoFin && <Mensaje tipo="aviso">{m.motivoFin}</Mensaje>}
      <p>
        Lee este código con la cámara del móvil. Desde el móvil podrás fotografiar recetas y leer los códigos de
        los envases; todo llega a esta pantalla.
      </p>
      {svg && sesion ? (
        <>
          {/* Fondo blanco fijo: el lector necesita el contraste también en el tema oscuro. */}
          <div
            className="mx-auto w-64 rounded-lg bg-white [&>svg]:h-auto [&>svg]:w-full"
            data-testid="qr-movil"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
          <p className="break-all text-center text-sm text-texto-atenuado">
            {enlaceMovil(sesion).replace(/#.*/, '')}
          </p>
          <p
            className={`text-center font-semibold ${m.conectado ? 'text-dispensar' : 'text-texto-atenuado'}`}
          >
            {m.conectado ? 'Móvil conectado' : 'Esperando al móvil…'}
          </p>
          <p className="text-center text-sm text-texto-atenuado">
            Válido hasta las{' '}
            {new Date(sesion.expiraAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}. No
            compartas este código.
          </p>
        </>
      ) : (
        !error && <Cargando texto="Preparando el código…" />
      )}
      {error && <Mensaje tipo="error">{error}</Mensaje>}
    </Dialogo>
  );
}

const horaCorta = (ms: number) => new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const cuentaAtras = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Avisos en el PC de lo que llega del móvil. */
export function AvisosMovil() {
  const m = useMovil();
  const navegar = useNavigate();
  if (!m) return null;
  return (
    <>
      {m.leyendo && (
        <p role="status" className="flex items-center justify-center gap-2 bg-pedir-bg px-4 py-1 text-sm font-semibold text-texto">
          <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin text-marca" /> Leyendo lo enviado desde el móvil…
        </p>
      )}
      {m.albaranSinDestino && (
        <p className="bg-pedir-bg px-4 py-1 text-center text-sm font-semibold text-texto">
          Ha llegado un albarán desde el móvil.{' '}
          <button
            type="button"
            className="underline"
            onClick={() => {
              const albaran = m.albaranSinDestino as string;
              m.descartarAvisoAlbaran();
              void navegar({ to: '/recepciones', search: { albaran } });
            }}
          >
            Abrir la recepción
          </button>
        </p>
      )}
      {m.errorAlbaran && (
        <p role="alert" className="bg-noconforme-bg px-4 py-1 text-center text-sm font-semibold text-noconforme">
          No se ha podido leer el documento enviado desde el móvil. Vuelve a enviarlo o registra la recepción a mano.{' '}
          <button type="button" className="underline" onClick={m.descartarAvisoAlbaran}>
            Cerrar
          </button>
        </p>
      )}
      {m.motivoFin && (
        <p role="alert" className="bg-noconforme-bg px-4 py-1 text-center text-sm font-semibold text-noconforme">
          {m.motivoFin}{' '}
          <button type="button" className="underline" onClick={m.descartarMotivoFin}>
            Cerrar
          </button>
        </p>
      )}
      {m.codigosPendientes.pendientes[0] && (
        <p role="status" data-testid="aviso-codigo-pendiente" className="bg-pedir-bg px-4 py-2 text-center text-sm font-semibold text-texto">
          Código recibido del móvil a las {horaCorta(m.codigosPendientes.pendientes[0].recibidoAt)} (
          {m.codigosPendientes.pendientes[0].raw.slice(0, 30)})
          {m.codigosPendientes.pendientes.length > 1 ? `, y ${m.codigosPendientes.pendientes.length - 1} más en espera` : ''}:
          abre una dispensación o una recepción y pulsa «Usar el código recibido». Caduca en{' '}
          {cuentaAtras(segundosRestantes(m.codigosPendientes.pendientes[0], Date.now()))}.
        </p>
      )}
      {m.codigosPendientes.aviso && (
        <p role="status" className="bg-pedir-bg px-4 py-1 text-center text-sm font-semibold text-texto">
          {m.codigosPendientes.aviso === 'exceso'
            ? 'Se ha descartado el código más antiguo: solo se guardan 5'
            : 'El código recibido ha caducado: vuelve a leer el envase'}{' '}
          <button type="button" className="underline" onClick={m.descartarAvisoCodigo}>
            Cerrar
          </button>
        </p>
      )}
    </>
  );
}
