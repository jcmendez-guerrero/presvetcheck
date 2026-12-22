import {
  BuscarTrazabilidadBody,
  RecorridoQuery,
  type BuscarTrazabilidadResponse,
  type Recorrido,
} from '@mmx/shared';
import { aXlsx, tablasTrazabilidad } from '@mmx/reports';
import type { AppDeps } from '../deps';
import { ROLES, requiereRol, usuario } from '../plugins/auth';
import { TrazabilidadService } from '../servicios/trazabilidad';
import { enviarFichero, type App } from './comun';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Trazabilidad de medicamentos por lote (specs/022). */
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
      },
    },
    async (req, reply): Promise<BuscarTrazabilidadResponse> => {
      reply.header('Cache-Control', 'no-store');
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
      },
    },
    async (req, reply): Promise<Recorrido> => {
      reply.header('Cache-Control', 'no-store');
      const r = await svc.recorrido(req.query, usuario(req).nombre);
      if (req.query.formato === 'json') return r;
      // El lote es texto libre y va en una cabecera.
      const nombre = `trazabilidad-${r.cn}${r.lote ? `-${r.lote.replace(/[^A-Za-z0-9-]/g, '_')}` : ''}.xlsx`;
      return enviarFichero(reply, nombre, XLSX, await aXlsx(tablasTrazabilidad(r)));
    },
  );
}
