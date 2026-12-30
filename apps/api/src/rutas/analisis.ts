import { appendAudit, type DbOrTx } from '@mmx/db';
import { ahoraIso, hoy } from '@mmx/domain';
import {
  Actividad,
  ActividadQuery,
  BLOQUES_ANALISIS,
  ClienteOposicion,
  DescargaAnalisisQuery,
  DomainError,
  Localidades,
  LocalidadesQuery,
  MovimientosAnalisis,
  MovimientosAnalisisQuery,
  OposicionRegistrada,
  diaMadrid,
  type FiltrosAnalisis,
  type PeriodoAnalisis,
} from '@mmx/shared';
import {
  RegistrosService,
  aXlsx,
  actividadDeLocalidad,
  agregarActividad,
  agregarLocalidades,
  agregarMovimientos,
  fechaEntrada,
  mesesCompletos,
  periodoAnterior,
  registrarOposicion,
  retirarOposicion,
  tablaActividad,
  tablaLocalidades,
  tablaMovimientosAnalisis,
} from '@mmx/reports';
import type { AppDeps } from '../deps';
import { ROLES, requiereRol, usuario } from '../plugins/auth';
import { enviarFichero, type App } from './comun';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Panel de análisis (specs/026): solo totales, sin datos del titular ni de quién receta. */
export async function rutasAnalisis(app: App, d: AppDeps) {
  const reg = new RegistrosService({ ...d, rules: d.rules.bundle });
  const preHandler = [
    requiereRol(...ROLES.analisis),
    async () => {
      if (d.config.ANALYTICS_DASHBOARD !== 'enabled') throw new DomainError('NO_ENCONTRADO');
    },
  ];
  /** El periodo y el anterior, de una vez. */
  const rango = (q: PeriodoAnalisis): [string, string] => {
    if (q.hasta > hoy(d.clock))
      throw new DomainError('VALIDACION', 'La fecha final no puede ser posterior a hoy');
    return [periodoAnterior(q).desde, q.hasta];
  };

  /** Sin datos de la persona: solo su identificador interno. */
  const auditar = (tx: DbOrTx, actor: string, accion: string, entidadId: string) =>
    appendAudit(tx, { actor, accion, entidad: 'oposicion_estadisticas', entidadId });

  /** Para lo que descifra titulares. Sin la causa si falla: hay datos del titular y no deben llegar a las trazas (FR-019). */
  const conTitulares = async <T>(calcular: () => Promise<T>): Promise<T> => {
    try {
      return await calcular();
    } catch {
      throw new Error('No se han podido calcular las localidades');
    }
  };

  const actividad = async (q: PeriodoAnalisis & FiltrosAnalisis): Promise<Actividad> => {
    const r = rango(q);
    const generadoAt = ahoraIso(d.clock);
    if (!q.localidadCliente && !q.localidadCentro)
      return { generadoAt, ...agregarActividad(await reg.salidasAnalisis(...r), q, q) };
    const meses = mesesCompletos(q);
    if (!meses)
      throw new DomainError('VALIDACION', 'Para filtrar por localidad, elige al menos un mes completo.');
    const a = await conTitulares(async () => {
      const [salidas, titulares] = await Promise.all([
        reg.salidasAnalisis(meses.desde, meses.hasta),
        reg.titularesAnalisis(meses.desde, meses.hasta),
      ]);
      return actividadDeLocalidad(salidas, titulares, meses, q);
    });
    if (!a)
      throw new DomainError(
        'VALIDACION',
        'Esa localidad no tiene datos suficientes en este periodo para mostrarlos sin identificar a nadie. Elige otra localidad u otro periodo.',
      );
    return { generadoAt, ...a };
  };
  const movimientos = async (
    q: PeriodoAnalisis & Pick<FiltrosAnalisis, 'medicamento'>,
  ): Promise<MovimientosAnalisis> => {
    const r = rango(q);
    const antes = periodoAnterior(q);
    const [entradas, bajas, dispensados, dispensadosAntes] = await Promise.all([
      reg.entradas(...r),
      reg.bajasVigentes(...r),
      reg.envasesDispensados(q.desde, q.hasta),
      reg.envasesDispensados(antes.desde, antes.hasta),
    ]);
    return {
      generadoAt: ahoraIso(d.clock),
      ...agregarMovimientos(
        {
          entradas: entradas.map((e) => ({
            fecha: fechaEntrada(e),
            medicamento: { cn: e.cn, nombre: e.nombreFarmaco },
            envases: e.unidades,
            grupo: e.distribuidor,
          })),
          bajas: bajas.map((b) => ({
            fecha: typeof b.fecha === 'string' ? b.fecha : diaMadrid(b.fecha),
            medicamento: { cn: b.cn, nombre: b.nombre },
            envases: b.unidades,
            grupo: b.motivo,
          })),
          dispensados,
          salidasAntes: dispensadosAntes.length > 0,
        },
        q,
        q,
      ),
    };
  };
  const localidades = async (q: PeriodoAnalisis): Promise<Localidades> => {
    rango(q);
    const meses = mesesCompletos(q);
    const l = await conTitulares(async () =>
      agregarLocalidades(meses ? await reg.titularesAnalisis(meses.desde, meses.hasta) : [], q),
    );
    return { generadoAt: ahoraIso(d.clock), ...l };
  };

  app.get(
    '/api/analisis/actividad',
    {
      preHandler,
      schema: {
        tags: ['analisis'],
        summary: 'Recetas, envases dispensados, medicamentos y especies del periodo o de una localidad',
        querystring: ActividadQuery,
        response: { 200: Actividad },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return actividad(req.query);
    },
  );

  app.get(
    '/api/analisis/movimientos',
    {
      preHandler,
      schema: {
        tags: ['analisis'],
        summary: 'Envases recibidos, dispensados y retirados del periodo, proveedores y motivos',
        querystring: MovimientosAnalisisQuery,
        response: { 200: MovimientosAnalisis },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return movimientos(req.query);
    },
  );

  app.get(
    '/api/analisis/localidades',
    {
      preHandler,
      schema: {
        tags: ['analisis'],
        summary:
          'Entregas por localidad del cliente y recetas por localidad del centro, en meses completos y con un mínimo de 5',
        querystring: LocalidadesQuery,
        response: { 200: Localidades },
      },
    },
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      return localidades(req.query);
    },
  );

  app.get(
    '/api/analisis/descarga',
    {
      preHandler,
      schema: {
        tags: ['analisis'],
        summary: 'Tabla de un bloque en Excel, con las mismas cifras que la pantalla. Queda en la auditoría',
        querystring: DescargaAnalisisQuery,
      },
    },
    async (req, reply) => {
      const { bloque, ...q } = req.query;
      const { desde, hasta, ...filtros } = q;
      const consulta = BLOQUES_ANALISIS[bloque];
      const tabla =
        consulta === 'actividad'
          ? tablaActividad(bloque, await actividad(q))
          : consulta === 'movimientos'
            ? tablaMovimientosAnalisis(bloque, await movimientos(q))
            : tablaLocalidades(bloque, await localidades(q));
      const fichero = await aXlsx([tabla]);
      // Antes de enviar: sin auditoría no hay descarga.
      await d.db.transaction((tx) =>
        appendAudit(tx, {
          actor: usuario(req).id,
          accion: 'exportar_analisis',
          entidad: 'analisis',
          entidadId: null,
          despues: { bloque, desde, hasta, filtros },
        }),
      );
      return enviarFichero(reply, `analisis-${bloque}-${desde}_${hasta}.xlsx`, XLSX, fichero);
    },
  );

  app.post(
    '/api/analisis/oposiciones',
    {
      preHandler,
      schema: {
        tags: ['analisis'],
        summary: 'Deja fuera del panel las entregas de un cliente que se opone. Los registros no cambian',
        body: ClienteOposicion,
        response: { 200: OposicionRegistrada },
      },
    },
    async (req) =>
      d.db.transaction(async (tx) => {
        const { personaId, entregas } = await registrarOposicion(tx, d.cipher, req.body);
        await auditar(tx, usuario(req).id, 'registrar_oposicion_estadisticas', personaId);
        return { entregas };
      }),
  );

  app.post(
    '/api/analisis/oposiciones/retirar',
    {
      preHandler,
      schema: {
        tags: ['analisis'],
        summary: 'Retira la oposición de un cliente: sus entregas vuelven a contar en el panel',
        body: ClienteOposicion,
      },
    },
    async (req, reply) => {
      await d.db.transaction(async (tx) => {
        const personaId = await retirarOposicion(tx, d.cipher, req.body);
        if (!personaId)
          throw new DomainError('NO_ENCONTRADO', 'No hay ninguna oposición registrada con esos datos.');
        await auditar(tx, usuario(req).id, 'retirar_oposicion_estadisticas', personaId);
      });
      return reply.status(204).send();
    },
  );
}
