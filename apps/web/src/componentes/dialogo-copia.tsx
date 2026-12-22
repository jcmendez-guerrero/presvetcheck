import { useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { copiarAlPortapapeles } from '../lib/portapapeles';
import { Boton, Dialogo } from './ui';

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
        className="rounded-xl border border-borde bg-superficie p-3 font-mono text-sm text-texto"
      />
    </label>
  );
}

/** Elegir en qué formato se copia (specs/020). */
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
  const [manual, setManual] = useState<string | null>(null);
  const copiar = async (texto: string) => {
    if (await copiarAlPortapapeles(texto)) onCerrar(true);
    else setManual(texto);
  };
  return (
    <Dialogo
      titulo={titulo}
      icono={<Copy className="h-5 w-5" />}
      ancho="max-w-md"
      alEscape={() => onCerrar()}
      pie={
        <Boton variante="contorno" onClick={() => onCerrar()}>
          Cerrar
        </Boton>
      }
    >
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
      <p className="text-sm text-texto-atenuado">{aviso}</p>
    </Dialogo>
  );
}
