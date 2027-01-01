import { appendAudit, usuario, type DbOrTx } from '@mmx/db';
import { ahoraDe, type AppDeps } from '../deps';
import { SIN_NOMBRE } from '../plugins/auth';
import type { ContextoPeticion } from './recetas';

/** Guarda el nombre de quien actúa: los apuntes solo llevan su código. */
export async function recordarNombre(tx: DbOrTx, { id, nombre }: { id: string; nombre: string }) {
  if (nombre === SIN_NOMBRE) return;
  await tx
    .insert(usuario)
    .values({ entraOid: id, nombre })
    .onConflictDoUpdate({ target: usuario.entraOid, set: { nombre } });
}

/** Apunte de un acceso a datos personales. El nombre va aparte: el apunte no se puede corregir ni borrar (specs/023). */
export async function apuntarAcceso(
  tx: DbOrTx,
  d: AppDeps,
  c: ContextoPeticion,
  apunte: { accion: string; entidad: string; entidadId: string | null; despues: Record<string, unknown> },
) {
  await recordarNombre(tx, c.usuario);
  await appendAudit(tx, { actor: c.usuario.id, ...apunte, at: ahoraDe(d), ip: c.ip, userAgent: c.userAgent });
}
