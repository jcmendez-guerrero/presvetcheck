import { Mensaje } from '../componentes/ui';

/**
 * Aviso en el detalle de una recepción cuando hay costes de proveedor sin enviar (specs/016): porque falta vincular
 * el proveedor del distribuidor en Siweb360 o porque no se pudo consultar. No afecta al stock ni a la recepción.
 */
export function AvisoCosteProveedor({
  pendientes,
  sinConsulta = 0,
}: {
  pendientes: number;
  sinConsulta?: number;
}) {
  if (pendientes > 0)
    return (
      <Mensaje tipo="info">
        Coste de proveedor pendiente: falta vincular a este distribuidor con su proveedor en Siweb360. El
        stock no se ve afectado. Pide a administración que lo vincule (Administración → Outbox) y el coste se
        enviará solo.
      </Mensaje>
    );
  if (sinConsulta <= 0) return null;
  return (
    <Mensaje tipo="info">
      Coste de proveedor pendiente. No se ha podido consultar Siweb360; se volverá a intentar solo. El stock
      no se ve afectado.
    </Mensaje>
  );
}
