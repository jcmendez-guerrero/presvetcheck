import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { CodigoIncidencia } from '@mmx/shared';
import { textoDefecto } from '@mmx/shared';
import { Boton, Dialogo } from './ui';

export interface SolicitudForzado {
  codigos: CodigoIncidencia[];
  motivo: string;
  aceptaRiesgos: boolean;
}

/**
 * Ventana de forzado (SPEC §4.1.6.3): lista los defectos, exige la casilla de responsabilidad y un motivo
 * de al menos 15 caracteres. El botón de confirmar no es el principal. La API vuelve a validarlo todo.
 */
export function ModalForzado({
  codigos,
  onCancelar,
  onConfirmar,
  usuario,
}: {
  codigos: CodigoIncidencia[];
  onCancelar: () => void;
  onConfirmar: (s: SolicitudForzado) => void;
  usuario: string;
}) {
  const [acepta, setAcepta] = useState(false);
  const [motivo, setMotivo] = useState('');
  const ok = acepta && motivo.trim().length >= 15;
  return (
    <Dialogo
      idTitulo="titulo-forzado"
      titulo="Dispensar igualmente"
      icono={<TriangleAlert className="h-5 w-5 text-noconforme" />}
      pie={
        <>
          <Boton onClick={onCancelar}>Cancelar y no dispensar</Boton>
          <Boton
            variante="peligro"
            disabled={!ok}
            onClick={() => onConfirmar({ codigos, motivo, aceptaRiesgos: acepta })}
          >
            Confirmar el forzado
          </Boton>
        </>
      }
    >
      <p>La receta no cumple estos requisitos:</p>
      <ul className="list-disc pl-6">
        {codigos.map((c) => (
          <li key={c} className="font-semibold text-noconforme">
            {textoDefecto(c, { fecha: '(ver envase)', linea: '' }).titulo}
          </li>
        ))}
      </ul>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-6 w-6 shrink-0"
          checked={acepta}
          onChange={(e) => setAcepta(e.target.checked)}
        />
        <span>
          Entiendo los riesgos de dispensar una receta que no cumple los requisitos y asumo la responsabilidad
        </span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-medium">Motivo (mínimo 15 caracteres)</span>
        <textarea
          className="min-h-24 rounded-lg border p-2.5"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
        <span className="text-sm text-texto-atenuado">
          {motivo.trim().length}/15 · Se registrará a nombre de {usuario} y figurará en el reporte semanal
          para el farmacéutico garante.
        </span>
      </label>
    </Dialogo>
  );
}
