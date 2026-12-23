import type { Contexto } from '../contexto';

/**
 * Conciliación semanal de veterinarios y clínicas con Siweb360 (specs/027). Con SIWEB_CONTACTS_WRITE apagado compara y
 * abre diferencias, pero no escribe en Siweb360. Lo que falte allí se encola y se envía al terminar.
 */
export async function siwebContactsReconciliation(ctx: Contexto) {
  if (!ctx.siweb) return { inactivo: 'Siweb360 no configurado' };
  const { contactos } = ctx.siweb;
  const id = await contactos.iniciarConciliacion('semanal', 'siweb-contacts-reconciliation');
  const resumen = await contactos.conciliar(id);
  if (resumen.noComparados)
    ctx.log('ALERTA: conciliación de contactos incompleta', { noComparados: resumen.noComparados });
  return { ...resumen, envio: await contactos.despachar(100) };
}
