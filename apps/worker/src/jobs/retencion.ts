import { and, eq, inArray, isNull, lt, ne, notExists, or, sql } from 'drizzle-orm';
import {
  accesoApi,
  appendAudit,
  asistenteConversacion,
  asistenteIntercambio,
  clinica,
  contactoConciliacion,
  contactoDiferencia,
  discrepancia,
  dispensacion,
  entradaImportada,
  filas,
  idempotenciaApi,
  importacion,
  salidaImportada,
  oposicionDato,
  outbox,
  OPERACION_CONTACTO,
  pedidoPendiente,
  propietario,
  receta,
  recetaImagen,
  recetaLinea,
  recepcion,
  recepcionAjuste,
  recepcionLinea,
  reportRun,
  sustitucion,
  usuario,
  veterinario,
  veterinarioClinica,
} from '@mmx/db';
import type { Contexto } from '../contexto';

/**
 * Retención (SPEC §9.2, job mensual `retention-sweep`; DUDA-24 resuelta): pasados 5 años los datos SE
 * ELIMINAN — dispensaciones (registro de salidas), recetas con sus líneas, imágenes y sustituciones,
 * propietarios, recepciones (registro de entradas), retiradas con sus movimientos de Siweb360 vinculados,
 * veterinarios y clínicas que ya no usa ninguna receta (specs/027), informes anuales de años terminados hace más de 5
 * (specs/030), pedidos, outbox cerrado, discrepancias resueltas y reportes; también los nombres del personal que lleva
 * 5 años sin consultar un DNI ni personas destinatarias. Las conversaciones del asistente de consultas se eliminan al
 * año (FR-023a), antes y por separado; el rastro de acceso a la API, al año, y las respuestas guardadas para
 * repeticiones, a los 30 días (specs/028).
 * El borrado en las tablas de solo inserción solo lo admite la base de datos con la marca de
 * purga de la sesión y para filas de más de 5 años (migraciones 0004, 0027 y 0032). El rastro de auditoría no contiene
 * datos personales y se conserva. Nunca se borra con menos de 5 años, aunque se pida.
 */
