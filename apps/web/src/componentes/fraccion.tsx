import { Plus, Trash2 } from 'lucide-react';
import { useState, type FocusEvent, type ReactNode } from 'react';
import { compararFraccion, parseFraccion, type ComparacionFraccion, type ParteFraccion } from '@mmx/domain';
import type { FraccionDispensada } from '@mmx/shared';
import { fecha } from '../lib/textos';
import type { EvidenciaFraccion, Lote } from '../lib/tipos';
import { Boton, Campo, Mensaje, Tarjeta } from './ui';

/** Una parte de la entrega: un lote de un formato. `caja` = tomada de una caja, en unidades de dosificación. */
export interface ParteEntrega {
  variante: number | 'caja' | null;
  cantidad: number | null;
  lote: string;
  caducidad: string | null;
}
export interface EntregaFraccion {
  partes: ParteEntrega[];
  motivo: FraccionDispensada['motivo'] | null;
  acuerdo: boolean;
  confirma: boolean;
}
const PARTE_VACIA: ParteEntrega = { variante: null, cantidad: null, lote: '', caducidad: null };
export const ENTREGA_VACIA: EntregaFraccion = {
  partes: [PARTE_VACIA],
  motivo: null,
  acuerdo: false,
  confirma: false,
};

export interface ContextoFraccion {
  evidencia: EvidenciaFraccion | undefined;
  /** Lote recomendado de las cajas, para lo que se toma de una caja. */
  loteCaja: Pick<Lote, 'lote' | 'caducidad'> | null;
  psicotropo: boolean;
  /** Alta manual: la entrega ya ocurrió y sus defectos quedan como aviso. */
  manual: boolean;
  /** Entrega pasada: ni existencias ni lote recomendado. */
  pasada: boolean;
  /** El servidor ha pedido confirmar la cantidad (por ejemplo, por una entrega anterior de la misma línea). */
  pideConfirmar: boolean;
}

const unidadDe = (ev: EvidenciaFraccion | undefined) => parseFraccion(ev?.texto)?.unidad ?? 'unidad';

export const loteRecomendado = (p: ParteEntrega, c: ContextoFraccion) =>
  c.pasada
    ? null
    : p.variante === 'caja'
      ? c.loteCaja
      : (c.evidencia?.formatos.find((f) => f.variantId === p.variante)?.lotes.recomendado ?? null);

/** Lo que falta o impide registrar. Las reglas son las del dominio; el servidor las vuelve a comprobar. */
export function revisarEntrega(e: EntregaFraccion, c: ContextoFraccion) {
  const ev = c.evidencia;
  const unidad = unidadDe(ev);
  const partes = e.partes.flatMap((p): ParteFraccion[] => {
    if (p.variante === null || !p.cantidad) return [];
    const f = ev?.formatos.find((x) => x.variantId === p.variante);
    return [
      {
        variantId: f?.variantId ?? null,
        formato: f?.formato ?? unidad,
        cantidad: p.cantidad,
        contenido: f ? f.contenido : 1,
      },
    ];
  });
  const comparacion: ComparacionFraccion | null = partes.length
    ? compararFraccion({
        presentacion: {
          fraccionable: ev?.autorizada ?? null,
          fracciones: ev?.texto ?? null,
          contenido: ev?.unidadesCaja != null ? String(ev.unidadesCaja) : null,
          unidadContenido: unidad,
        },
        partes,
        prescrito: { envases: 1, unidadesForma: ev?.prescritas ?? null },
        entregado: { envases: 0, unidadesForma: 0, comparable: true },
        psicotropo: c.psicotropo,
      })
    : null;
  const sinComparar = comparacion !== null && (comparacion.total === null || comparacion.prescritas === null);
  const confirmar = !c.manual && !c.psicotropo && (sinComparar || c.pideConfirmar);
  const bloqueo = !comparacion
    ? null
    : comparacion.superaEnvase
      ? 'La cantidad llega a la caja completa: regístrala como envase.'
      : c.manual
        ? null
        : comparacion.psicotropoExcedido
          ? 'Es un psicótropo: no se puede dispensar en ese formato, porque supera un envase o no se puede comprobar.'
          : comparacion.superaPrescritas
            ? `Supera lo recetado: son ${comparacion.total} y la receta indica ${comparacion.prescritas}.`
            : null;
  const falta = [
    e.partes.some((p) => p.variante === null) && 'el formato',
    e.partes.some((p) => !p.cantidad) && 'la cantidad',
    e.partes.some((p) => !p.lote.trim()) && 'el lote',
    !e.motivo && 'el motivo',
    !e.acuerdo && 'el acuerdo del propietario',
    confirmar && !e.confirma && 'comprobar que no supera lo recetado',
  ].filter((x): x is string => !!x);
  return { comparacion, confirmar, bloqueo, falta };
}

