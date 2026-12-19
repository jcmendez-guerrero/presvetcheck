import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../lib/a11y';
import { copiarAlPortapapeles } from '../lib/portapapeles';
import { Boton } from './ui';

/** Alternativa cuando el navegador no deja copiar: el texto ya seleccionado para copiarlo a mano. */
export function CopiaManual({ texto }: { texto: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, [texto]);
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span role="alert">
        El navegador no ha permitido copiar. Pulsa Ctrl+C (o Cmd+C en Mac) para copiarlo.
      </span>
      <textarea
        ref={ref}
        readOnly
        rows={6}
        value={texto}
        className="rounded-xl border border-borde bg-superficie p-3 font-mono text-xs text-texto"
      />
    </label>
  );
}

/** Elegir en qué formato se copia (specs/020). `onCerrar` debe ser estable: de él depende la trampa de foco. */
export function DialogoCopia({
  titulo,
  aviso,
  opciones,
  onCerrar,
}: {
  titulo: string;
  aviso: string;
  opciones: { etiqueta: string; texto: string }[];
  onCerrar: (copiada?: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [manual, setManual] = useState<string | null>(null);
  const cerrar = useRef(() => onCerrar()).current;
  useFocusTrap(ref, true, cerrar);
  const copiar = async (texto: string) => {
    if (await copiarAlPortapapeles(texto)) onCerrar(true);
    else setManual(texto);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className="flex max-h-full w-full max-w-md flex-col gap-3 overflow-auto rounded-2xl bg-superficie p-5 text-texto shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold text-marca dark:text-acento">{titulo}</h2>
          <button
            type="button"
            aria-label="Cerrar"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg"
            onClick={cerrar}
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>
        {opciones.map((o, i) => (
          <Boton
            key={o.etiqueta}
            variante="secundario"
            {...(i === 0 ? { 'data-autofocus': true } : {})}
            onClick={() => void copiar(o.texto)}
          >
            {o.etiqueta}
          </Boton>
        ))}
        {manual !== null && <CopiaManual texto={manual} />}
        <p className="text-xs text-texto-muted">{aviso}</p>
      </div>
    </div>
  );
}