export async function retentionSweep(ctx: Contexto, args: Record<string, string>) {
  const anios = Math.max(5, Number(args.anios ?? 5));
  const limite = new Date(ctx.clock.now().epochMilliseconds);
  limite.setUTCFullYear(limite.getUTCFullYear() - anios);
  const lim = sql`${limite.toISOString()}::timestamptz`;
  const blobs: { c: 'recetas' | 'reportes'; path: string }[] = [];

  const res = await ctx.db.transaction(async (tx) => {
    // Marca de purga de la sesión (las tablas con guarda la exigen además de los 5 años).
    await tx.execute(sql`set local mmx.purga_retencion = 'on'`);

    // 0. Asistente de consultas: conversaciones de más de 1 año con sus intercambios y valoraciones (en cascada).
    // Se aplaza la conversación que aún tenga algún intercambio de menos de 1 año (el trigger de solo inserción
    // no deja borrarlo). Va antes que las recetas: una conversación sobre una línea impediría borrarla.
    const limiteAnual = new Date(ctx.clock.now().epochMilliseconds);
    limiteAnual.setUTCFullYear(limiteAnual.getUTCFullYear() - 1);
    const recientes = tx
      .select({ x: sql`1` })
      .from(asistenteIntercambio)
      .where(
        and(
          eq(asistenteIntercambio.conversacionId, asistenteConversacion.id),
          sql`${asistenteIntercambio.createdAt} >= ${limiteAnual.toISOString()}::timestamptz`,
        ),
      );
    const conversaciones = await tx
      .delete(asistenteConversacion)
      .where(and(lt(asistenteConversacion.createdAt, limiteAnual), notExists(recientes)))
      .returning({ id: asistenteConversacion.id });

    // 0b. API (specs/028): rastro de acceso de más de 1 año y respuestas guardadas de más de 30 días.
    const accesos = await tx
      .delete(accesoApi)
      .where(lt(accesoApi.at, limiteAnual))
      .returning({ id: accesoApi.id });
    await tx
      .delete(idempotenciaApi)
      .where(lt(idempotenciaApi.createdAt, new Date(ctx.clock.now().epochMilliseconds - 30 * 86_400_000)));

    // 1. Registros de solo inserción (salidas y ajustes de entrada): función de la BD con permisos propios.
    const reg = await tx.execute(sql`select mmx_purgar_registros(${lim}) as r`);
    const purgados = filas<{ r: { dispensaciones: number; ajustes: number } }>(reg)[0]?.r ?? {
      dispensaciones: 0,
      ajustes: 0,
    };

    // 1b. Retiradas (specs/018), también de solo inserción: con su anulación y sus movimientos vinculados.
    const ret = await tx.execute(sql`select mmx_purgar_retiradas(${lim}) as r`);
    const retiradas = filas<{ r: { retiradas: number; movimientos: number } }>(ret)[0]?.r ?? {
      retiradas: 0,
      movimientos: 0,
    };

    // 1c. Informes anuales (specs/030): los 5 años cuentan desde el fin del año del informe. Los datos del
    // establecimiento se conservan.
    const inf = await tx.execute(sql`select mmx_purgar_informes_anuales(${lim}) as r`);
    const informesAnuales = filas<{ r: { informes: number } }>(inf)[0]?.r.informes ?? 0;

    // 2. Recetas antiguas sin dispensaciones restantes, con todo lo que cuelga de ellas.
    const conDisp = tx
      .select({ x: sql`1` })
      .from(dispensacion)
      .where(eq(dispensacion.recetaId, receta.id));
    // Y sin conversaciones del asistente sobre alguna de sus líneas (las de menos de 1 año se conservan).
    const conAsistente = tx
      .select({ x: sql`1` })
      .from(asistenteConversacion)
      .innerJoin(recetaLinea, eq(recetaLinea.id, asistenteConversacion.recetaLineaId))
      .where(eq(recetaLinea.recetaId, receta.id));
    const recetas = (
      await tx
        .select({ id: receta.id })
        .from(receta)
        .where(and(lt(receta.createdAt, limite), notExists(conDisp), notExists(conAsistente)))
    ).map((r) => r.id);
    if (recetas.length) {
      const lineas = (
        await tx
          .select({ id: recetaLinea.id })
          .from(recetaLinea)
          .where(inArray(recetaLinea.recetaId, recetas))
      ).map((l) => l.id);
      if (lineas.length) {
        await tx.delete(sustitucion).where(inArray(sustitucion.recetaLineaId, lineas));
        await tx.delete(pedidoPendiente).where(inArray(pedidoPendiente.recetaLineaId, lineas));
        await tx.delete(recetaLinea).where(inArray(recetaLinea.id, lineas));
      }
      const imgs = await tx
        .delete(recetaImagen)
        .where(inArray(recetaImagen.recetaId, recetas))
        .returning({ path: recetaImagen.blobPath });
      blobs.push(...imgs.map((i) => ({ c: 'recetas' as const, path: i.path.replace(/^recetas\//, '') })));
      await tx.delete(receta).where(inArray(receta.id, recetas));
    }

    // 2b. Veterinarios y clínicas (specs/027) que ya no usa ninguna receta, con sus diferencias y envíos.
    const diaLimite = limite.toISOString().slice(0, 10);
    await tx.delete(veterinarioClinica).where(lt(veterinarioClinica.hasta, diaLimite));
    await tx
      .delete(contactoDiferencia)
      .where(and(ne(contactoDiferencia.estado, 'abierta'), lt(contactoDiferencia.resueltaAt, limite)));
    await tx.delete(contactoConciliacion).where(lt(contactoConciliacion.inicio, limite));
    const conReceta = tx
      .select({ x: sql`1` })
      .from(receta)
      .where(eq(receta.veterinarioId, veterinario.id));
    const vets = await tx
      .delete(veterinario)
      .where(and(lt(veterinario.createdAt, limite), notExists(conReceta)))
      .returning({ id: veterinario.id });
    const enUso = tx
      .select({ x: sql`1` })
      .from(veterinarioClinica)
      .where(eq(veterinarioClinica.clinicaId, clinica.id));
    // La clínica propuesta en una diferencia sin resolver de un veterinario que sigue guardado.
    const propuesta = tx
      .select({ x: sql`1` })
      .from(contactoDiferencia)
      .innerJoin(veterinario, eq(veterinario.id, contactoDiferencia.entidadId))
      .where(and(eq(contactoDiferencia.clinicaId, clinica.id), eq(contactoDiferencia.estado, 'abierta')));
    const clinicas = await tx
      .delete(clinica)
      .where(and(lt(clinica.createdAt, limite), notExists(enUso), notExists(propuesta)))
      .returning({ id: clinica.id });
    const contactos = [...vets, ...clinicas].map((x) => x.id);
    if (contactos.length) {
      await tx.delete(contactoDiferencia).where(inArray(contactoDiferencia.entidadId, contactos));
      await tx
        .delete(outbox)
        .where(and(eq(outbox.operation, OPERACION_CONTACTO), inArray(outbox.entidadId, contactos)));
    }

    // 3. Propietarios antiguos ya sin dispensaciones ni recetas.
    const usadoD = tx
      .select({ x: sql`1` })
      .from(dispensacion)
      .where(eq(dispensacion.propietarioId, propietario.id));
    const usadoR = tx
      .select({ x: sql`1` })
      .from(receta)
      .where(eq(receta.propietarioId, propietario.id));
    const props = await tx
      .delete(propietario)
      .where(and(lt(propietario.createdAt, limite), notExists(usadoD), notExists(usadoR)))
      .returning({ id: propietario.id });

    // 4. Entradas: recepciones antiguas cuyas líneas ya no tienen ajustes (los recientes se conservan).
    const ajusteVivo = tx
      .select({ x: sql`1` })
      .from(recepcionAjuste)
      .innerJoin(recepcionLinea, eq(recepcionLinea.id, recepcionAjuste.recepcionLineaId))
      .where(eq(recepcionLinea.recepcionId, recepcion.id));
    const recs = (
      await tx
        .select({ id: recepcion.id })
        .from(recepcion)
        .where(and(lt(recepcion.createdAt, limite), notExists(ajusteVivo)))
    ).map((r) => r.id);
    if (recs.length) {
      await tx.delete(recepcionLinea).where(inArray(recepcionLinea.recepcionId, recs));
      await tx.delete(recepcion).where(inArray(recepcion.id, recs));
    }

    // 4b. Registros anteriores importados: por la fecha del movimiento (el trigger lo exige con la marca de
    // purga); después, las importaciones que se han quedado sin filas.
    const dia = limite.toISOString().slice(0, 10);
    const entImp = await tx
      .delete(entradaImportada)
      .where(lt(entradaImportada.fecha, dia))
      .returning({ id: entradaImportada.id });
    const salImp = await tx
      .delete(salidaImportada)
      .where(lt(salidaImportada.fecha, dia))
      .returning({ id: salidaImportada.id });
    // 4c. Marcas de oposición (specs/026) de datos ya borrados; la oposición en sí se conserva.
    await tx.delete(oposicionDato).where(
      sql`not exists (select 1 from propietario p where p.id = ${oposicionDato.datoId})
        and not exists (select 1 from receta r where r.id = ${oposicionDato.datoId})
        and not exists (select 1 from salida_importada s where s.id = ${oposicionDato.datoId})`,
    );
    const conFilas = sql`exists (select 1 from entrada_importada e where e.importacion_id = ${importacion.id}) or exists (select 1 from salida_importada s where s.importacion_id = ${importacion.id}) or exists (select 1 from retirada r where r.importacion_id = ${importacion.id})`;
    await tx.delete(importacion).where(and(lt(importacion.createdAt, limite), sql`not (${conFilas})`));

    // 5. Resto: pedidos sin línea, outbox cerrado, discrepancias y reportes.
    await tx
      .delete(pedidoPendiente)
      .where(and(lt(pedidoPendiente.createdAt, limite), isNull(pedidoPendiente.recetaLineaId)));
    await tx
      .delete(outbox)
      .where(
        and(
          lt(outbox.createdAt, limite),
          or(
            inArray(outbox.status, ['sent', 'failed']),
            and(eq(outbox.operation, OPERACION_CONTACTO), ne(outbox.status, 'pending')),
          ),
        ),
      );
    await tx.delete(discrepancia).where(lt(discrepancia.createdAt, limite));
    const reps = await tx
      .delete(reportRun)
      .where(lt(reportRun.generadoAt, limite))
      .returning({ path: reportRun.blobPath });
    blobs.push(
      ...reps
        .filter((r) => r.path)
        .map((r) => ({ c: 'reportes' as const, path: (r.path as string).replace(/^reportes\//, '') })),
    );

    // 6. Nombres del personal (specs/023): `updated_at` se renueva en cada consulta de DNI, exportación o intento
    // denegado. Sin nombre, la lista de consultas enseña el id.
    const nombres = await tx
      .delete(usuario)
      .where(lt(usuario.updatedAt, limite))
      .returning({ id: usuario.entraOid });

    const resumen = {
      dispensaciones: purgados.dispensaciones,
      ajustesEntrada: purgados.ajustes,
      retiradas: retiradas.retiradas,
      movimientosRetirada: retiradas.movimientos,
      informesAnuales,
      recetas: recetas.length,
      propietarios: props.length,
      veterinarios: vets.length,
      clinicas: clinicas.length,
      recepciones: recs.length,
      reportes: reps.length,
      importadas: entImp.length + salImp.length,
      conversacionesAsistente: conversaciones.length,
      accesosApi: accesos.length,
      nombresPersonal: nombres.length,
    };
    await appendAudit(tx, {
      actor: 'retention-sweep',
      accion: 'retencion_eliminar',
      entidad: 'sistema',
      entidadId: null,
      despues: { ...resumen, limite: limite.toISOString() },
    });
    return resumen;
  });

  // Ficheros en Blob tras confirmar el borrado en BD (el ciclo de vida de Blob los borra también).
  let blobsBorrados = 0;
  for (const b of blobs) {
    try {
      if (await ctx.blob.delete(b.c, b.path)) blobsBorrados++;
    } catch (e) {
      ctx.log('retention-sweep: no se pudo borrar un fichero (lo hará el ciclo de vida de Blob)', {
        contenedor: b.c,
        error: (e as Error).message,
      });
    }
  }
  return { ...res, blobsBorrados, limite: limite.toISOString().slice(0, 10) };
}
