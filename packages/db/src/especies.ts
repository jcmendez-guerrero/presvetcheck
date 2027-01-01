import { and, asc, count, eq, gt } from 'drizzle-orm';
import { crearCatalogoEspecies, type CatalogoEspecies, type EspecieMaestra } from '@mmx/domain';
import type { RulesBundle } from '@mmx/shared';
import type { DbOrTx } from './client';
import { cimavetMaestra, cimavetMedEspecie, especieConciliacion, MAESTRA } from './schema';

/** Diccionario de especies de destino con los medicamentos que usan cada una. Sin los códigos sintéticos (≤ 0). */
export async function especiesMaestra(db: DbOrTx): Promise<EspecieMaestra[]> {
  const usos = db
    .select({ especieId: cimavetMedEspecie.especieId, n: count().as('n') })
    .from(cimavetMedEspecie)
    .groupBy(cimavetMedEspecie.especieId)
    .as('usos');
  const filas = await db
    .select({
      id: cimavetMaestra.id,
      nombre: cimavetMaestra.nombre,
      vigente: cimavetMaestra.vigente,
      usos: usos.n,
    })
    .from(cimavetMaestra)
    .leftJoin(usos, eq(usos.especieId, cimavetMaestra.id))
    .where(and(eq(cimavetMaestra.tipo, MAESTRA.ESPECIES), gt(cimavetMaestra.id, 0)));
  return filas.map((f) => ({ ...f, id: f.id!, usos: Number(f.usos ?? 0) }));
}

/** Catálogo de especies: diccionario de CIMAVet, reglas y asignaciones de la veterinaria responsable (specs/037). */
export async function cargarCatalogoEspecies(
  db: DbOrTx,
  rules: Pick<RulesBundle, 'especies' | 'equivalencia'>,
): Promise<CatalogoEspecies> {
  const [filas, asignaciones] = await Promise.all([
    especiesMaestra(db),
    db.select().from(especieConciliacion).orderBy(asc(especieConciliacion.seq)),
  ]);
  const conciliaciones = new Map<string, number>();
  for (const a of asignaciones)
    if (a.especieId === null) conciliaciones.delete(a.textoNorm);
    else conciliaciones.set(a.textoNorm, a.especieId);
  return crearCatalogoEspecies({
    filas,
    reglas: rules.especies,
    especiePadre: rules.equivalencia.especie_padre,
    conciliaciones,
  });
}
