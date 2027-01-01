import { and, asc, count, eq, isNull } from 'drizzle-orm';
import {
  appendAudit,
  dispensacion,
  dispensacionVigente,
  especieConciliacion,
  especiesMaestra,
  importacion,
  salidaImportada,
  usuario,
  type DbOrTx,
} from '@mmx/db';
import { crearCatalogoEspecies } from '@mmx/domain';
import { DomainError, normalizeText, type AsignacionEspecie, type ConciliacionEspecies } from '@mmx/shared';
import { ahoraDe, type AppDeps } from '../deps';
import { recordarNombre } from './consulta-dni';
import type { ContextoPeticion } from './recetas';

/**
 * Conciliación de los textos de especie de las salidas ya registradas (specs/037). Las salidas no se tocan: la especie
 * asignada se guarda aparte y se aplica al leer los registros.
 */
export class EspeciesService {
  constructor(private readonly d: AppDeps) {}

  /** Solo con el diccionario y los sinónimos, sin las asignaciones. */
  private async oficial(db: DbOrTx) {
    const { especies, equivalencia } = this.d.rules.bundle;
    return crearCatalogoEspecies({
      filas: await especiesMaestra(db),
      reglas: especies,
      especiePadre: equivalencia.especie_padre,
      conciliaciones: new Map(),
    });
  }

  async conciliacion(): Promise<ConciliacionEspecies> {
    const [catalogo, propias, importadas, asignaciones] = await Promise.all([
      this.oficial(this.d.db),
      this.d.db
        .select({ texto: dispensacion.especieTxt, n: count() })
        .from(dispensacion)
        .where(and(isNull(dispensacion.especieIds), dispensacionVigente))
        .groupBy(dispensacion.especieTxt),
      this.d.db
        .select({ texto: salidaImportada.especie, n: count() })
        .from(salidaImportada)
        .innerJoin(importacion, eq(importacion.id, salidaImportada.importacionId))
        .where(isNull(importacion.anuladaAt))
        .groupBy(salidaImportada.especie),
      this.d.db
        .select({ a: especieConciliacion, nombre: usuario.nombre })
        .from(especieConciliacion)
        .leftJoin(usuario, eq(usuario.entraOid, especieConciliacion.creadoPor))
        .orderBy(asc(especieConciliacion.seq)),
    ]);

    const salidas = new Map<string, number>();
    for (const { texto, n } of [...propias, ...importadas])
      for (const t of new Set(catalogo.resolverVarias(texto).sinResolver.map(normalizeText)))
        if (t && t.length <= 200) salidas.set(t, (salidas.get(t) ?? 0) + n);

    const ref = (id: number) => ({ id, nombre: catalogo.nombre(id) ?? String(id) });
    const historiales = new Map<string, typeof asignaciones>();
    for (const x of asignaciones)
      historiales.set(x.a.textoNorm, [...(historiales.get(x.a.textoNorm) ?? []), x]);
    const asignadas = [...historiales].flatMap(([texto, h]) => {
      const { especieId } = h.at(-1)!.a;
      if (especieId === null) return [];
      return {
        texto,
        especie: ref(especieId),
        salidas: salidas.get(texto) ?? 0,
        historial: h.map(({ a, nombre }) => ({
          especie: a.especieId === null ? null : ref(a.especieId),
          por: nombre ?? a.creadoPor,
          fecha: a.createdAt.toISOString(),
        })),
      };
    });
    const conEspecie = new Set(asignadas.map((a) => a.texto));
    return {
      pendientes: [...salidas]
        .filter(([texto]) => !conEspecie.has(texto))
        .map(([texto, n]) => ({ texto, salidas: n }))
        .sort((a, b) => b.salidas - a.salidas || a.texto.localeCompare(b.texto, 'es')),
      asignadas: asignadas.sort((a, b) => a.texto.localeCompare(b.texto, 'es')),
    };
  }

  /** Asigna una especie a un texto, la cambia o la retira (`especieId` nulo). Siempre añade; no borra lo anterior. */
  async asignar(c: ContextoPeticion, { texto, especieId }: AsignacionEspecie): Promise<void> {
    const textoNorm = normalizeText(texto);
    // Las comas separan especies: cada una se asigna por su lado.
    if (!textoNorm || textoNorm.includes(','))
      throw new DomainError('VALIDACION', 'Escribe una sola especie, sin comas');
    await this.d.db.transaction(async (tx) => {
      const catalogo = await this.oficial(tx);
      if (especieId !== null && catalogo.esOficial(textoNorm))
        throw new DomainError('VALIDACION', 'CIMAVet ya identifica esa especie');
      if (especieId !== null && !catalogo.seOfrece(especieId))
        throw new DomainError('VALIDACION', 'La especie no está en la lista de CIMAVet');
      await recordarNombre(tx, c.usuario);
      const [a] = await tx
        .insert(especieConciliacion)
        .values({ textoNorm, especieId, creadoPor: c.usuario.id, createdAt: ahoraDe(this.d) })
        .returning({ id: especieConciliacion.id });
      // Sin el texto: es libre y podría llevar datos personales.
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'especie_conciliar',
        entidad: 'especie_conciliacion',
        entidadId: a!.id,
        despues: { especieId },
        ip: c.ip,
        userAgent: c.userAgent,
      });
    });
  }
}
