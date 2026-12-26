import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Copy, Pill, Repeat } from 'lucide-react';
import { copiarAlPortapapeles } from '../lib/portapapeles';

/** Contenedor fijo: con dos bandas, una no tapa a la otra. Publica su altura para que el foco no quede debajo. */
export function Bandas({ children }: { children: ReactNode }) {
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = caja.current!;
    const raiz = document.documentElement;
    const o = new ResizeObserver(() => raiz.style.setProperty('--altura-banda', `${c.offsetHeight}px`));
    o.observe(c);
    return () => {
      o.disconnect();
      raiz.style.removeProperty('--altura-banda');
    };
  }, []);
  return (
    <div ref={caja} className="sticky top-[calc(var(--altura-cabecera)+8px)] z-20 mb-4 flex flex-col gap-2">
      {children}
    </div>
  );
}

/** Banda ámbar de sustitución (SPEC §4.4.3). Va dentro de `Bandas`, que la deja fija. */
export function BandaSustitucion({ prescrito, sustituto }: { prescrito: string; sustituto: string }) {
  return (
    <div
      role="status"
      data-banda="sustitucion"
      className="rounded-xl border-2 border-sustituir bg-sustituir-bg p-2 amplia:p-4 text-sustituir shadow-md"
    >
      <p className="flex items-center gap-2 text-sm font-bold amplia:text-lg">
        <Repeat aria-hidden className="h-6 w-6 shrink-0" />
        <span>SUSTITUCIÓN — avisar al tutor y al veterinario prescriptor</span>
      </p>
      <div className="mt-1 grid gap-1 text-sm amplia:mt-2 sm:grid-cols-2 amplia:gap-3">
        <div className="rounded-lg bg-superficie px-2 py-1 amplia:p-2.5">
          <strong className="text-xs uppercase tracking-wide amplia:block">Prescrito:</strong>{' '}
          <span className="font-semibold amplia:text-base">{prescrito}</span>
        </div>
        <div className="rounded-lg bg-superficie px-2 py-1 amplia:p-2.5">
          <strong className="text-xs uppercase tracking-wide amplia:block">Se dispensa:</strong>{' '}
          <span className="font-semibold text-marca amplia:text-base">{sustituto}</span>
        </div>
      </div>
    </div>
  );
}

/** Banda morada de psicótropo (SPEC §4.1.5). Va dentro de `Bandas`. */
export function BandaPsicotropo() {
  return (
    <div
      role="status"
      data-banda="psicotropo"
      className="rounded-xl border-2 border-psicotropo bg-psicotropo-bg p-2 amplia:p-4 font-bold text-psicotropo shadow-md"
    >
      <p className="flex items-center gap-2 text-sm amplia:text-lg">
        <Pill aria-hidden className="h-6 w-6 shrink-0" />
        <span>
          PSICÓTROPO — un único envase por receta. Comprueba la identidad de quien lo retira y anota su
          documento. La receta queda apartada.
        </span>
      </p>
    </div>
  );
}

export interface Cobro {
  cn: string;
  lote: string;
  unidades: number;
  /** Producto de fracción (specs/031); sin formato es un envase completo. */
  sku?: string | null;
  formato?: string | null;
}

/** Recordatorio fijo de cobro en el TPV con el lote (SPEC §5.2.4, D-02). */
export function RecordatorioTpv({ items }: { items: Cobro[] }) {
  const [copiados, setCopiados] = useState<Record<string, boolean>>({});

  const copiar = async (lote: string) => {
    const ok = await copiarAlPortapapeles(lote);
    if (ok) {
      setCopiados((prev) => ({ ...prev, [lote]: true }));
      setTimeout(() => {
        setCopiados((prev) => ({ ...prev, [lote]: false }));
      }, 2000);
    }
  };

  return (
    <div className="rounded-xl border-2 border-marca bg-pedir-bg p-5" data-recordatorio="tpv">
      <p className="text-xl font-bold text-marca">Cobrar en el TPV seleccionando el lote</p>
      <p className="text-sm text-texto mt-0.5">
        El decremento de stock se realiza desde el ticket de Siweb360 con este número exacto.
      </p>

      <div className="mt-4 flex flex-col gap-3">
        {items.map((i) => {
          const copiado = !!copiados[i.lote];
          return (
            <div
              key={`${i.cn}-${i.lote}-${i.formato ?? ''}`}
              className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-superficie p-3.5 shadow-xs ring-1 ring-borde"
            >
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="font-mono text-3xl font-extrabold text-marca">{i.lote}</span>
                <span className="text-sm text-texto">
                  {i.formato ? (
                    <strong>
                      Cobra: {i.formato}
                      {i.sku ? `, ${i.sku}` : ''}, {i.unidades}
                    </strong>
                  ) : (
                    <>
                      Código nacional {i.cn} · <strong>{i.unidades}</strong> envase(s)
                    </>
                  )}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void copiar(i.lote)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 font-semibold transition-all cursor-pointer ${
                  copiado
                    ? 'bg-dispensar-bg text-dispensar ring-2 ring-dispensar shadow-xs scale-102'
                    : 'bg-superficie text-marca ring-2 ring-marca hover:bg-pedir-bg'
                }`}
              >
                {copiado ? (
                  <>
                    <CheckCircle2 aria-hidden className="h-5 w-5 text-dispensar" />
                    <span>¡Lote copiado!</span>
                    <span role="status" aria-live="polite" className="sr-only">
                      Lote {i.lote} copiado al portapapeles para el TPV
                    </span>
                  </>
                ) : (
                  <>
                    <Copy aria-hidden className="h-4 w-4" />
                    <span>Copiar lote</span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
