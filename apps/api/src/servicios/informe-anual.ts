import { createHash } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { appendAudit, establecimiento, informeAnual, informeAnualPreparacion } from '@mmx/db';
import { calcularInformeAnual, hoy } from '@mmx/domain';
import { RegistrosService } from '@mmx/reports';
import {
  DomainError,
  diaMadrid,
  type AvisoInforme,
  type Establecimiento,
  type InformeAnual,
  type PrepararInformeBody,
} from '@mmx/shared';
import { listarMovimientos } from '@mmx/siweb';
import { ahoraDe, type AppDeps } from '../deps';
import type { ContextoPeticion } from './recetas';

/** Informe anual de existencias (specs/030). Se calcula al abrirlo; leerlo no guarda nada. */
export class InformeAnualService {
  private readonly reg: RegistrosService;
  constructor(private readonly d: AppDeps) {
    this.reg = new RegistrosService(d);
  }

  private anioActual(): number {
    return Number(hoy(this.d.clock).slice(0, 4));
  }

  private exigirAnio(anio: number): void {
    if (anio > this.anioActual()) throw new DomainError('VALIDACION', 'Ese año todavía no ha empezado');
  }

  async leer(anio: number): Promise<InformeAnual> {
    this.exigirAnio(anio);
    const [desde, hasta] = [`${anio}-01-01`, `${anio}-12-31`];
    const corte = this.d.config.ENTRY_CUTOVER_DATE;
    const [movimientos, registrosDesde, sinConfirmar, preps, definitivos, [est]] = await Promise.all([
      this.reg.movimientosInformeAnual(desde, hasta),
      this.reg.registrosDesde(),
      corte ? listarMovimientos(this.d.db, { corte, estado: 'sin_justificar', desde, hasta }) : [],
      this.d.db
        .select()
        .from(informeAnualPreparacion)
        .where(inArray(informeAnualPreparacion.anio, [anio, anio - 1])),
      this.d.db
        .select({ id: informeAnual.id })
        .from(informeAnual)
        .where(eq(informeAnual.anio, anio - 1))
        .limit(1),
      this.d.db.select().from(establecimiento),
    ]);
    const prep = preps.find((p) => p.anio === anio);
    const iniciales: InformeAnual['iniciales'] =
      prep?.iniciales == null
        ? { valor: 0, origen: 'primer_informe', motivo: null }
        : { valor: prep.iniciales, origen: 'manual', motivo: prep.inicialesMotivo };
    const calculado = calcularInformeAnual({ anio, iniciales: iniciales.valor, movimientos });
    const avisos: AvisoInforme[] = [];
    if (!registrosDesde || registrosDesde > desde)
      avisos.push({ codigo: 'REGISTROS_INCOMPLETOS', ...(registrosDesde ? { fecha: registrosDesde } : {}) });
    if (sinConfirmar.length)
      avisos.push({ codigo: 'MOVIMIENTOS_SIN_CONFIRMAR', cantidad: sinConfirmar.length });
    if (!corte || corte > desde)
      avisos.push({ codigo: 'MOVIMIENTOS_NO_LEIDOS', ...(corte ? { fecha: corte } : {}) });
    if (preps.some((p) => p.anio === anio - 1) && !definitivos.length)
      avisos.push({ codigo: 'ANIO_ANTERIOR_SIN_CERRAR' });
    const calculo = { ...calculado, avisos: [...avisos, ...calculado.avisos] };
    const datos: InformeAnual['establecimiento'] = est
      ? { nombre: est.nombre, nif: est.nif, direccion: est.direccion, poblacion: est.poblacion }
      : null;
    const anioTerminado = anio < this.anioActual();
    const explicacion = prep?.explicacion ?? null;
    return {
      anio,
      anioTerminado,
      establecimiento: datos,
      calculo,
      iniciales,
      // La confirmación por lote (historia 2) y las versiones definitivas (historia 3) aún no se pueden crear.
      confirmacion: {
        listaEstado: 'sin_lista',
        listaAt: null,
        listaOmitidos: 0,
        total: 0,
        confirmadas: 0,
        porRevisar: 0,
        terminadaAt: null,
        existencias: null,
      },
      diferencia: null,
      explicacion,
      explicacionPropuesta: null,
      movimientosSinConfirmar: sinConfirmar.map((m) => ({
        id: m.id,
        fecha: diaMadrid(m.fecha),
        nombre: m.nombre,
        cn: m.cn,
        lote: m.lote,
        unidades: m.unidades,
      })),
      faltaParaDefinitivo: [
        ...(anioTerminado ? [] : (['ANIO_SIN_TERMINAR'] as const)),
        ...(datos ? [] : (['ESTABLECIMIENTO'] as const)),
        'CONFIRMACION',
      ],
      huella: createHash('sha256')
        .update(JSON.stringify([anio, datos, calculo, iniciales, explicacion]))
        .digest('hex'),
      versiones: [],
      cambiosDesdeDefinitivo: null,
      siguienteDefinitivo: false,
    };
  }

  async preparar(anio: number, b: PrepararInformeBody, c: ContextoPeticion): Promise<InformeAnual> {
    this.exigirAnio(anio);
    await this.d.db.transaction(async (tx) => {
      await tx.insert(informeAnualPreparacion).values({ anio }).onConflictDoNothing();
      const [antes] = await tx
        .select()
        .from(informeAnualPreparacion)
        .where(eq(informeAnualPreparacion.anio, anio))
        .for('update');
      await tx.update(informeAnualPreparacion).set(b).where(eq(informeAnualPreparacion.anio, anio));
      if (b.iniciales !== undefined)
        await appendAudit(tx, {
          actor: c.usuario.id,
          accion: 'informe_anual_iniciales',
          entidad: 'informe_anual',
          entidadId: String(anio),
          antes: { iniciales: antes!.iniciales },
          despues: { iniciales: b.iniciales, motivo: b.inicialesMotivo ?? null },
          ip: c.ip,
          userAgent: c.userAgent,
          at: ahoraDe(this.d),
        });
    });
    return this.leer(anio);
  }

  /** El NIF puede ser un DNI: la auditoría solo dice qué campos cambian. */
  async guardarEstablecimiento(b: Establecimiento, c: ContextoPeticion): Promise<void> {
    await this.d.db.transaction(async (tx) => {
      const [antes] = await tx.select().from(establecimiento).for('update');
      const campos = (Object.keys(b) as (keyof Establecimiento)[]).filter((k) => b[k] !== antes?.[k]);
      if (!campos.length) return;
      const datos = { ...b, actualizadoPor: c.usuario.id };
      await tx
        .insert(establecimiento)
        .values(datos)
        .onConflictDoUpdate({ target: establecimiento.id, set: { ...datos, updatedAt: ahoraDe(this.d) } });
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'establecimiento_modificar',
        entidad: 'establecimiento',
        despues: { campos },
        ip: c.ip,
        userAgent: c.userAgent,
        at: ahoraDe(this.d),
      });
    });
  }
}
