import { motivoNoElegible, textoContenido, textoMaximo } from '../lib/presentaciones';
import { CN } from '../lib/textos';
import type { PresentacionElegible } from '../lib/tipos';

/** Tamaños del mismo medicamento que se pueden entregar en lugar del recetado (specs/033). */
export function ElegirPresentacion({
  opciones,
  elegida,
  manual,
  onElegir,
}: {
  opciones: PresentacionElegible[];
  elegida: string;
  /** Alta manual: se registra lo que se entregó, aunque incumpla la regla. */
  manual: boolean;
  onElegir: (cn: string) => void;
}) {
  if (opciones.length < 2) return null;
  const actual = opciones.find((p) => p.cn === elegida);
  return (
    // Plegado: el lote y el campo de escaneo deben verse sin desplazarse (specs/023).
    <details className="rounded-xl border border-borde bg-superficie text-texto">
      <summary className="min-h-11 cursor-pointer px-3 py-2.5" data-testid="abrir-presentaciones">
        <span className="font-semibold text-marca">Entregar otro tamaño</span> · Elegido:{' '}
        {actual && textoContenido(actual)}
        {actual === opciones[0] && ' (el recetado)'}
      </summary>
      <fieldset data-testid="elegir-presentacion" className="flex flex-col gap-2 border-t border-borde p-3">
        <legend className="mb-2 text-sm">
          Puedes entregar otro tamaño del mismo medicamento si en total no se supera la cantidad recetada.
        </legend>
        {opciones.map((p, i) => {
          const motivo = motivoNoElegible(p);
          return (
            <label
              key={p.cn}
              className={`flex min-h-11 items-start gap-3 rounded-xl p-3 ${p.cn === elegida ? 'bg-dispensar-bg' : 'bg-fondo'}`}
            >
              <input
                type="radio"
                name="presentacion"
                className="mt-0.5 h-5 w-5 shrink-0"
                data-testid={`presentacion-${p.cn}`}
                checked={p.cn === elegida}
                disabled={!!motivo && !manual}
                onChange={() => onElegir(p.cn)}
              />
              <span>
                <span className="font-semibold">{textoContenido(p)}</span>
                {i === 0 && ' (el recetado)'}
                <span className="block text-sm">
                  {CN} {p.cn}
                  {!motivo && ` · ${textoMaximo(p)}`}
                </span>
                {p.contenido && <span className="block text-xs text-texto-atenuado">{p.nombre}</span>}
                {motivo && (
                  <span className="block text-sm font-semibold">
                    {motivo}
                    {manual && ' Se registrará con aviso.'}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
    </details>
  );
}
