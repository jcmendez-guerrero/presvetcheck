import { and, inArray } from 'drizzle-orm';
import type { CimavetRepository } from '@mmx/cimavet';
import { dispensacion, dispensacionVigente, type DbOrTx, type recetaLinea, type sustitucion } from '@mmx/db';
import { envasesRestantesSustituto, type Entregado, type PrescritoFormato } from '@mmx/domain';
import type { MedicamentosService } from './medicamentos';

/** Entregas vigentes (sin anuladas) de cada línea, agrupadas por código nacional (specs/033). */
export async function entregadoPorLinea(
  db: DbOrTx,
  cimavet: CimavetRepository,
  recetaLineaIds: string[],
): Promise<Map<string, Entregado[]>> {
  const out = new Map<string, Entregado[]>();
  if (!recetaLineaIds.length) return out;
  const filas = await db
    .select({
      lineaId: dispensacion.recetaLineaId,
      cn: dispensacion.cn,
      nregistro: dispensacion.nregistro,
      envases: dispensacion.unidades,
      unidadesForma: dispensacion.unidadesForma,
      fraccion: dispensacion.fraccion,
    })
    .from(dispensacion)
    .where(and(inArray(dispensacion.recetaLineaId, recetaLineaIds), dispensacionVigente));
  const nregs = [...new Set(filas.map((f) => f.nregistro).filter((n): n is string => !!n))];
  const [medicamentos, presentaciones] = await Promise.all([
    cimavet.medicamentos(nregs),
    cimavet.presentacionesDe(nregs),
  ]);
  for (const f of filas) {
    const lineaId = f.lineaId as string;
    const lista = out.get(lineaId) ?? [];
    out.set(lineaId, lista);
    let e = lista.find((x) => x.cn === f.cn);
    if (!e) {
      e = {
        cn: f.cn,
        medicamento: medicamentos.get(f.nregistro ?? '') ?? null,
        presentacion: presentaciones.find((p) => p.cn === f.cn) ?? null,
        envases: 0,
        unidadesForma: 0,
      };
      lista.push(e);
    }
    e.envases += f.envases;
    e.unidadesForma += f.unidadesForma ?? 0;
    if (f.fraccion && f.fraccion.contenido === null) e.sinContenido = true;
  }
  return out;
}

/** Lo que prescribe la línea, o `null` si solo indica el principio activo o falta su ficha. */
export async function prescritoDe(
  med: MedicamentosService,
  linea: typeof recetaLinea.$inferSelect,
): Promise<PrescritoFormato | null> {
  const presentacion = linea.cnPrescrito ? await med.presentacion(linea.cnPrescrito) : null;
  const medicamento = presentacion ? await med.info(presentacion.nregistro) : null;
  if (!presentacion || !medicamento) return null;
  return {
    medicamento,
    presentacion,
    envases: linea.cantidadEnvases ?? 1,
    unidadesForma: linea.unidadesFormaPrescritas,
  };
}

/**
 * Envases del sustituto que aún caben sin superar lo recetado, sumando laboratorios y tamaños (SPEC §4.4.2). Si la cantidad no
 * se puede calcular (receta solo con principio activo, ficha incompleta), vale el tope de la sustitución, en envases.
 */
export async function restantesSustituto(
  med: MedicamentosService,
  prescrito: PrescritoFormato | null,
  entregado: Entregado[],
  sust: typeof sustitucion.$inferSelect,
  envasesPrescritos: number,
): Promise<number> {
  const { envases, sobreescritura } = sust.equivalencia as { envases?: number; sobreescritura?: boolean };
  const presentacion = await med.presentacion(sust.cnPropuesto);
  const medicamento = presentacion ? await med.info(presentacion.nregistro) : null;
  const ya = entregado.reduce((a, e) => a + e.envases, 0);
  const restantes =
    (prescrito && presentacion && medicamento
      ? envasesRestantesSustituto(prescrito, entregado, { medicamento, presentacion }, !sobreescritura)
      : null) ?? Math.max(0, (envases ?? envasesPrescritos) - ya);
  return medicamento?.psicotropo ? Math.min(restantes, Math.max(0, 1 - ya)) : restantes;
}
