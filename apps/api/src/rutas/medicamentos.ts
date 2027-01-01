import { z } from 'zod';
import { parseGs1, bytesLegibles } from '@mmx/gs1';
import {
  evaluarEquivalencia,
  proponerLotes,
  simularEquivalencia,
  validarVentaSinReceta,
  type NombresEquivalencia,
} from '@mmx/domain';
import {
  BuscarMedicamentosRespuesta,
  DomainError,
  EquivalentesRespuesta,
  FefoRespuesta,
  MedicamentoRespuesta,
  PeticionCompararMedicamentos,
  RespuestaCompararMedicamentos,
  ResumenPresentacionRespuesta,
  ScanRespuesta,
  VentaComprobarRespuesta,
  type Canal,
} from '@mmx/shared';
import { eq } from 'drizzle-orm';
import { gtinCn } from '@mmx/db';
import { hoyDe, politica, type AppDeps } from '../deps';
import { ROLES, requiereRol } from '../plugins/auth';
import { BuscarQuery, FefoQuery, ScanDto } from '../schemas';
import { MedicamentosService } from '../servicios/medicamentos';
import type { App } from './comun';

export async function rutasMedicamentos(app: App, d: AppDeps) {
  const med = new MedicamentosService(d);
  const pre = requiereRol(...ROLES.operativa, 'admin');

  app.get(
    '/api/medicamentos/buscar',
    {
      preHandler: pre,
      schema: {
        tags: ['medicamentos'],
        summary: 'Candidatos desde la caché (trigramas)',
        querystring: BuscarQuery,
        response: { 200: BuscarMedicamentosRespuesta },
      },
    },
    async (req) =>
      d.cimavet.buscar(req.query.q, {
        especieIds: req.query.especie ? (await med.especies()).equivalentes(req.query.especie) : null,
        formaId: req.query.forma ?? null,
      }),
  );

  app.get(
    '/api/medicamentos/presentaciones/:cn/resumen',
    {
      preHandler: pre,
      schema: {
        tags: ['medicamentos'],
        summary: 'Nombre, forma, principios activos y concentración de una presentación',
        params: z.object({ cn: z.string().regex(/^\d{6}$/) }),
        querystring: z.object({ especie: z.coerce.number().int().optional() }),
        response: { 200: ResumenPresentacionRespuesta },
      },
    },
    async (req) => {
      const r = await med.resumen(req.params.cn, req.query.especie ?? null);
      if (!r) throw new DomainError('NO_ENCONTRADO');
      return r;
    },
  );

  app.get(
    '/api/medicamentos/:nregistro',
    {
      preHandler: pre,
      schema: {
        tags: ['medicamentos'],
        summary: 'Ficha de un medicamento; con `vivo=1` la comprueba antes en CIMAVet',
        params: z.object({ nregistro: z.string().min(1) }),
        querystring: z.object({ vivo: z.enum(['0', '1']).default('0') }),
        response: { 200: MedicamentoRespuesta },
      },
    },
    async (req) => {
      const cacheDesde = req.query.vivo === '1' ? await med.verificar(req.params.nregistro) : null;
      const m = await med.info(req.params.nregistro);
      if (!m) throw new DomainError('NO_ENCONTRADO');
      return {
        ...m,
        presentaciones: await d.cimavet.presentacionesDe([m.nregistro]),
        cacheDesde,
        especies: await med.nombresEspecies(m.especieIds),
      };
    },
  );

  app.get(
    '/api/medicamentos/:nregistro/equivalentes',
    {
      preHandler: pre,
      schema: {
        tags: ['medicamentos'],
        summary: 'Medicamentos equivalentes para una especie e indicación',
        params: z.object({ nregistro: z.string().min(1) }),
        querystring: z.object({
          especie: z.coerce.number().int().optional(),
          indicacion: z.string().optional(),
          produccion: z.enum(['0', '1']).default('0'),
        }),
        response: { 200: EquivalentesRespuesta },
      },
    },
    async (req) => {
      const p = await med.info(req.params.nregistro);
      if (!p) throw new DomainError('NO_ENCONTRADO');
      const cands = await med.candidatos(p.nregistro, '');
      const especieId = req.query.especie ? (await med.especies()).canonica(req.query.especie) : null;
      const out = [];
      for (const c of cands.filter((x) => x.medicamento.nregistro !== p.nregistro)) {
        const e = evaluarEquivalencia(
          p,
          c.medicamento,
          {
            especieId,
            especieProduccion: req.query.produccion === '1',
            clase: 'ordinaria',
            indicacion: req.query.indicacion ?? null,
            viaPrescritaId: null,
            duracionDias: null,
          },
          d.rules.bundle.equivalencia,
        );
        const s = await d.stock.lotes(c.presentacion.cn, c.medicamento);
        out.push({
          cn: c.presentacion.cn,
          nombre: c.presentacion.nombre,
          labtitular: c.medicamento.labtitular,
          equivalencia: e,
          stock: s.estado === 'OK' ? s.lotes.reduce((a, l) => a + l.disponible, 0) : null,
        });
      }
      return out;
    },
  );

  app.get(
    '/api/stock/:cn/fefo',
    {
      preHandler: pre,
      schema: {
        tags: ['stock'],
        summary: 'Propuesta de lote(s) FEFO',
        params: z.object({ cn: z.string().regex(/^\d{6}$/) }),
        querystring: FefoQuery,
        response: { 200: FefoRespuesta },
      },
    },
    async (req) => {
      const pres = await med.presentacion(req.params.cn);
      const m = pres ? await med.info(pres.nregistro) : null;
      const s = await d.stock.lotes(req.params.cn, m ? { nombre: m.nombre, labtitular: m.labtitular } : null);
      if (s.estado !== 'OK') return { estado: s.estado, propuesta: null, fracciones: null };
      const f = await d.stock.fracciones(req.params.cn);
      const formatos = f.formatos.map(({ lotes, ...x }) => {
        const p = proponerLotes({ lotes, unidades: 1, hoy: hoyDe(d), duracionDias: null });
        return { ...x, disponible: p.disponibleTotal, primerLote: p.recomendado };
      });
      return {
        estado: s.estado,
        avisosStock: s.avisos,
        propuesta: proponerLotes({
          lotes: s.lotes,
          unidades: req.query.unidades,
          hoy: hoyDe(d),
          duracionDias: req.query.duracionDias ?? null,
        }),
        fracciones:
          formatos.length || (pres?.fraccionable && f.estado === 'NO_DISPONIBLE')
            ? { estado: f.estado, formatos }
            : null,
      };
    },
  );

  app.post(
    '/api/scan/parse',
    {
      preHandler: pre,
      schema: {
        tags: ['stock'],
        summary: 'Parsea un código GS1/EAN → GTIN, CN, lote, caducidad, serie',
        body: ScanDto,
        response: { 200: ScanRespuesta },
      },
    },
    async (req) => {
      const r = parseGs1(req.body.raw, { gsSubstitute: d.config.SCANNER_GS_SUBSTITUTE });
      let cn = r.ok ? r.cn : null;
      let origen: 'heuristica_gtin' | 'nhrn_712' | 'aprendido' | null = r.ok ? r.cnOrigen : null;
      if (r.ok && r.gtin) {
        const [aprendido] = await d.db.select().from(gtinCn).where(eq(gtinCn.gtin, r.gtin));
        if (aprendido) {
          cn = aprendido.cn;
          origen = 'aprendido';
        }
      }
      const pres = cn ? await med.presentacion(cn) : null;
      return {
        ...r,
        cn,
        cnOrigen: origen,
        cnEnCimavet: !!pres,
        presentacion: pres,
        bytes: bytesLegibles(req.body.raw),
      };
    },
  );

  app.get(
    '/api/venta/comprobar',
    {
      preHandler: requiereRol(...ROLES.operativa),
      schema: {
        tags: ['dispensaciones'],
        summary: 'Comprueba si un CN se puede vender sin receta',
        querystring: z.object({ cn: z.string().regex(/^\d{6}$/), canal: z.enum(['presencial', 'online']) }),
        response: { 200: VentaComprobarRespuesta },
        'x-errores': ['MEDICAMENTO_NO_EN_SISTEMA'],
      },
    },
    async (req) => {
      const pres = await med.presentacion(req.query.cn);
      const m = pres ? await med.info(pres.nregistro) : null;
      if (!pres || !m) throw new DomainError('MEDICAMENTO_NO_EN_SISTEMA');
      const incs = validarVentaSinReceta(req.query.canal as Canal, m, politica(d));
      const s = await d.stock.lotes(req.query.cn, m);
      return {
        presentacion: pres,
        medicamento: {
          nombre: m.nombre,
          receta: m.receta,
          psicotropo: m.psicotropo,
          especies: await med.nombresEspecies(m.especieIds),
        },
        incidencias: incs,
        permitido: !incs.some((i) => i.severidad !== 'AVISO'),
        stock: s.estado,
        propuesta:
          s.estado === 'OK'
            ? proponerLotes({ lotes: s.lotes, unidades: 1, hoy: hoyDe(d), duracionDias: null })
            : null,
      };
    },
  );

  app.post(
    '/api/medicamentos/comparar',
    {
      preHandler: pre,
      schema: {
        tags: ['medicamentos'],
        summary: 'Compara reglamentariamente dos medicamentos en el vademécum (FR-018)',
        body: PeticionCompararMedicamentos,
        response: { 200: RespuestaCompararMedicamentos },
      },
    },
    async (req) => {
      const { prescritoNregistro, candidatoNregistro, indicacion } = req.body;
      let p = await med.info(prescritoNregistro);
      if (!p) {
        const pres = await med.presentacion(prescritoNregistro);
        if (pres) p = await med.info(pres.nregistro);
      }
      let c = await med.info(candidatoNregistro);
      if (!c) {
        const pres = await med.presentacion(candidatoNregistro);
        if (pres) c = await med.info(pres.nregistro);
      }
      if (!p || !c) {
        throw new DomainError(
          'NO_ENCONTRADO',
          'Medicamento prescrito o candidato no encontrado en el catálogo',
        );
      }

      const especies = await med.especies();
      const especieId = especies.canonica(req.body.especieId);
      if (!especies.seOfrece(especieId))
        throw new DomainError('VALIDACION', 'La especie no está en la lista de CIMAVet');

      const esBloqueanteDuro =
        p.biologico ||
        p.inmunologico ||
        c.biologico ||
        c.inmunologico ||
        p.estado === 'revocado' ||
        p.estado === 'suspendido' ||
        c.estado === 'revocado' ||
        c.estado === 'suspendido' ||
        p.usoHumano ||
        c.usoHumano;

      const viasPrescritoIds = p.viaIds.map((v) => (v === 48 ? 54 : v));
      const viasCandidatoIds = c.viaIds.map((v) => (v === 48 ? 54 : v));

      let nombresEtiquetas: NombresEquivalencia | undefined;
      if (typeof d.cimavet?.nombresFicha === 'function') {
        try {
          const formasIds = [p.formaId, c.formaId].filter((x): x is number => typeof x === 'number');
          const viasIds = [...viasPrescritoIds, ...viasCandidatoIds];
          const especiesIds = [...p.especieIds, ...c.especieIds, especieId];
          const mapaNombres = await d.cimavet.nombresFicha({
            formas: formasIds,
            vias: viasIds,
            especies: especiesIds,
          });
          const resolverNombreVia = (v: number) => {
            const nom = mapaNombres.vias.get(v);
            if ((v === 54 || v === 48) && (!nom || /rectal/i.test(nom))) return 'VÍA ORAL';
            return nom;
          };
          nombresEtiquetas = {
            formaPrescrito: p.formaId !== null ? (mapaNombres.formas.get(p.formaId) ?? null) : null,
            formaCandidato: c.formaId !== null ? (mapaNombres.formas.get(c.formaId) ?? null) : null,
            viasPrescrito: viasPrescritoIds
              .map(resolverNombreVia)
              .filter((x): x is string => typeof x === 'string'),
            viasCandidato: viasCandidatoIds
              .map(resolverNombreVia)
              .filter((x): x is string => typeof x === 'string'),
            especiesPrescrito: p.especieIds
              .map((e) => mapaNombres.especies.get(e))
              .filter((x): x is string => typeof x === 'string'),
            especiesCandidato: c.especieIds
              .map((e) => mapaNombres.especies.get(e))
              .filter((x): x is string => typeof x === 'string'),
            especieContexto: mapaNombres.especies.get(especieId) ?? null,
          };
        } catch {
          // Degradación suave si no están disponibles las maestras
        }
      }

      const sim = simularEquivalencia({
        prescrito: { ...p, viaIds: viasPrescritoIds },
        candidato: { ...c, viaIds: viasCandidatoIds },
        contexto: {
          especieId,
          especieProduccion: false,
          clase: 'ordinaria',
          indicacion: indicacion ?? null,
          viaPrescritaId: null,
          duracionDias: null,
        },
        rules: d.rules.bundle,
        nombres: nombresEtiquetas,
      });

      const evidencias = sim.evidencias as RespuestaCompararMedicamentos['evidencias'];
      return {
        decision: sim.decision,
        motivos: sim.motivos.map((m) => m.mensaje ?? m.code),
        evidencias: { comparativa: evidencias.comparativa, indicacion: evidencias.indicacion },
        reglaVersion: sim.reglaVersion,
        esBloqueanteDuro: Boolean(esBloqueanteDuro),
      };
    },
  );
}
