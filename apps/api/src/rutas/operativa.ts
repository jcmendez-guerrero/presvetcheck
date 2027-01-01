import { z } from 'zod';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  OPERACION_RETIRADA,
  appendAudit,
  enviosPorRevisar,
  unidadesVinculadas,
  outbox,
  pedidoPendiente,
  recepcionLinea,
  retiradaAnulacion,
  retiradaLinea,
} from '@mmx/db';
import { taparDnis } from '@mmx/domain';
import {
  AlbaranLeido,
  CerrarOutboxBody,
  ConsultaStockRetrospectivoBody,
  DomainError,
  DispensacionDevolucion,
  JustificarMovimientoBody,
  LecturaAlbaranDto,
  LineaGuardada,
  LineaVinculada,
  MovimientosSiwebQuery,
  PedidoCreado,
  PedidoEstado,
  PedidosLista,
  ProveedoresRecepcion,
  RecepcionCabecera,
  RecepcionDetalle,
  RecepcionFinalizada,
  RecepcionesLista,
  SinContenido,
  SustitucionDetalle,
  SustitucionRespuesta,
} from '@mmx/shared';
import {
  OPERACION_ENTRADA,
  candidatosVinculo,
  dispensacionesDevolucion,
  justificarMovimiento,
  listarMovimientos,
} from '@mmx/siweb';
import { ahoraDe, type AppDeps } from '../deps';
import { ROLES, requiereRol, usuario } from '../plugins/auth';
import {
  AnularDto,
  DispensacionDto,
  IdParam,
  LineaEntradaDto,
  PedidoDto,
  RecepcionDto,
  SustitucionAccionDto,
  SustitucionAccionParams,
  SustitucionCrearDto,
  EditarLineaEntradaDto,
  LineaSkuDto,
  EditarRecepcionDto,
  CorregirRecepcionDto,
  ListarRecepcionesQuery,
} from '../schemas';
import { ConciliacionService } from '../servicios/conciliacion';
import { asegurarPedido } from '../servicios/pedidos';
import { PendientesService } from '../servicios/pendientes';
import { DispensacionesService } from '../servicios/dispensaciones';
import { RecetasService } from '../servicios/recetas';
import { RecepcionesService } from '../servicios/recepciones';
import { SustitucionesService } from '../servicios/sustituciones';
import { ctx, type App } from './comun';

/** Tipos de fichero que admite un albarán o una factura (también desde el móvil). */
export const MIMES_ALBARAN = ['image/png', 'image/jpeg', 'image/heic', 'image/webp', 'application/pdf'];