/** Cuerpo de la petición: cada parte es un «envase» con su producto de fracción. */
export const cuerpoFraccion = (e: EntregaFraccion) => ({
  envases: e.partes.map((p) => ({
    lote: p.lote.trim(),
    caducidad: p.caducidad,
    unidades: p.cantidad ?? 0,
    gtin: null,
    cnEscaneado: null,
    serie: null,
    metodoCaptura: 'manual' as const,
    varianteFraccion: p.variante === 'caja' ? null : p.variante,
  })),
  fraccion: { motivo: e.motivo, acuerdoPropietario: e.acuerdo, confirmaNoSupera: e.confirma },
});

/** Dispensación fraccionada (specs/031): partes, motivo y acuerdo del propietario. */
export function TarjetaFraccion({
  entrega,
  setEntrega,
  contexto,
  activa,
  onActivar,
  obligatoria,
  hayCajas,
  children,
}: {
  entrega: EntregaFraccion;
  setEntrega: (e: EntregaFraccion) => void;
  contexto: ContextoFraccion;
  activa: boolean;
  onActivar: (x: boolean) => void;
  /** Solo quedan fracciones: la casilla no se puede quitar. */
  obligatoria: boolean;
  hayCajas: boolean;
  children?: ReactNode;
}) {
  const ev = contexto.evidencia;
  const formatos = ev?.formatos ?? [];
  const r = revisarEntrega(entrega, contexto);
  // Un campo vacío se señala al salir de él, no antes de haber podido rellenarlo.
  const [vistos, setVistos] = useState<ReadonlySet<string>>(new Set());
  const visto = (campo: string) => (e: FocusEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setVistos((x) => new Set(x).add(campo));
  };
  const errorDe = (campo: string, falta: boolean, texto: string) =>
    falta && vistos.has(campo) ? texto : null;
  const errorMotivo = errorDe('motivo', !entrega.motivo, 'Indica el motivo');
  const errorAcuerdo = errorDe('acuerdo', !entrega.acuerdo, 'Hace falta el acuerdo del propietario');
  const cambiar = (i: number, p: Partial<ParteEntrega>) =>
    setEntrega({ ...entrega, partes: entrega.partes.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const elegir = (i: number, valor: string) => {
    const variante = valor === '' ? null : valor === 'caja' ? 'caja' : Number(valor);
    const lote = loteRecomendado({ ...PARTE_VACIA, variante }, contexto);
    cambiar(i, { variante, lote: lote?.lote ?? '', caducidad: lote?.caducidad ?? null });
  };
  const pedidas = (variante: number) =>
    entrega.partes.reduce((a, p) => a + (p.variante === variante ? (p.cantidad ?? 0) : 0), 0);
  return (
    <Tarjeta titulo="Dispensación fraccionada">
      {ev?.autorizada ? (
        <p>
          CIMAVet autoriza: <strong>{ev.texto ?? 'dispensación fraccionada'}</strong>.
        </p>
      ) : (
        <Mensaje tipo="aviso">
          CIMAVet no lo autoriza o no consta. Puedes registrar la entrega, que quedará marcada para revisión.
        </Mensaje>
      )}
      <label className="mt-2 flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          className="h-6 w-6"
          data-testid="fraccion"
          checked={activa}
          disabled={obligatoria}
          onChange={(e) => onActivar(e.target.checked)}
        />
        <span>
          Dispensación fraccionada
          {obligatoria && (
            <span className="block text-sm text-texto-atenuado">No queda el envase completo.</span>
          )}
        </span>
      </label>
      {activa && (
        <div className="mt-3 flex flex-col gap-4">
          {entrega.partes.map((p, i) => {
            const f = formatos.find((x) => x.variantId === p.variante);
            const errorFormato = errorDe(`formato-${i}`, p.variante === null, 'Elige el formato');
            const excede = !contexto.pasada && f !== undefined && pedidas(f.variantId) > f.disponible;
            return (
              <fieldset key={i} className="rounded-xl bg-fondo p-3">
                <legend className="font-semibold">Parte {i + 1} de la entrega</legend>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] items-end gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="font-medium">Formato</span>
                    <select
                      className="min-h-11 w-full rounded-xl border border-borde-campo bg-superficie px-3"
                      data-testid={`formato-${i}`}
                      aria-invalid={errorFormato ? true : undefined}
                      aria-describedby={errorFormato ? `error-formato-${i}` : undefined}
                      onBlur={visto(`formato-${i}`)}
                      value={p.variante ?? ''}
                      onChange={(e) => elegir(i, e.target.value)}
                    >
                      <option value="">Elige el formato</option>
                      {formatos.map((x) => (
                        <option key={x.variantId} value={x.variantId}>
                          {x.formato}
                          {contexto.pasada ? '' : ` (hay ${x.disponible})`}
                        </option>
                      ))}
                      {(hayCajas || contexto.pasada) && (
                        <option value="caja">
                          De una caja, contando {unidadDe(ev) === 'unidad' ? 'unidades' : `${unidadDe(ev)}s`}
                        </option>
                      )}
                    </select>
                    {errorFormato && (
                      <span id={`error-formato-${i}`} className="text-sm font-semibold text-noconforme">
                        {errorFormato}
                      </span>
                    )}
                  </label>
                  <Campo
                    etiqueta="Cantidad"
                    type="number"
                    min={1}
                    step={1}
                    data-testid={`cantidad-${i}`}
                    error={
                      errorDe(`cantidad-${i}`, !p.cantidad, 'Escribe la cantidad') ??
                      (i === entrega.partes.length - 1 ? r.bloqueo : null)
                    }
                    onBlur={visto(`cantidad-${i}`)}
                    value={p.cantidad ?? ''}
                    onChange={(e) =>
                      cambiar(i, { cantidad: Math.max(0, Math.trunc(Number(e.target.value))) || null })
                    }
                  />
                  <Campo
                    etiqueta="Lote"
                    data-testid={`lote-${i}`}
                    error={errorDe(`lote-${i}`, !p.lote.trim(), 'Escribe el lote')}
                    onBlur={visto(`lote-${i}`)}
                    value={p.lote}
                    onChange={(e) => cambiar(i, { lote: e.target.value })}
                  />
                  <Campo
                    etiqueta="Caducidad"
                    type="date"
                    value={p.caducidad ?? ''}
                    onChange={(e) => cambiar(i, { caducidad: e.target.value || null })}
                  />
                </div>
                {excede && (
                  <Mensaje tipo="aviso">
                    En Siweb360 constan {f.disponible}. Compruébalo antes de seguir.
                  </Mensaje>
                )}
                {f && /bl[ií]ster/i.test(f.formato) && (
                  <p className="mt-2 text-sm">Entrega el blíster intacto.</p>
                )}
                {entrega.partes.length > 1 && (
                  <Boton
                    variante="texto"
                    aria-label={`Quitar la parte ${i + 1}`}
                    onClick={() => {
                      setVistos(new Set());
                      setEntrega({ ...entrega, partes: entrega.partes.filter((_, j) => j !== i) });
                    }}
                  >
                    <Trash2 aria-hidden className="h-5 w-5" /> Quitar
                  </Boton>
                )}
              </fieldset>
            );
          })}
          <div>
            <Boton
              variante="texto"
              onClick={() => setEntrega({ ...entrega, partes: [...entrega.partes, PARTE_VACIA] })}
            >
              <Plus aria-hidden className="h-5 w-5" /> Añadir otro lote o formato
            </Boton>
          </div>
          {children}
          <fieldset
            aria-describedby={errorMotivo ? 'error-motivo-fraccion' : undefined}
            onBlur={visto('motivo')}
          >
            <legend className="font-semibold">Motivo</legend>
            {(
              [
                ['tratamiento', 'Es lo que requiere el tratamiento'],
                ['propietario', 'Lo pide el propietario'],
              ] as const
            ).map(([valor, texto]) => (
              <label key={valor} className="flex min-h-11 items-center gap-3">
                <input
                  type="radio"
                  name="motivo-fraccion"
                  className="h-5 w-5"
                  checked={entrega.motivo === valor}
                  onChange={() => setEntrega({ ...entrega, motivo: valor })}
                />
                {texto}
              </label>
            ))}
            {errorMotivo && (
              <p id="error-motivo-fraccion" className="text-sm font-semibold text-noconforme">
                {errorMotivo}
              </p>
            )}
          </fieldset>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="h-6 w-6"
              checked={entrega.acuerdo}
              aria-invalid={errorAcuerdo ? true : undefined}
              aria-describedby={errorAcuerdo ? 'error-acuerdo-fraccion' : undefined}
              onBlur={visto('acuerdo')}
              onChange={(e) => setEntrega({ ...entrega, acuerdo: e.target.checked })}
            />
            El propietario está de acuerdo en llevarse una fracción
          </label>
          {errorAcuerdo && (
            <p id="error-acuerdo-fraccion" className="text-sm font-semibold text-noconforme">
              {errorAcuerdo}
            </p>
          )}
          {r.confirmar && (
            <label className="flex min-h-11 items-center gap-3">
              <input
                type="checkbox"
                className="h-6 w-6"
                checked={entrega.confirma}
                onChange={(e) => setEntrega({ ...entrega, confirma: e.target.checked })}
              />
              He comprobado que no supera lo recetado
            </label>
          )}
          {ev?.autorizada && r.comparacion?.distintaAutorizada && (
            <Mensaje tipo="aviso">
              CIMAVet autoriza: {ev.texto ?? 'no consta el formato'}. Puedes continuar; la entrega quedará
              marcada para que la revise la veterinaria responsable.
            </Mensaje>
          )}
          <Mensaje tipo="info">
            Al registrar la fracción, este medicamento queda cerrado: no se podrá entregar el resto con esta
            receta. Entrega un prospecto. La fracción debe mostrar el nombre, el lote y la caducidad.
          </Mensaje>
        </div>
      )}
    </Tarjeta>
  );
}

/** Fracciones disponibles en la pantalla de resultado: cada formato por separado, sin total conjunto. */
export function FormatosDisponibles({ fraccion }: { fraccion: EvidenciaFraccion }) {
  return (
    <div className="mt-3 rounded-xl bg-dispensar-bg p-3" data-testid="formatos-fraccion">
      <p className="font-semibold">Existencias en fracción:</p>
      <ul className="mt-1 list-disc pl-6">
        {fraccion.formatos
          .filter((f) => f.disponible > 0)
          .map((f) => (
            <li key={f.variantId}>
              <strong>{f.formato}</strong>: {f.disponible}
              {f.lotes.recomendado && (
                <>
                  {' '}
                  · lote <span className="font-mono">{f.lotes.recomendado.lote}</span> (caduca el{' '}
                  {fecha(f.lotes.recomendado.caducidad)})
                </>
              )}
            </li>
          ))}
      </ul>
    </div>
  );
}
