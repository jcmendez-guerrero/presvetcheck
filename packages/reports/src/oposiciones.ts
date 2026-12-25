import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import {
  dispensacion,
  dispensacionVigente,
  importacion,
  oposicionDato,
  oposicionEstadisticas,
  propietario,
  receta,
  salidaImportada,
  type ColumnCipher,
  type DbOrTx,
} from '@mmx/db';
import { opuesta, titularCifrado } from './datos';
import { clavesPersona, type Persona } from './localidades';

/**
 * Clientes que se oponen a las estadísticas (specs/026, FR-033). Reconocer al titular exige descifrarlo, y hacerlo en
 * cada consulta del panel es lento: cada dato se marca una vez, al registrar la oposición o al guardarlo.
 */
const huellasDe = (c: ColumnCipher, p: Persona) => clavesPersona(p).map((k) => c.blindIndex(k)!);

/**
 * Al guardar datos de un titular, en su misma transacción. `id`: el de `propietario`, `receta` o `salida_importada`.
 * Las oposiciones se leen antes de tocar las marcas: en otro orden se bloquearía con quien registra una.
 */
export async function marcarOpuestos(
  tx: DbOrTx,
  c: ColumnCipher,
  datos: (Persona & { id: string })[],
  conservar = false,
) {
  const personas = new Map(
    (await tx.select().from(oposicionEstadisticas)).map((o) => [o.huella, o.personaId]),
  );
  if (!personas.size || !datos.length) return;
  // Una receta corregida puede dejar de ser de quien se opuso.
  if (!conservar)
    await tx.delete(oposicionDato).where(
      inArray(
        oposicionDato.datoId,
        datos.map((d) => d.id),
      ),
    );
  const marcas = datos.flatMap((d) => {
    const personaId = huellasDe(c, d)
      .map((h) => personas.get(h))
      .find(Boolean);
    return personaId ? [{ datoId: d.id, personaId }] : [];
  });
  if (marcas.length)
    await tx
      .insert(oposicionDato)
      .values(marcas)
      .onConflictDoUpdate({ target: oposicionDato.datoId, set: { personaId: sql`excluded.persona_id` } });
}

/** Espera a las ventas a medio guardar y retiene las nuevas hasta terminar: ninguna queda sin comprobar. */
const bloquear = (tx: DbOrTx) =>
  tx.execute(sql`lock table ${oposicionEstadisticas} in access exclusive mode`);

const personasDe = async (tx: DbOrTx, huellas: string[]) =>
  (
    await tx
      .selectDistinct({ id: oposicionEstadisticas.personaId })
      .from(oposicionEstadisticas)
      .where(inArray(oposicionEstadisticas.huella, huellas))
  ).map((o) => o.id);

/** Registra la oposición y marca lo ya guardado. Repetirla con otro teléfono o DNI la amplía. */
export async function registrarOposicion(tx: DbOrTx, c: ColumnCipher, p: Persona) {
  await bloquear(tx);
  const huellas = huellasDe(c, p);
  const conocidas = await personasDe(tx, huellas);
  const personaId = conocidas[0] ?? randomUUID();
  // Sus datos pueden unir dos oposiciones registradas por separado: es la misma persona.
  if (conocidas.length > 1)
    for (const tabla of [oposicionEstadisticas, oposicionDato])
      await tx.update(tabla).set({ personaId }).where(inArray(tabla.personaId, conocidas));
  await tx
    .insert(oposicionEstadisticas)
    .values(huellas.map((huella) => ({ huella, personaId })))
    .onConflictDoNothing();
  await marcarGuardados(tx, c);
  const [propias] = await tx
    .select({ n: count() })
    .from(dispensacion)
    .where(and(dispensacionVigente, opuesta([dispensacion.propietarioId, dispensacion.recetaId], personaId)));
  const [importadas] = await tx
    .select({ n: count() })
    .from(salidaImportada)
    .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
    .where(and(isNull(importacion.anuladaAt), opuesta([salidaImportada.id], personaId)));
  return { personaId, entregas: propias!.n + importadas!.n };
}

/** Retira la oposición de esa persona; nulo si no la había. */
export async function retirarOposicion(tx: DbOrTx, c: ColumnCipher, p: Persona): Promise<string | null> {
  await bloquear(tx);
  const personas = await personasDe(tx, huellasDe(c, p));
  if (!personas.length) return null;
  await tx.delete(oposicionEstadisticas).where(inArray(oposicionEstadisticas.personaId, personas));
  await tx.delete(oposicionDato).where(inArray(oposicionDato.personaId, personas));
  // Lo que también coincidía con otra persona opuesta sigue fuera.
  await marcarGuardados(tx, c);
  return personas[0]!;
}

const LOTE = 5000;
async function porLotes<T extends { id: string }>(
  leer: (tras: string) => Promise<T[]>,
  tratar: (filas: T[]) => Promise<void>,
) {
  let tras = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const filas = await leer(tras);
    await tratar(filas);
    if (filas.length < LOTE) return;
    tras = filas.at(-1)!.id;
  }
}

/** Solo añade marcas: un dato que se dañó después de marcarlo ya no se reconoce y debe seguir fuera. */
async function marcarGuardados(tx: DbOrTx, c: ColumnCipher) {
  // Un dato cifrado dañado cuenta como ausente: no puede impedir la oposición de los demás.
  const leer = (enc: string | null | undefined) => {
    try {
      return c.decrypt(enc);
    } catch {
      return null;
    }
  };
  const deColumnas = (filas: ({ id: string } & Record<'nombre' | 'movil' | 'dni', string | null>)[]) =>
    marcarOpuestos(
      tx,
      c,
      filas.map((f) => ({
        id: f.id,
        nombre: leer(f.nombre),
        telefono: leer(f.movil),
        dni: leer(f.dni),
      })),
      true,
    );
  await porLotes(
    (tras) =>
      tx
        .select({
          id: propietario.id,
          nombre: propietario.nombreEnc,
          movil: propietario.movilEnc,
          dni: propietario.dniEnc,
        })
        .from(propietario)
        .where(gt(propietario.id, tras))
        .orderBy(asc(propietario.id))
        .limit(LOTE),
    deColumnas,
  );
  await porLotes(
    (tras) =>
      tx
        .select({
          id: salidaImportada.id,
          nombre: salidaImportada.propietarioNombreEnc,
          movil: salidaImportada.propietarioMovilEnc,
          dni: salidaImportada.propietarioDniEnc,
        })
        .from(salidaImportada)
        .where(gt(salidaImportada.id, tras))
        .orderBy(asc(salidaImportada.id))
        .limit(LOTE),
    deColumnas,
  );
  await porLotes(
    (tras) =>
      tx
        .select({
          id: receta.id,
          conf: sql<unknown>`jsonb_build_object('_cifrado', ${receta.confirmacion} -> '_cifrado',
            'titular', ${receta.confirmacion} -> 'titular')`,
        })
        .from(receta)
        .where(gt(receta.id, tras))
        .orderBy(asc(receta.id))
        .limit(LOTE),
    (filas) =>
      marcarOpuestos(
        tx,
        c,
        filas.map(({ id, conf }) => {
          const t = titularCifrado(conf);
          return {
            id,
            nombre: leer(t?.nombre),
            telefono: leer(t?.telefono),
            dni: leer(t?.dni),
          };
        }),
        true,
      ),
  );
}
