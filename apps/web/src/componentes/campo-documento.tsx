import type { TipoDocumento } from '@mmx/shared';
import { documentoValido } from '@mmx/domain';
import { Campo } from './ui';

const TIPOS: Record<TipoDocumento, string> = {
  DNI: 'DNI',
  NIE: 'NIE',
  OTRO: 'Pasaporte u otro documento',
};

/** Documento de identidad con su tipo: DNI y NIE comprueban la letra; de otro documento solo se mira la forma. */
export function CampoDocumento({
  etiqueta,
  tipo,
  valor,
  onChange,
}: {
  etiqueta: string;
  tipo: TipoDocumento;
  valor: string;
  onChange: (tipo: TipoDocumento, valor: string) => void;
}) {
  const mal = valor.trim() !== '' && !documentoValido(valor, tipo);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm">
        Tipo de documento
        <select
          className="min-h-11 rounded-xl border border-borde bg-superficie px-3 text-base text-texto"
          value={tipo}
          onChange={(e) => onChange(e.target.value as TipoDocumento, valor)}
        >
          {Object.entries(TIPOS).map(([k, texto]) => (
            <option key={k} value={k}>
              {texto}
            </option>
          ))}
        </select>
      </label>
      <Campo
        etiqueta={etiqueta}
        autoComplete="off"
        value={valor}
        onChange={(e) => onChange(tipo, e.target.value)}
        error={
          mal
            ? tipo === 'OTRO'
              ? 'Revisa el número: entre 5 y 20 letras y cifras. Si es un DNI o un NIE, la letra no es correcta.'
              : `El ${tipo} no es correcto: revisa el número y la letra`
            : null
        }
      />
    </div>
  );
}