export async function rutasOperativa(app: App, d: AppDeps) {
  const disp = new DispensacionesService(d);
  const sust = new SustitucionesService(d);
  const rec = new RecepcionesService(d);
  const recetas = new RecetasService(d);
  const conc = new ConciliacionService(d);
  const pre = requiereRol(...ROLES.operativa);

  // ── Dispensaciones ─────────────────────────────────────────────────────────────
  app.post(
    '/api/dispensaciones',
    {
      preHandler: pre,
      schema: {
        tags: ['dispensaciones'],
        summary: 'Confirma una dispensación (con o sin receta). El forzado se valida aquí.',
        body: DispensacionDto,
      },
    },
    async (req, reply) => {
      const b = req.body;
      const r = b.conReceta
        ? await disp.dispensarConReceta(b, ctx(req))
        : await disp.dispensarSinReceta(b, ctx(req));
      // Alta manual: el cierre nocturno solo mira el día anterior, así que se concilia ya el día de la entrega.
      // La entrega ya está guardada: un fallo aquí no debe devolver error (se repetiría); queda para «Conciliar ahora».
      if (b.conReceta && (await recetas.exigirAccesoManual(b.recetaId, usuario(req))))
        await conc
          .conciliarReceta(b.recetaId, ctx(req))
          .catch((e: Error) =>
            req.log.warn(
              { code: 'CONCILIACION_ALTA_MANUAL', error: e.message.slice(0, 200) },
              'conciliación pendiente',
            ),
          );
      return reply.status(201).send(r);
    },
  );
  app.post(
    '/api/dispensaciones/:id/anular',
    {
      preHandler: pre,
      schema: {
        tags: ['dispensaciones'],
        summary: 'Anulación con motivo (contramovimiento), registrada por el empleado',
        params: IdParam,
        body: AnularDto,
      },
    },
    async (req) => disp.anular(req.params.id, req.body.motivo, ctx(req)),
  );
  app.delete(
    '/api/dispensaciones/:id/contacto',
    {
      preHandler: requiereRol('admin', 'veterinaria_responsable'),
      schema: {
        tags: ['dispensaciones'],
        summary: 'Borra el contacto voluntario de una venta sin receta en la tienda; la venta no cambia',
        params: IdParam,
        response: { 204: SinContenido },
      },
    },
    async (req, reply) => {
      await disp.borrarContacto(req.params.id, ctx(req));
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/api/inventario/movimientos/retrospectivo',
    {
      preHandler: pre,
      schema: {
        tags: ['inventario'],
        summary: 'Consulta movimientos históricos de stock en Siweb360 para formación (D-14)',
        body: ConsultaStockRetrospectivoBody,
      },
    },
    async (req) => disp.consultarMovimientosRetrospectivos(req.body, ctx(req)),
  );

  // ── Sustituciones ──────────────────────────────────────────────────────────────
  app.post(
    '/api/sustituciones',
    {
      preHandler: pre,
      schema: {
        tags: ['sustituciones'],
        summary: 'Inicia la sustitución con un sustituto propuesto',
        body: SustitucionCrearDto,
        response: { 201: SustitucionRespuesta },
        'x-errores': [
          'CONFLICTO',
          'PROCEDIMIENTO_NO_APROBADO',
          'FECHA_ORIGINAL_INVALIDA',
          'MEDICAMENTO_NO_DISPENSABLE',
        ],
      },
    },
    async (req, reply) =>
      reply.status(201).send(await sust.crear(req.body.recetaId, req.body.lineaOrden, req.body.cn, ctx(req))),
  );
  app.get(
    '/api/sustituciones/:id',
    {
      preHandler: pre,
      schema: {
        tags: ['sustituciones'],
        summary: 'Datos de una sustitución',
        params: IdParam,
        response: { 200: SustitucionDetalle },
      },
    },
    async (req) => sust.detalle(req.params.id),
  );
  app.post(
    '/api/sustituciones/:id/:accion',
    {
      preHandler: pre,
      schema: {
        tags: ['sustituciones'],
        summary:
          'Transiciones: consentimiento, aviso-veterinario, autorizacion-garante, anotacion, firma-garante, rechazar (lo registra el empleado)',
        params: SustitucionAccionParams,
        body: SustitucionAccionDto,
        response: { 200: SustitucionDetalle },
        'x-errores': ['SUSTITUCION_REQUISITOS', 'TRANSICION_NO_PERMITIDA'],
      },
    },
    async (req) => sust.accion(req.params.id, req.params.accion, req.body ?? {}, ctx(req)),
  );

  // ── Recepciones ────────────────────────────────────────────────────────────────
  app.post(
    '/api/recepciones',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Abre una recepción de mercancía',
        body: RecepcionDto,
        response: { 201: RecepcionCabecera },
        'x-errores': ['CONFLICTO'],
      },
    },
    async (req, reply) => reply.status(201).send(await rec.crear(req.body, ctx(req))),
  );
  app.get(
    '/api/recepciones/proveedores',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Distribuidores conocidos: los de la app y los proveedores de Siweb360',
        response: { 200: ProveedoresRecepcion },
      },
    },
    async () => rec.proveedores(),
  );
  app.post(
    '/api/recepciones/albaranes',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary:
          'Lee el albarán o la factura antes de crear la recepción: número, proveedor, fecha, líneas y posibles duplicados',
        consumes: ['multipart/form-data'],
        response: { 201: AlbaranLeido },
        'x-errores': ['EXTRACTOR_NO_CONFIGURADO'],
      },
    },
    async (req, reply) => {
      const f = await req.file();
      if (!f) throw new DomainError('VALIDACION', 'Adjunta el albarán o la factura (foto o PDF)');
      if (!MIMES_ALBARAN.includes(f.mimetype))
        throw new DomainError('VALIDACION', `Tipo de fichero no admitido: ${f.mimetype}`);
      return reply
        .status(201)
        .send(
          await rec.leerAlbaran([{ bytes: new Uint8Array(await f.toBuffer()), mime: f.mimetype }], ctx(req)),
        );
    },
  );
  app.get(
    '/api/recepciones/albaranes/:documentoId',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary:
          'Lo leído de un albarán que aún no tiene recepción (por ejemplo, el enviado desde el móvil): igual que la lectura al subirlo',
        params: z.object({ documentoId: z.uuid() }),
        response: { 200: AlbaranLeido },
      },
    },
    async (req) => rec.lectura(req.params.documentoId),
  );
  app.get(
    '/api/recepciones/:id/documento',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Foto o PDF del albarán de la recepción (`pagina`: la página, por defecto la 1)',
        params: IdParam,
        querystring: z.object({ pagina: z.coerce.number().int().min(1).default(1) }),
        'x-ficheros': MIMES_ALBARAN,
      },
    },
    async (req, reply) => {
      const b = await rec.documento(req.params.id, req.query.pagina);
      return reply.header('Content-Type', b.mime).send(Buffer.from(b.bytes));
    },
  );
  app.get(
    '/api/recepciones',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Lista filtrable y paginada de recepciones',
        querystring: ListarRecepcionesQuery,
        response: { 200: RecepcionesLista },
      },
    },
    async (req) => rec.listar(req.query),
  );
  app.get(
    '/api/recepciones/:id',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Datos de una recepción con sus líneas',
        params: IdParam,
        response: { 200: RecepcionDetalle },
      },
    },
    async (req) => rec.detalle(req.params.id),
  );
  app.put(
    '/api/recepciones/:id',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Cambia la cabecera de una recepción abierta',
        params: IdParam,
        body: EditarRecepcionDto,
        response: { 200: RecepcionDetalle },
        'x-errores': ['RECEPCION_NO_EDITABLE', 'CONFLICTO'],
      },
    },
    async (req) => rec.editar(req.params.id, req.body, ctx(req)),
  );
  app.post(
    '/api/recepciones/:id/correccion',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Corrige la cabecera de una recepción finalizada (con motivo, queda auditado)',
        params: IdParam,
        body: CorregirRecepcionDto,
        response: { 200: RecepcionDetalle },
        'x-errores': ['RECEPCION_NO_EDITABLE', 'CONFLICTO'],
      },
    },
    async (req) => rec.corregir(req.params.id, req.body, ctx(req)),
  );
  app.post(
    '/api/recepciones/:id/descartar',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Descarta una recepción abierta (no se borra)',
        params: IdParam,
        body: z.object({ motivo: z.string() }),
        response: { 204: SinContenido },
        'x-errores': ['RECEPCION_NO_EDITABLE'],
      },
    },
    async (req, reply) => {
      await rec.descartar(req.params.id, req.body.motivo, ctx(req));
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/api/recepciones/:id/lineas',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Añade una línea de medicamento a una recepción abierta',
        params: IdParam,
        body: LineaEntradaDto,
        response: { 201: LineaGuardada },
        'x-errores': ['RECEPCION_NO_EDITABLE', 'ENTRADA_CADUCADA', 'MEDICAMENTO_NO_EN_SISTEMA'],
      },
    },
    async (req, reply) => reply.status(201).send(await rec.anadirLinea(req.params.id, req.body, ctx(req))),
  );
  app.post(
    '/api/recepciones/:id/documento',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Lee el albarán o la factura (Document Intelligence) y propone las líneas',
        params: IdParam,
        consumes: ['multipart/form-data'],
        response: { 200: LecturaAlbaranDto },
        'x-errores': ['RECEPCION_NO_EDITABLE', 'EXTRACTOR_NO_CONFIGURADO'],
      },
    },
    async (req) => {
      const f = await req.file();
      if (!f) throw new DomainError('VALIDACION', 'Adjunta el albarán o la factura (foto o PDF)');
      if (!['image/png', 'image/jpeg', 'image/heic', 'image/webp', 'application/pdf'].includes(f.mimetype))
        throw new DomainError('VALIDACION', `Tipo de fichero no admitido: ${f.mimetype}`);
      return rec.leerDocumento(
        req.params.id,
        { bytes: new Uint8Array(await f.toBuffer()), mime: f.mimetype },
        ctx(req),
      );
    },
  );
  app.put(
    '/api/recepciones/:id/lineas/:lineaId',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Modifica una línea de una recepción abierta',
        params: z.object({ id: z.uuid(), lineaId: z.uuid() }),
        body: EditarLineaEntradaDto,
        response: { 200: LineaGuardada },
        'x-errores': ['RECEPCION_NO_EDITABLE', 'ENTRADA_CADUCADA', 'MEDICAMENTO_NO_EN_SISTEMA'],
      },
    },
    async (req) => rec.editarLinea(req.params.id, req.params.lineaId, req.body, ctx(req)),
  );
  app.put(
    '/api/recepciones/:id/lineas/:lineaId/sku',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary:
          'Enlaza un «otro producto» con su SKU de Siweb360 (recepción abierta, o línea pendiente de alta ya finalizada)',
        params: z.object({ id: z.uuid(), lineaId: z.uuid() }),
        body: LineaSkuDto,
        response: { 200: LineaVinculada },
        'x-errores': ['RECEPCION_NO_EDITABLE', 'SKU_NO_ENCONTRADO', 'SIWEB_NO_DISPONIBLE'],
      },
    },
    async (req) => rec.vincularSku(req.params.id, req.params.lineaId, req.body.sku, ctx(req)),
  );
  app.delete(
    '/api/recepciones/:id/lineas/:lineaId',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Quita una línea de una recepción abierta',
        params: z.object({ id: z.uuid(), lineaId: z.uuid() }),
        response: { 204: SinContenido },
        'x-errores': ['RECEPCION_NO_EDITABLE'],
      },
    },
    async (req, reply) => {
      await rec.eliminarLinea(req.params.id, req.params.lineaId);
      return reply.status(204).send(null);
    },
  );
  app.post(
    '/api/recepciones/:id/lineas/:lineaId/anular',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Anula una línea de una recepción finalizada que no movió stock (con motivo; no se borra)',
        params: z.object({ id: z.uuid(), lineaId: z.uuid() }),
        body: z.object({ motivo: z.string().max(500) }),
        response: { 200: RecepcionDetalle },
        'x-errores': ['RECEPCION_NO_EDITABLE', 'CONFLICTO'],
      },
    },
    async (req) => rec.anularLinea(req.params.id, req.params.lineaId, req.body.motivo, ctx(req)),
  );
  app.post(
    '/api/recepciones/:id/finalizar',
    {
      preHandler: pre,
      schema: {
        tags: ['recepciones'],
        summary: 'Finaliza la recepción: sus entradas quedan registradas y ya no se puede cambiar',
        params: IdParam,
        response: { 200: RecepcionFinalizada },
        'x-errores': ['RECEPCION_NO_EDITABLE', 'RECEPCION_INCOMPLETA'],
      },
    },
    async (req) => rec.finalizar(req.params.id, ctx(req)),
  );

  // ── Pedidos pendientes (la compra se hace fuera del sistema en v1) ──────────────
  app.get(
    '/api/pedidos',
    {
      preHandler: pre,
      schema: {
        tags: ['pedidos'],
        summary: 'Pedidos pendientes, del más reciente al más antiguo',
        querystring: z.object({ estado: z.string().optional() }),
        response: { 200: PedidosLista },
      },
    },
    async (req) => {
      const q = d.db.select().from(pedidoPendiente);
      const filas = await (
        req.query.estado
          ? q.where(
              eq(pedidoPendiente.estado, req.query.estado as typeof pedidoPendiente.$inferSelect.estado),
            )
          : q
      )
        .orderBy(desc(pedidoPendiente.createdAt))
        .limit(200);
      return filas.map(({ contactoTutorEnc, version: _v, ...p }) => ({
        ...p,
        motivo: taparDnis(p.motivo),
        tieneContacto: !!contactoTutorEnc,
      }));
    },
  );
  app.post(
    '/api/pedidos',
    {
      preHandler: pre,
      schema: {
        tags: ['pedidos'],
        summary: 'Anota un pedido pendiente',
        body: PedidoDto,
        response: { 200: PedidoCreado, 201: PedidoCreado },
      },
    },
    async (req, reply) => {
      const c = ctx(req);
      const { recetaLineaId, ...pedido } = req.body;
      if (recetaLineaId) {
        const r = await d.db.transaction((tx) => asegurarPedido(tx, d, recetaLineaId, pedido, c));
        return reply.status(r.creado ? 201 : 200).send(r);
      }
      const row = await d.db.transaction(async (tx) => {
        const [p] = await tx
          .insert(pedidoPendiente)
          .values({
            cn: req.body.cn,
            nregistro: req.body.nregistro,
            unidades: req.body.unidades,
            motivo: req.body.motivo,
            contactoTutorEnc: d.cipher.encrypt(req.body.contactoTutor),
            creadoPor: c.usuario.id,
          })
          .returning({ id: pedidoPendiente.id });
        await appendAudit(tx, {
          actor: c.usuario.id,
          accion: 'pedido_crear',
          entidad: 'pedido_pendiente',
          entidadId: p!.id,
          despues: { cn: req.body.cn, unidades: req.body.unidades },
        });
        return p!;
      });
      return reply.status(201).send(row);
    },
  );
  app.post(
    '/api/pedidos/:id/:estado',
    {
      preHandler: pre,
      schema: {
        tags: ['pedidos'],
        summary: 'Cambia el estado de un pedido: recibido, entregado o cancelado',
        params: z.object({ id: z.uuid(), estado: z.enum(['recibido', 'entregado', 'cancelado']) }),
        response: { 200: PedidoEstado },
      },
    },
    async (req) => {
      const c = ctx(req);
      const [p] = await d.db
        .update(pedidoPendiente)
        .set({ estado: req.params.estado })
        .where(and(eq(pedidoPendiente.id, req.params.id)))
        .returning();
      if (!p) throw new DomainError('NO_ENCONTRADO');
      await d.db.transaction((tx) =>
        appendAudit(tx, {
          actor: c.usuario.id,
          accion: `pedido_${req.params.estado}`,
          entidad: 'pedido_pendiente',
          entidadId: p.id,
        }),
      );
      return { id: p.id, estado: p.estado };
    },
  );

  app.post(
    '/api/recetas/:id/lineas/:orden/dejar-de-esperar',
    {
      preHandler: pre,
      schema: {
        tags: ['pedidos'],
        summary: 'El medicamento ya no se espera: sale de la lista y se cancela su pedido',
        params: z.object({ id: z.uuid(), orden: z.coerce.number().int().positive() }),
        response: { 200: z.object({ ok: z.boolean() }) },
      },
    },
    async (req) => new PendientesService(d).dejarDeEsperar(req.params.id, req.params.orden, ctx(req)),
  );

  // ── Envíos a Siweb360 en revisión (specs/011): cualquier usuario puede cerrarlos ────────────
  const operativaYAdmin = requiereRol(...ROLES.operativa, 'admin');
  app.get(
    '/api/outbox/revision',
    {
      preHandler: operativaYAdmin,
      schema: {
        tags: ['recepciones'],
        summary: 'Entradas de stock y salidas de retiradas en revisión o fallidas, con la evidencia',
      },
    },
    async () => {
      const filas = await d.db
        .select({ o: outbox, l: recepcionLinea, ret: retiradaLinea, anulada: retiradaAnulacion.id })
        .from(outbox)
        .leftJoin(recepcionLinea, eq(recepcionLinea.id, outbox.entidadId))
        .leftJoin(retiradaLinea, eq(retiradaLinea.id, outbox.entidadId))
        .leftJoin(retiradaAnulacion, eq(retiradaAnulacion.retiradaId, retiradaLinea.retiradaId))
        .where(
          and(
            inArray(outbox.operation, [OPERACION_ENTRADA, OPERACION_RETIRADA]),
            inArray(outbox.id, await enviosPorRevisar(d.db)),
          ),
        )
        .orderBy(asc(outbox.createdAt));
      const vinculadas = await unidadesVinculadas(
        d.db,
        filas.flatMap((f) => f.ret?.id ?? []),
      );
      return Promise.all(
        filas.map(async ({ o, l, ret, anulada }) => ({
          id: o.id,
          esRetirada: o.operation === OPERACION_RETIRADA,
          anulada: anulada !== null,
          estado: o.status,
          evidencia: o.lastError,
          proximaComprobacion: o.nextAttemptAt,
          creado: o.createdAt,
          recepcionId: l?.recepcionId ?? null,
          cn: l?.cn ?? ret?.cn ?? null,
          nombre: l?.nombreFarmaco ?? ret?.nombre ?? null,
          lote: l?.lote ?? ret?.lote ?? null,
          // De una retirada, solo las que aún no constan en Siweb360: las demás no hay que darlas otra vez.
          unidades: l?.unidades ?? (ret && (vinculadas.get(ret.id)?.faltan ?? ret.unidades)),
          stockActual:
            d.siweb && o.status === 'needs_reconciliation'
              ? await d.siweb.stockActual((o.payload as { variant_id: number }).variant_id).catch(() => null)
              : null,
        })),
      );
    },
  );
  app.post(
    '/api/outbox/:id/cerrar',
    {
      preHandler: operativaYAdmin,
      schema: {
        tags: ['recepciones'],
        summary: 'Cierra un envío en revisión: «Revisado» o «Resuelto a mano en Siweb360»',
        params: IdParam,
        body: CerrarOutboxBody,
      },
    },
    async (req) => {
      if (!d.siweb) throw new DomainError('SIWEB_NO_DISPONIBLE', 'Siweb360 no está configurado');
      await d.siweb.outbox.cerrar(req.params.id, req.body.accion, ctx(req).usuario.id, req.body.nota);
      return { ok: true };
    },
  );

  // ── Movimientos de Siweb360 sin justificar (specs/011, US3) ─────────────────────────────
  app.get(
    '/api/movimientos-siweb',
    {
      preHandler: operativaYAdmin,
      schema: {
        tags: ['recepciones'],
        summary:
          'Movimientos de medicamentos de Siweb360 desde la fecha de corte, sin justificar o justificados',
        querystring: MovimientosSiwebQuery,
      },
    },
    async (req) => {
      const corte = d.config.ENTRY_CUTOVER_DATE;
      if (!corte) return { corte: null, movimientos: [] };
      return {
        corte,
        movimientos: await listarMovimientos(d.db, { corte, ...req.query }),
      };
    },
  );
  app.get(
    '/api/movimientos-siweb/:id/candidatos',
    {
      preHandler: operativaYAdmin,
      schema: {
        tags: ['recepciones'],
        summary:
          'Recepciones, dispensaciones o salidas importadas del mismo código nacional y día, o retiradas con unidades pendientes, a las que vincular un movimiento',
        params: z.object({ id: z.coerce.number().int().positive() }),
      },
    },
    async (req) => ({ candidatos: await candidatosVinculo(d.db, req.params.id) }),
  );
  app.get(
    '/api/movimientos-siweb/:id/dispensaciones',
    {
      preHandler: operativaYAdmin,
      schema: {
        tags: ['recepciones'],
        summary: 'Dispensaciones, vigentes o anuladas, que puede haber devuelto un cliente (specs/030)',
        params: z.object({ id: z.coerce.number().int().positive() }),
        response: { 200: z.object({ dispensaciones: z.array(DispensacionDevolucion) }) },
      },
    },
    async (req) => ({ dispensaciones: await dispensacionesDevolucion(d.db, req.params.id) }),
  );
  app.post(
    '/api/movimientos-siweb/:id/justificar',
    {
      preHandler: operativaYAdmin,
      schema: {
        tags: ['recepciones'],
        summary:
          'Vincula o justifica un movimiento de Siweb360 (sustituye la justificación vigente, nunca la edita)',
        params: z.object({ id: z.coerce.number().int().positive() }),
        body: JustificarMovimientoBody,
        'x-errores': ['CONFLICTO', 'DEVOLUCION_CLIENTE_SIN_DISPENSACION'],
      },
    },
    async (req) => justificarMovimiento(d.db, req.params.id, req.body, ctx(req).usuario.id, ahoraDe(d)),
  );
}
