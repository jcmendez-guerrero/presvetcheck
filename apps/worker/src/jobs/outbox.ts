import type { Contexto } from '../contexto';

/**
 * Despacho del outbox (cada 5 min en horario comercial y tras finalizar una recepción). Entradas y, solo con
 * SIWEB_STOCK_WRITE_MODE=entries_and_withdrawals y una prueba con la salida comprobada, las salidas de retiradas
 * (specs/018; la guarda está en OutboxService). Con SIWEB_STOCK_WRITE_MODE=off no envía nada, y sin prueba de
 * escritura vigente tampoco. Antes de enviar,
 * comprueba los envíos dudosos contra el historial de movimientos de Siweb360.
 * Los veterinarios y clínicas (specs/027) van aparte: no dependen de la prueba de stock, sino de la suya.
 */
export async function outboxDispatcher(ctx: Contexto) {
  if (!ctx.siweb) return { inactivo: 'Siweb360 no configurado' };
  if (ctx.config.SIWEB_STOCK_WRITE_MODE === 'off') return { inactivo: 'SIWEB_STOCK_WRITE_MODE=off' };
  // Primero se comprueban los envíos dudosos contra el historial de Siweb360 (solo lectura, specs/011).
  const verificacion = await ctx.siweb.outbox.verificarDudosos();
  // Costes de proveedor sin proveedor identificado cuyo reintento ha vencido (specs/016): vuelven a la cola.
  const proveedoresReactivados = await ctx.siweb.outbox.reintentarProveedoresPendientes();
  const total = { sent: 0, failed: 0, needs_reconciliation: 0 };
  for (let i = 0; i < 20; i++) {
    const r = await ctx.siweb.outbox.despachar(20);
    total.sent += r.sent;
    total.failed += r.failed;
    total.needs_reconciliation += r.needs_reconciliation;
    if (r.sent + r.failed + r.needs_reconciliation === 0) break;
  }
  // Alerta (SPEC §11): needs_reconciliation > 0.
  if (total.needs_reconciliation)
    ctx.log('ALERTA: operaciones del outbox en reconciliación', { n: total.needs_reconciliation });
  const contactos = await ctx.siweb.contactos.despachar(100);
  if (contactos.needs_reconciliation)
    ctx.log('ALERTA: veterinarios o clínicas por comprobar en Siweb360', {
      n: contactos.needs_reconciliation,
    });
  return { ...total, verificacion, proveedoresReactivados, contactos };
}
