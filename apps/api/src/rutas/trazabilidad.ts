import {
  BuscarTrazabilidadBody,
  ConsultasDestinatariosResponse,
  DestinatariosBody,
  DestinatariosResponse,
  PeriodoConsultasDni,
  RecorridoQuery,
  BuscarTrazabilidadResponse,
  Recorrido,
} from '@mmx/shared';
import { aXlsx, tablaAvisar, tablasTrazabilidad } from '@mmx/reports';
import type { AppDeps } from '../deps';
import { ROLES, requiereRol, usuario } from '../plugins/auth';
import { TrazabilidadService } from '../servicios/trazabilidad';
import { ctx, enviarFichero, type App } from './comun';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** El lote es texto libre y va en una cabecera. */
const enFichero = (lote: string) => lote.replace(/[^A-Za-z0-9-]/g, '_');

/** Trazabilidad de medicamentos por lote (specs/022) y personas destinatarias (specs/036). */
export async function rutasTrazabilidad(app: App, d: AppDeps) {
  const svc = new TrazabilidadService(d);
  const lectura = requiereRol(...ROLES.lecturaRegistros);

  // POST: el texto es libre y en la dirección acabaría en los logs (FR-023).
  app.post(
    '/api/trazabilidad/buscar',
    {
      preHandler: lectura,
      schema: {
        tags: ['trazabilidad'],
        summary: 'Busca lotes por lote, código, medicamento, proveedor, albarán, receta, retirada o serie',
        body: BuscarTrazabilidadBody,
        response: { 200: BuscarTrazabilidadResponse },
      },
    },
    async (req): Promise<BuscarTrazabilidadResponse> => {
      return svc.buscar(req.body);
    },
  );

  app.get(
    '/api/trazabilidad/recorrido',
    {
      preHandler: lectura,
      schema: {
        tags: ['trazabilidad'],
        summary:
          'Recorrido de un lote, o de todo el medicamento si no se indica: orígenes, destinos, saldo y avisos, sin datos del propietario',
        querystring: RecorridoQuery,
        response: { 200: Recorrido },
        'x-ficheros': [XLSX],
      },
    },
    async (req, reply): Promise<Recorrido> => {
      const r = await svc.recorrido(req.query, usuario(req).nombre);
      if (req.query.formato === 'json') return r;
      const nombre = `trazabilidad-${r.cn}${r.lote ? `-${enFichero(r.lote)}` : ''}.xlsx`;
      return enviarFichero(reply, nombre, XLSX, await aXlsx(tablasTrazabilidad(r)));
    },
  );

  // POST: deja un apunte, y el lote no acaba en los logs.
  app.post(
    '/api/trazabilidad/destinatarios',
    {
      preHandler: lectura,
      schema: {
        tags: ['trazabilidad'],
        summary:
          'Personas a las que se entregó un lote, sin documento de identidad: en pantalla, en lista o en informe. Cada acceso se audita',
        body: DestinatariosBody,
        response: { 200: DestinatariosResponse },
        'x-ficheros': [XLSX],
      },
    },
    async (req, reply) => {
      req.datosTitular = true;
      const { recorrido: r, personas } = await svc.destinatarios(req.body, ctx(req));
      const fichero = `${r.cn}-${enFichero(r.lote!)}`;
      if (req.body.uso === 'lista')
        return enviarFichero(
          reply,
          `avisar-${fichero}.xlsx`,
          XLSX,
          await aXlsx([tablaAvisar(r.movimientos, personas.destinatarios)]),
        );
      if (req.body.uso === 'informe')
        return enviarFichero(
          reply,
          `trazabilidad-${fichero}-destinatarios.xlsx`,
          XLSX,
          await aXlsx(tablasTrazabilidad(r, personas.destinatarios)),
        );
      return personas;
    },
  );

  app.get(
    '/api/trazabilidad/destinatarios/consultas',
    {
      preHandler: requiereRol('admin', 'veterinaria_responsable'),
      schema: {
        tags: ['trazabilidad'],
        summary: 'Quién ha visto personas destinatarias o ha borrado un contacto, y cuándo',
        querystring: PeriodoConsultasDni,
        response: { 200: ConsultasDestinatariosResponse },
      },
    },
    async (req) => ({ consultas: await svc.consultas(req.query.desde, req.query.hasta) }),
  );
}
