import { buscarLoteVendido } from '@mmx/domain';
import type { ConsultaStockRetrospectivoResponse, LoteVendido, MotivoSinLotes } from '@mmx/shared';
import { fecha } from '../lib/textos';
import type { Envase } from '../paginas/dispensacion';
import { Boton, Cargando, Mensaje, Tarjeta } from './ui';

const SIN_LOTES: Record<MotivoSinLotes, string> = {
  SIN_VENTAS: 'No consta ninguna venta de este producto ese día.',
  VENTAS_SIN_LOTE: 'El producto se vendió ese día, pero la venta no indica el lote.',
  PRODUCTO_SIN_RELACION: 'Este producto no está relacionado con ningún artículo del TPV.',
  CONSULTA_NO_DISPONIBLE: 'La consulta de ventas de Siweb360 no está disponible.',
};
const A_MANO = 'Escanea el envase o escribe el lote y la caducidad.';

/** Lotes que constan en las ventas de la fecha original, para que la persona confirme o elija (specs/021). */
export function LotesVendidos({
  fechaOriginal,
  datos,
  cargando,
  error,
  envases,
  onConfirmar,
  onReintentar,
}: {
  fechaOriginal: string;
  datos: ConsultaStockRetrospectivoResponse | undefined;
  cargando: boolean;
  error: boolean;
  envases: Envase[];
  onConfirmar: (lote: LoteVendido) => void;
  onReintentar: () => void;
}) {
  const dia = fecha(fechaOriginal);
  if (cargando)
    return (
      <Tarjeta titulo={`Lote vendido el ${dia}`}>
        <Cargando texto="Consultando las ventas de ese día…" />
      </Tarjeta>
    );
  if (error)
    return (
      <Tarjeta titulo={`Lote vendido el ${dia}`}>
        <Mensaje tipo="aviso">No se han podido consultar las ventas de ese día. {A_MANO}</Mensaje>
        <Boton variante="secundario" className="mt-3" onClick={onReintentar}>
          Reintentar
        </Boton>
      </Tarjeta>
    );
  if (!datos) return null;
  if (datos.motivoSinLotes)
    return (
      <Tarjeta titulo={`Lote vendido el ${dia}`}>
        <Mensaje tipo="info">
          {SIN_LOTES[datos.motivoSinLotes]} {A_MANO}
        </Mensaje>
      </Tarjeta>
    );

  const anadido = (lote: LoteVendido) =>
    envases.some((e) => e.metodoCaptura === 'ventas_dia' && buscarLoteVendido(datos.lotes, e) === lote);
  // La única opción de la lista: se toma de ella para poder compararla con `anadido`.
  const lote = datos.propuesto && datos.lotes[0];
  if (lote)
    return (
      <Tarjeta titulo={`Lote vendido el ${dia}`} destacada>
        <div className="flex flex-col gap-3" data-testid="lote-vendido">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="font-mono text-4xl font-extrabold tracking-wide text-marca">{lote.lote}</p>
            {lote.caducidad && <p className="font-semibold">Caduca: {fecha(lote.caducidad)}</p>}
          </div>
          <p className="text-sm">{detalleVenta(lote)}</p>
          {!lote.caducidad && <SinCaducidad />}
          <p className="text-sm">
            Es una propuesta según las ventas de ese día. Comprueba que es el lote que se entregó.
          </p>
          <div>
            <Boton
              variante="secundario"
              data-testid="confirmar-lote"
              disabled={anadido(lote)}
              onClick={() => onConfirmar(lote)}
            >
              {anadido(lote) ? 'Lote confirmado' : 'Confirmar este lote'}
            </Boton>
          </div>
        </div>
      </Tarjeta>
    );

  return (
    <Tarjeta titulo={`Lotes vendidos el ${dia}`}>
      <div className="flex flex-col gap-3" data-testid="lotes-vendidos">
        <p className="text-sm">
          Son los lotes que constan en las ventas de ese día. Elige el que se entregó, después de comprobarlo.
        </p>
        <ul className="flex flex-col gap-2">
          {datos.lotes.map((l) => (
            <li
              key={`${l.lote}|${l.caducidad ?? ''}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-fondo p-3"
            >
              <div>
                <p className="font-mono text-xl font-bold">{l.lote}</p>
                {l.caducidad ? <p>Caduca: {fecha(l.caducidad)}</p> : <SinCaducidad />}
                <p className="text-sm">{detalleVenta(l)}</p>
              </div>
              <Boton
                variante="secundario"
                aria-label={`${anadido(l) ? 'Elegido' : 'Elegir'}: lote ${l.lote}${l.caducidad ? `, caduca ${fecha(l.caducidad)}` : ''}`}
                disabled={anadido(l)}
                onClick={() => onConfirmar(l)}
              >
                {anadido(l) ? 'Elegido' : 'Elegir'}
              </Boton>
            </li>
          ))}
        </ul>
        {datos.unidadesSinLote > 0 && (
          <Mensaje tipo="aviso">
            {datos.unidadesSinLote === 1
              ? 'Hay 1 envase vendido ese día sin lote indicado: puede ser el de esta receta.'
              : `Hay ${datos.unidadesSinLote} envases vendidos ese día sin lote indicado: pueden ser los de esta receta.`}
          </Mensaje>
        )}
      </div>
    </Tarjeta>
  );
}

const detalleVenta = (l: LoteVendido) =>
  (l.unidades === 1 ? '1 envase vendido' : `${l.unidades} envases vendidos`) +
  (l.documentos.length > 0 ? ` · Venta: ${l.documentos.join(', ')}` : '');

const SinCaducidad = () => (
  <p className="font-semibold text-sustituir">La venta no indica la caducidad: complétala.</p>
);
