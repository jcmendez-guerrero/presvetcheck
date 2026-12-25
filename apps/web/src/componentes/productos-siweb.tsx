import { useState } from 'react';
import { ApiError, put } from '../lib/api';
import { Boton, Campo, Mensaje } from './ui';

export interface ProductoSiweb {
  variantId: number;
  sku: string | null;
  nombre: string | null;
  /** null = no se sabe si es la caja o una fracción. */
  tipo: 'caja' | 'fraccion' | null;
  formato: string | null;
  contenido: number | null;
}

/** Productos de Siweb360 de un código nacional: cuál es la caja y cuál una fracción (specs/031, historia 3). */
export function ProductosSiweb({
  cn,
  productos,
  onCambio,
}: {
  cn: string;
  productos: ProductoSiweb[];
  onCambio: () => void;
}) {
  if (!productos.length) return null;
  return (
    <ul className="flex flex-col gap-2" data-testid="productos-siweb">
      {productos.map((p) => (
        <Producto
          key={`${p.variantId}-${p.tipo}-${p.formato}-${p.contenido}`}
          cn={cn}
          p={p}
          onCambio={onCambio}
        />
      ))}
    </ul>
  );
}

function Producto({ cn, p, onCambio }: { cn: string; p: ProductoSiweb; onCambio: () => void }) {
  const [tipo, setTipo] = useState(p.tipo);
  const [formato, setFormato] = useState(p.formato ?? '');
  const [contenido, setContenido] = useState(p.contenido);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nombre = p.nombre ?? p.sku ?? `Producto ${p.variantId}`;

  const guardar = async () => {
    setOcupado(true);
    setError(null);
    try {
      await put('/api/admin/mapeo-siweb', {
        cn,
        variantId: p.variantId,
        tipo,
        ...(tipo === 'fraccion' ? { formato: formato.trim(), contenido } : {}),
      });
      onCambio();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se ha podido guardar');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <li className="rounded-lg bg-fondo p-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void guardar();
        }}
      >
        <fieldset>
          <legend className="font-semibold">{nombre}</legend>
          <p className="text-sm text-texto-atenuado">
            SKU {p.sku ?? '—'} ·{' '}
            {p.tipo === 'caja'
              ? 'Caja completa'
              : p.tipo === 'fraccion'
                ? `Fracción: ${p.formato}`
                : 'Por clasificar'}
          </p>
          {p.tipo === null && <p className="mt-1 font-semibold">¿Es la caja o una fracción?</p>}
          <div className="mt-1 flex flex-wrap gap-x-4">
            {(
              [
                ['caja', 'Caja completa'],
                ['fraccion', 'Fracción'],
              ] as const
            ).map(([valor, texto]) => (
              <label key={valor} className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  name={`tipo-${p.variantId}`}
                  className="h-5 w-5"
                  checked={tipo === valor}
                  onChange={() => setTipo(valor)}
                />
                {texto}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {tipo === 'fraccion' && (
              <>
                <Campo
                  etiqueta="Formato"
                  maxLength={80}
                  value={formato}
                  onChange={(e) => setFormato(e.target.value)}
                />
                <Campo
                  etiqueta="Unidades por formato (si se conocen)"
                  type="number"
                  min={1}
                  step={1}
                  value={contenido ?? ''}
                  onChange={(e) => setContenido(Math.trunc(Number(e.target.value)) || null)}
                />
              </>
            )}
            <Boton
              type="submit"
              variante="secundario"
              aria-label={`Guardar ${nombre}`}
              disabled={ocupado || !tipo || (tipo === 'fraccion' && !formato.trim())}
            >
              {ocupado ? 'Guardando…' : 'Guardar'}
            </Boton>
          </div>
        </fieldset>
      </form>
      {error && <Mensaje tipo="error">{error}</Mensaje>}
    </li>
  );
}
