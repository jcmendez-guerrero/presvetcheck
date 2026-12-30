import { appendAudit, usuario, type DbOrTx } from '@mmx/db';
import { ahoraDe, type AppDeps } from '../deps';
import { SIN_NOMBRE } from '../plugins/auth';
import type { ContextoPeticion } from './recetas';

/** Apunte de un acceso a datos personales. El nombre va aparte: el apunte no se puede corregir ni borrar (specs/023). */
export async function apuntarAcceso(
  tx: DbOrTx,
  d: AppDeps,
  c: ContextoPeticion,
  apunte: { accion: string; entidad: string; entidadId: string | null; despues: Record<string, unknown> },
) {
  const { id, nombre } = c.usuario;
  if (nombre !== SIN_NOMBRE)
    await tx
      .insert(usuario)
      .values({ entraOid: id, nombre })
      .onConflictDoUpdate({ target: usuario.entraOid, set: { nombre } });
  await appendAudit(tx, { actor: id, ...apunte, at: ahoraDe(d), ip: c.ip, userAgent: c.userAgent });
}
