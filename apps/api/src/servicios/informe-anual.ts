import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, lte } from 'drizzle-orm';
import {
  appendAudit,
  cimavetPresentacion,
  establecimiento,
  informeAnual,
  informeAnualLinea,
  informeAnualPreparacion,
  type Db,
  type Tx,
} from '@mmx/db';
import {
  ajusteCierre,
  calcularInformeAnual,
  estadoLinea,
  exigeMotivo,
  existenciasConfirmadas,
  explicacionPropuesta,
  hoy,
  referenciaCierre,
  saldoLote,
  taparDnis,
  type MovimientoInforme,
} from '@mmx/domain';
import { RegistrosService, textoSinDni } from '@mmx/reports';
import {
  CIFRAS_INFORME,
  DomainError,
  VersionInformeAnual,
  claveLote,
  diaMadrid,
  type AnadirLineaInformeBody,
  type AvisoInforme,
  type CalculoInformeAnual,
  type CifraInforme,
  type ConfirmarLineaInformeBody,
  type DefinitivoInformeBody,
  type Establecimiento,
  type InformeAnual,
  type LineaInforme,
  type PrepararInformeBody,
} from '@mmx/shared';
import { listarMovimientos, type LineaInventario } from '@mmx/siweb';
import { ahoraDe, type AppDeps } from '../deps';
import type { ContextoPeticion } from './recetas';

type Fila = typeof informeAnualLinea.$inferSelect;
type Preparacion = typeof informeAnualPreparacion.$inferSelect;

/** Una lectura que lleva más tiempo se da por perdida: la API pudo reiniciarse. */
const MAX_LECTURA_MS = 15 * 60_000;
/** Antes de cualquier registro. */
const PRIMER_DIA = '2000-01-01';

const claveMedLote = (cn: string, lote: string) => `${cn}|${claveLote(lote)}`;
const claveLinea = (producto: string, lote: string | null, caducidad: string | null) =>
  `${producto}|${claveLote(lote ?? '')}|${caducidad ?? ''}`;

/** Medicamento y lote con el que se buscan los movimientos de una línea; nulo si aún no se sabe. */
function loteDe(f: Pick<Fila, 'cn' | 'loteSiweb' | 'lote' | 'noEsMedicamento'>): string | null {
  const lote = f.loteSiweb ?? f.lote;
  return f.cn && lote && !f.noEsMedicamento ? claveMedLote(f.cn, lote) : null;
}

function porLote(movimientos: MovimientoInforme[]): Map<string, MovimientoInforme[]> {
  const grupos = new Map<string, MovimientoInforme[]>();
  for (const m of movimientos) {
    if (!m.cn || !m.lote?.trim()) continue;
    const clave = claveMedLote(m.cn, m.lote);
    const grupo = grupos.get(clave);
    if (grupo) grupo.push(m);
    else grupos.set(clave, [m]);
  }
  return grupos;
}

function avisoDe(l: LineaInventario): LineaInforme['aviso'] {
  if (!l.cn) return 'SIN_RELACIONAR';
  if (l.unidades === null) return 'ILIMITADO';
  if (l.unidades < 0) return 'NEGATIVO';
  if (!l.lote) return 'SIN_LOTE';
  return l.caducidad ? null : 'SIN_CADUCIDAD';
}

const aLinea = (f: Fila): LineaInforme => ({
  id: f.id,
  origen: f.origen as LineaInforme['origen'],
  cn: f.cn,
  nombre: f.nombre,
  loteSiweb: f.loteSiweb,
  caducidadSiweb: f.caducidadSiweb,
  unidadesSiweb: f.unidadesSiweb,
  aviso: f.aviso as LineaInforme['aviso'],
  saldoRegistro: f.saldoRegistro,
  saldoIncompleto: f.saldoIncompleto,
  ajusteLista: f.ajusteLista,
  lote: f.lote,
  caducidad: f.caducidad,
  unidades: f.unidades,
  noEsMedicamento: f.noEsMedicamento,
  ajuste: f.ajuste,
  unidadesCierre: f.unidadesCierre,
  motivo: f.motivo as LineaInforme['motivo'],
  nota: f.nota,
  confirmadaPor: f.confirmadaPor,
  confirmadaAt: f.confirmadaAt?.toISOString() ?? null,
  estado: estadoLinea({ ...f, confirmadaAt: f.confirmadaAt?.toISOString() ?? null }),
});

const cifra = (c: CalculoInformeAnual, clave: CifraInforme): number | null => {
  const [grupo, campo] = clave.split('.') as [keyof CalculoInformeAnual, string];
  return (c[grupo] as unknown as Record<string, number | null>)[campo] ?? null;
};

/**
 * Informe anual de existencias (specs/030). Las cifras se calculan al abrirlo; leerlo no guarda nada. Nada de aquí
 * escribe en los registros ni en Siweb360 (FR-032). Los DNI de los textos libres se tapan antes de guardarlos: la
 * versión definitiva no se puede corregir (specs/023, FR-012).
 */
export class InformeAnualService {
  private readonly reg: RegistrosService;
  constructor(private readonly d: AppDeps) {
    this.reg = new RegistrosService({ ...d, rules: d.rules.bundle });
  }

  /** El mismo servicio dentro de una transacción. */
  private en(tx: Tx): InformeAnualService {
    return new InformeAnualService({ ...this.d, db: tx as Db });
  }

  private anioActual(): number {
    return Number(hoy(this.d.clock).slice(0, 4));
  }

  private exigirAnio(anio: number): void {
    if (anio > this.anioActual()) throw new DomainError('VALIDACION', 'Ese año todavía no ha empezado');
  }

  /** Líneas en el orden en que se crearon: la primera de cada lote es la que lleva su saldo y su ajuste. */
  private filas(anio: number): Promise<Fila[]> {
    return this.d.db
      .select()
      .from(informeAnualLinea)
      .where(eq(informeAnualLinea.anio, anio))
      .orderBy(asc(informeAnualLinea.createdAt), asc(informeAnualLinea.clave));
  }

  async lineas(anio: number): Promise<LineaInforme[]> {
    this.exigirAnio(anio);
    return (await this.filas(anio))
      .map(aLinea)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || (a.lote ?? '').localeCompare(b.lote ?? ''));
  }

  async leer(anio: number): Promise<InformeAnual> {
    this.exigirAnio(anio);
    const { db } = this.d;
    const [desde, hasta] = [`${anio}-01-01`, `${anio}-12-31`];
    const corte = this.d.config.ENTRY_CUTOVER_DATE;
    const [movimientos, registrosDesde, sinConfirmar, preps, definitivos, [est], lineas] = await Promise.all([
      this.reg.movimientosInformeAnual(desde, hasta),
      this.reg.registrosDesde(),
      corte ? listarMovimientos(db, { corte, estado: 'sin_justificar', desde, hasta }) : [],
      db
        .select()
        .from(informeAnualPreparacion)
        .where(inArray(informeAnualPreparacion.anio, [anio, anio - 1])),
      db
        .select()
        .from(informeAnual)
        .where(lte(informeAnual.anio, anio + 1))
        .orderBy(desc(informeAnual.anio), desc(informeAnual.version)),
      db.select().from(establecimiento),
      this.lineas(anio),
    ]);
    const prep = preps.find((p) => p.anio === anio);
    const versiones = definitivos.filter((v) => v.anio === anio);
    const iniciales = this.iniciales(
      prep,
      definitivos.find((v) => v.anio < anio),
      anio,
    );
    const calculado = calcularInformeAnual({ anio, iniciales: iniciales.valor, movimientos });
    const avisos: AvisoInforme[] = [];
    if (!registrosDesde || registrosDesde > desde)
      avisos.push({ codigo: 'REGISTROS_INCOMPLETOS', ...(registrosDesde ? { fecha: registrosDesde } : {}) });
    if (sinConfirmar.length)
      avisos.push({ codigo: 'MOVIMIENTOS_SIN_CONFIRMAR', cantidad: sinConfirmar.length });
    if (!corte || corte > desde)
      avisos.push({ codigo: 'MOVIMIENTOS_NO_LEIDOS', ...(corte ? { fecha: corte } : {}) });
    if (preps.some((p) => p.anio === anio - 1) && !definitivos.some((v) => v.anio === anio - 1))
      avisos.push({ codigo: 'ANIO_ANTERIOR_SIN_CERRAR' });
    const calculo = { ...calculado, avisos: [...avisos, ...calculado.avisos] };
    const datos: InformeAnual['establecimiento'] = est
      ? { nombre: est.nombre, nif: est.nif, direccion: est.direccion, poblacion: est.poblacion }
      : null;
    const anioTerminado = anio < this.anioActual();
    const explicacion = prep?.explicacion ?? null;
    const existencias = prep?.terminadaAt ? existenciasConfirmadas(lineas) : null;
    const { total } = calculo.balance;
    const diferencia = existencias === null || total === null ? null : existencias - total;
    const ultima = versiones[0];
    return {
      anio,
      anioTerminado,
      establecimiento: datos,
      calculo,
      iniciales,
      confirmacion: {
        listaEstado: this.estadoLista(prep),
        listaAt: prep?.listaAt?.toISOString() ?? null,
        listaOmitidos: prep?.listaOmitidos ?? 0,
        total: lineas.length,
        confirmadas: lineas.filter((l) => l.estado === 'confirmada').length,
        porRevisar: lineas.filter((l) => l.estado === 'por_revisar').length,
        terminadaAt: prep?.terminadaAt?.toISOString() ?? null,
        existencias,
      },
      diferencia,
      explicacion,
      explicacionPropuesta: explicacionPropuesta(diferencia, lineas),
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
        ...(iniciales.valor === null ? (['INICIALES'] as const) : []),
        ...(existencias === null ? (['CONFIRMACION'] as const) : []),
        ...(diferencia && (!explicacion || prep?.explicacionDiferencia !== diferencia)
          ? (['EXPLICACION'] as const)
          : []),
      ],
      // Con la última versión dentro, repetir la petición no crea una corrección sin querer.
      huella: createHash('sha256')
        .update(
          JSON.stringify([
            anio,
            datos,
            calculo,
            iniciales,
            explicacion,
            existencias,
            lineas,
            ultima?.version,
          ]),
        )
        .digest('hex'),
      versiones: versiones.map((v) => ({
        version: v.version,
        creadoAt: v.creadoAt.toISOString(),
        creadoPor: v.creadoPor,
        motivoCorreccion: v.motivoCorreccion,
      })),
      // Desde el quinto año, la retención puede haber borrado registros: ya no se puede comparar (R9).
      cambiosDesdeDefinitivo:
        ultima && this.anioActual() < anio + 5
          ? (Object.keys(CIFRAS_INFORME) as CifraInforme[])
              .map((clave) => ({
                cifra: clave,
                guardada: cifra((ultima.datos as VersionInformeAnual).calculo, clave),
                actual: cifra(calculo, clave),
              }))
              .filter((c) => c.guardada !== c.actual)
          : null,
      siguienteDefinitivo: definitivos.some((v) => v.anio === anio + 1),
    };
  }

  /** R10: lo escrito a mano, lo confirmado el año anterior o 0 si nunca se ha cerrado un informe. */
  private iniciales(
    prep: Preparacion | undefined,
    anterior: typeof informeAnual.$inferSelect | undefined,
    anio: number,
  ): InformeAnual['iniciales'] {
    if (prep?.iniciales != null)
      return { valor: prep.iniciales, origen: 'manual', motivo: prep.inicialesMotivo };
    if (!anterior) return { valor: 0, origen: 'primer_informe', motivo: null };
    return anterior.anio === anio - 1
      ? { valor: anterior.existencias, origen: 'anio_anterior', motivo: null }
      : { valor: null, origen: 'falta', motivo: null };
  }

  private estadoLista(p: Preparacion | undefined): InformeAnual['confirmacion']['listaEstado'] {
    if (!p) return 'sin_lista';
    const lleva = ahoraDe(this.d).getTime() - (p.listaIniciadaAt?.getTime() ?? 0);
    return p.listaEstado === 'leyendo' && lleva > MAX_LECTURA_MS
      ? 'error'
      : (p.listaEstado as InformeAnual['confirmacion']['listaEstado']);
  }

  /** Preparación del año, bloqueada: los cambios de un mismo año van de uno en uno. */
  private async bloquear(tx: Tx, anio: number): Promise<Preparacion> {
    this.exigirAnio(anio);
    await tx.insert(informeAnualPreparacion).values({ anio }).onConflictDoNothing();
    const [prep] = await tx
      .select()
      .from(informeAnualPreparacion)
      .where(eq(informeAnualPreparacion.anio, anio))
      .for('update');
    return prep!;
  }

  private async bloquearAbierta(tx: Tx, anio: number): Promise<Preparacion> {
    const prep = await this.bloquear(tx, anio);
    if (prep.terminadaAt) throw new DomainError('INFORME_CONFIRMACION_TERMINADA');
    return prep;
  }

  private auditar(
    tx: Tx,
    c: ContextoPeticion,
    accion: string,
    anio: number,
    antes: unknown,
    despues: unknown,
  ) {
    return appendAudit(tx, {
      actor: c.usuario.id,
      accion,
      entidad: 'informe_anual',
      entidadId: String(anio),
      ...(antes ? { antes } : {}),
      despues,
      ip: c.ip,
      userAgent: c.userAgent,
      at: ahoraDe(this.d),
    });
  }

  // ── Lista de Siweb360 ──────────────────────────────────────────────────────

  /** Empieza a leer el inventario en segundo plano (R7). Si ya se está leyendo, no empieza otra vez. */
  async traerLista(anio: number, alFallar: (e: Error) => void): Promise<void> {
    const inicio = await this.d.db.transaction(async (tx) => {
      const prep = await this.bloquearAbierta(tx, anio);
      if (this.estadoLista(prep) === 'leyendo') return null;
      const ahora = ahoraDe(this.d);
      await tx
        .update(informeAnualPreparacion)
        .set({ listaEstado: 'leyendo', listaIniciadaAt: ahora })
        .where(eq(informeAnualPreparacion.anio, anio));
      return ahora;
    });
    if (!inicio) return;
    void this.leerLista(anio, inicio)
      .catch(async (e: Error) => {
        alFallar(e);
        await this.d.db
          .update(informeAnualPreparacion)
          .set({ listaEstado: 'error' })
          .where(
            and(
              eq(informeAnualPreparacion.anio, anio),
              eq(informeAnualPreparacion.listaEstado, 'leyendo'),
              eq(informeAnualPreparacion.listaIniciadaAt, inicio),
            ),
          );
      })
      // Sin base de datos no se puede anotar el fallo: a los 15 minutos la lectura se da por perdida.
      .catch(alFallar);
  }

  private async leerLista(anio: number, inicio: Date): Promise<void> {
    const inventario = await this.d.inventario();
    await this.d.db.transaction(async (tx) => {
      const prep = await this.bloquear(tx, anio);
      // Otra lectura la dio por perdida y ya la ha sustituido.
      if (prep.listaEstado !== 'leyendo' || prep.listaIniciadaAt?.getTime() !== inicio.getTime()) return;
      await this.en(tx).guardarLista(anio, inventario.lineas);
      await tx
        .update(informeAnualPreparacion)
        // La hora del comienzo: lo leído puede ser de entonces.
        .set({ listaEstado: 'completa', listaAt: inicio, listaOmitidos: inventario.omitidos })
        .where(eq(informeAnualPreparacion.anio, anio));
    });
  }

  /** Actualiza lo leído de cada línea. Lo confirmado por una persona no se toca nunca. */
  private async guardarLista(anio: number, inventario: LineaInventario[]): Promise<void> {
    const { db } = this.d;
    const grupos = porLote(await this.reg.movimientosInformeAnual(PRIMER_DIA, hoy(this.d.clock)));
    const existentes = await this.filas(anio);

    // Dos productos de Siweb360 con el mismo medicamento, lote y caducidad son una sola línea.
    const leidas = new Map<string, LineaInventario>();
    for (const l of inventario) {
      const clave = claveLinea(l.cn ?? `v${l.variantId}`, l.lote, l.caducidad);
      const previa = leidas.get(clave);
      leidas.set(
        clave,
        previa
          ? {
              ...previa,
              unidades: previa.unidades === null || l.unidades === null ? null : previa.unidades + l.unidades,
            }
          : l,
      );
    }
    const nombres = await this.nombres([
      ...[...leidas.values()].map((l) => l.cn),
      ...existentes.map((f) => f.cn),
      ...[...grupos.keys()].map((k) => k.split('|')[0]!),
    ]);
    const porClave = new Map(existentes.map((f) => [f.clave, f]));
    const vistas = new Set<string>();
    const nuevas: (typeof informeAnualLinea.$inferInsert)[] = [];
    for (const [clave, l] of leidas) {
      // Un producto que se ha relacionado desde la última lista sigue siendo la misma línea.
      const previa = porClave.get(clave) ?? porClave.get(claveLinea(`v${l.variantId}`, l.lote, l.caducidad));
      const cn = l.cn ?? previa?.cn ?? null;
      const datos = {
        clave,
        variantId: l.variantId,
        cn,
        nombre: (cn && nombres.get(cn)) || l.nombre || `Producto ${l.variantId}`,
        loteSiweb: l.lote,
        caducidadSiweb: l.caducidad,
        unidadesSiweb: l.unidades,
        aviso: avisoDe(l),
      };
      if (previa) {
        vistas.add(previa.id);
        await db
          .update(informeAnualLinea)
          .set({ ...datos, origen: previa.origen === 'manual' ? 'manual' : 'siweb' })
          .where(eq(informeAnualLinea.id, previa.id));
      } else nuevas.push({ ...datos, anio, origen: 'siweb' });
    }

    // Lotes que según los registros quedan, o quedaban el 31 de diciembre, y que Siweb360 no tiene.
    const cubiertos = new Set(
      [
        ...[...leidas.values()].map((l) => (l.cn && l.lote ? claveMedLote(l.cn, l.lote) : null)),
        ...existentes
          .filter((f) => f.confirmadaAt)
          .flatMap((f) => [loteDe(f), f.cn && f.lote ? claveMedLote(f.cn, f.lote) : null]),
      ].filter(Boolean),
    );
    for (const [clave, movimientos] of grupos) {
      if (cubiertos.has(clave)) continue;
      if (saldoLote(movimientos).saldo <= 0 && !ajusteCierre(anio, movimientos)) continue;
      const { cn, lote } = movimientos[0]!;
      const caducidad = movimientos.find((m) => m.caducidad)?.caducidad ?? null;
      const datos = {
        clave: claveLinea(cn!, lote, caducidad),
        variantId: null,
        cn,
        nombre: nombres.get(cn!) ?? `Código nacional ${cn}`,
        loteSiweb: null,
        caducidadSiweb: null,
        unidadesSiweb: 0,
        aviso: null,
        lote: lote!.trim(),
        caducidad,
        origen: 'registro',
      };
      const previa = porClave.get(datos.clave);
      if (previa) {
        vistas.add(previa.id);
        await db.update(informeAnualLinea).set(datos).where(eq(informeAnualLinea.id, previa.id));
      } else nuevas.push({ ...datos, anio });
    }

    for (const f of existentes) {
      if (vistas.has(f.id)) continue;
      await (
        f.confirmadaAt
          ? db.update(informeAnualLinea).set({ unidadesSiweb: 0, aviso: null })
          : db.delete(informeAnualLinea)
      ).where(eq(informeAnualLinea.id, f.id));
    }
    if (nuevas.length) await db.insert(informeAnualLinea).values(nuevas);

    // Saldo y ajuste de cada lote, en una sola línea aunque salga con dos caducidades.
    const contados = new Set<string>();
    for (const f of await this.filas(anio)) {
      const clave = loteDe(f);
      const movimientos = clave && !contados.has(clave) ? (grupos.get(clave) ?? []) : null;
      if (clave) contados.add(clave);
      const { saldo, incompleto } = saldoLote(movimientos ?? []);
      await db
        .update(informeAnualLinea)
        .set({
          saldoRegistro: movimientos?.length ? saldo : null,
          saldoIncompleto: Boolean(movimientos?.length) && incompleto,
          ajusteLista: ajusteCierre(anio, movimientos ?? []),
        })
        .where(eq(informeAnualLinea.id, f.id));
    }
  }

  private async nombres(cns: (string | null)[]): Promise<Map<string, string>> {
    const unicos = [...new Set(cns.filter((x): x is string => x !== null))];
    if (!unicos.length) return new Map();
    const filas = await this.d.db
      .select({ cn: cimavetPresentacion.cn, nombre: cimavetPresentacion.nombre })
      .from(cimavetPresentacion)
      .where(inArray(cimavetPresentacion.cn, unicos));
    return new Map(filas.map((f) => [f.cn, f.nombre]));
  }

  private async nombreMedicamento(cn: string): Promise<string> {
    const nombre = (await this.nombres([cn])).get(cn);
    if (!nombre)
      throw new DomainError('VALIDACION', 'Ese código nacional no es de un medicamento veterinario');
    return nombre;
  }

  // ── Confirmación por lote ──────────────────────────────────────────────────

  /**
   * Ajuste al 31 de diciembre de lo contado en una línea: los movimientos de su lote y, si se corrige, los del corregido,
   * salvo los que ya cuentan en otra línea.
   */
  private async ajusteDe(anio: number, linea: Fila | null, cn: string, lote: string, otras: Fila[]) {
    const grupos = porLote(
      await this.reg.movimientosInformeAnual(PRIMER_DIA, hoy(this.d.clock), { cns: [cn] }),
    );
    const claves = new Set([claveMedLote(cn, lote)]);
    if (linea?.loteSiweb) claves.add(claveMedLote(cn, linea.loteSiweb));
    const propia = linea && loteDe({ ...linea, cn, noEsMedicamento: false });
    const antes = (o: Fila) =>
      !linea ||
      o.createdAt < linea.createdAt ||
      (o.createdAt.getTime() === linea.createdAt.getTime() && o.clave < linea.clave);
    const libre = (clave: string) =>
      !otras.some(
        (o) =>
          (loteDe(o) === clave && (clave !== propia || antes(o))) ||
          (clave !== propia &&
            o.confirmadaAt &&
            !o.noEsMedicamento &&
            o.cn &&
            o.lote &&
            claveMedLote(o.cn, o.lote) === clave),
      );
    return [...claves].filter(libre).reduce((n, clave) => n + ajusteCierre(anio, grupos.get(clave) ?? []), 0);
  }

  async confirmar(
    anio: number,
    id: string,
    b: ConfirmarLineaInformeBody,
    c: ContextoPeticion,
  ): Promise<LineaInforme> {
    return this.d.db.transaction(async (tx) => {
      await this.bloquearAbierta(tx, anio);
      const svc = this.en(tx);
      const filas = await svc.filas(anio);
      const fila = filas.find((f) => f.id === id);
      if (!fila) throw new DomainError('NO_ENCONTRADO', 'Ese lote ya no está en la lista');
      const quien = {
        confirmadaPor: c.usuario.id,
        confirmadaAt: ahoraDe(this.d),
        updatedAt: ahoraDe(this.d),
      };
      const guardar = async (datos: Partial<Fila>) => {
        const [r] = await tx
          .update(informeAnualLinea)
          .set({ ...datos, ...quien })
          .where(eq(informeAnualLinea.id, id))
          .returning();
        return aLinea(r!);
      };
      if ('noEsMedicamento' in b) {
        if (fila.aviso !== 'SIN_RELACIONAR')
          throw new DomainError('VALIDACION', 'Este lote consta en la app como medicamento');
        return guardar({
          cn: null,
          noEsMedicamento: true,
          lote: null,
          caducidad: null,
          unidades: null,
          ajuste: null,
          unidadesCierre: null,
          referenciaConfirmada: null,
          motivo: null,
          nota: null,
        });
      }

      const sinRelacionar = fila.aviso === 'SIN_RELACIONAR';
      const cn = sinRelacionar ? (b.cn ?? fila.cn) : fila.cn;
      if (!cn) throw new DomainError('VALIDACION', 'Escribe el código nacional del medicamento');
      if (b.cn && b.cn !== cn)
        throw new DomainError('VALIDACION', 'El código nacional de este lote no se puede cambiar');
      if (fila.origen === 'registro' && claveLote(fila.lote ?? '') !== claveLote(b.lote))
        throw new DomainError(
          'VALIDACION',
          'El lote sale de los registros. Si hay otro, añádelo como lote que falta',
        );
      const nombre = cn === fila.cn ? fila.nombre : await svc.nombreMedicamento(cn);

      // Si los registros ya tenían este lote en otra línea sin confirmar, era el mismo.
      const claves = [b.lote, fila.loteSiweb ?? b.lote].map((l) => claveMedLote(cn, l));
      const repetidas = filas.filter(
        (o) => o.id !== id && o.origen === 'registro' && !o.confirmadaAt && claves.includes(loteDe(o) ?? ''),
      );
      if (repetidas.length)
        await tx.delete(informeAnualLinea).where(
          inArray(
            informeAnualLinea.id,
            repetidas.map((o) => o.id),
          ),
        );
      const otras = filas.filter((o) => o.id !== id && !repetidas.includes(o));
      const ajuste = await svc.ajusteDe(anio, fila, cn, b.lote, otras);
      // Hasta ahora no se sabía de qué lote era lo leído.
      const ajusteLista = cn !== fila.cn || !loteDe(fila) ? ajuste : fila.ajusteLista;
      const datos = { ...fila, ...b, origen: fila.origen as LineaInforme['origen'], ajuste, ajusteLista };
      const justificar = exigeMotivo(datos);
      if (justificar && (!b.motivo || (b.motivo === 'OTRO' && !b.nota)))
        throw new DomainError('INFORME_JUSTIFICACION_OBLIGATORIA');
      // Así, si más tarde aparece en Siweb360, es la misma línea.
      const clave = claveLinea(cn, b.lote, b.caducidad);
      const cambiaClave = fila.loteSiweb === null && !fila.variantId && !otras.some((o) => o.clave === clave);
      return guardar({
        ...(cambiaClave ? { clave } : {}),
        cn,
        nombre,
        noEsMedicamento: false,
        lote: b.lote,
        caducidad: b.caducidad,
        unidades: b.unidades,
        ajuste,
        ajusteLista,
        unidadesCierre: b.unidades + ajuste,
        referenciaConfirmada: referenciaCierre({ unidadesSiweb: fila.unidadesSiweb, ajusteLista }),
        motivo: justificar ? b.motivo! : null,
        nota: justificar ? textoSinDni(b.nota || null) : null,
      });
    });
  }

  async anadir(anio: number, b: AnadirLineaInformeBody, c: ContextoPeticion): Promise<LineaInforme> {
    return this.d.db.transaction(async (tx) => {
      await this.bloquearAbierta(tx, anio);
      if (b.motivo === 'OTRO' && !b.nota) throw new DomainError('INFORME_JUSTIFICACION_OBLIGATORIA');
      const svc = this.en(tx);
      const nombre = await svc.nombreMedicamento(b.cn);
      const filas = await svc.filas(anio);
      const mismo = claveMedLote(b.cn, b.lote);
      const clave = claveLinea(b.cn, b.lote, b.caducidad);
      if (
        filas.some(
          (f) =>
            f.clave === clave ||
            (loteDe(f) === mismo &&
              (f.origen === 'registro' || (f.caducidadSiweb ?? b.caducidad) === b.caducidad)),
        )
      )
        throw new DomainError('CONFLICTO', 'Ese lote ya está en la lista: confírmalo allí');
      const ajuste = await svc.ajusteDe(anio, null, b.cn, b.lote, filas);
      const ahora = ahoraDe(this.d);
      const [r] = await tx
        .insert(informeAnualLinea)
        .values({
          anio,
          clave,
          origen: 'manual',
          cn: b.cn,
          nombre,
          unidadesSiweb: 0,
          ajusteLista: ajuste,
          lote: b.lote,
          caducidad: b.caducidad,
          unidades: b.unidades,
          ajuste,
          unidadesCierre: b.unidades + ajuste,
          referenciaConfirmada: ajuste,
          motivo: b.motivo,
          nota: textoSinDni(b.nota || null),
          confirmadaPor: c.usuario.id,
          confirmadaAt: ahora,
        })
        .returning();
      return aLinea(r!);
    });
  }

  async quitar(anio: number, id: string): Promise<void> {
    await this.d.db.transaction(async (tx) => {
      await this.bloquearAbierta(tx, anio);
      const [f] = await tx
        .select()
        .from(informeAnualLinea)
        .where(and(eq(informeAnualLinea.anio, anio), eq(informeAnualLinea.id, id)));
      if (!f) throw new DomainError('NO_ENCONTRADO', 'Ese lote ya no está en la lista');
      if (f.origen !== 'manual' || f.unidadesSiweb)
        throw new DomainError('CONFLICTO', 'Solo se quitan los lotes añadidos a mano que Siweb360 no tiene');
      await tx.delete(informeAnualLinea).where(eq(informeAnualLinea.id, id));
    });
  }

  async terminar(anio: number, c: ContextoPeticion): Promise<InformeAnual> {
    return this.d.db.transaction(async (tx) => {
      const prep = await this.bloquearAbierta(tx, anio);
      if (anio >= this.anioActual()) throw new DomainError('INFORME_ANIO_SIN_TERMINAR');
      if (prep.listaEstado !== 'completa' || !prep.listaAt || diaMadrid(prep.listaAt) <= `${anio}-12-31`)
        throw new DomainError('INFORME_LISTA_SIN_ACTUALIZAR');
      const svc = this.en(tx);
      const lineas = await svc.lineas(anio);
      const faltan = lineas.filter((l) => l.estado !== 'confirmada').map((l) => l.id);
      if (faltan.length) throw new DomainError('INFORME_LINEAS_SIN_CONFIRMAR', undefined, { lineas: faltan });
      await tx
        .update(informeAnualPreparacion)
        .set({ terminadaAt: ahoraDe(this.d), terminadaPor: c.usuario.id })
        .where(eq(informeAnualPreparacion.anio, anio));
      await this.auditar(tx, c, 'informe_anual_terminar', anio, null, {
        lineas: lineas.length,
        existencias: existenciasConfirmadas(lineas),
      });
      return svc.leer(anio);
    });
  }

  async reabrir(anio: number, motivo: string, c: ContextoPeticion): Promise<InformeAnual> {
    return this.d.db.transaction(async (tx) => {
      const prep = await this.bloquear(tx, anio);
      if (!prep.terminadaAt) throw new DomainError('CONFLICTO', 'La confirmación ya está abierta');
      await tx
        .update(informeAnualPreparacion)
        .set({ terminadaAt: null, terminadaPor: null })
        .where(eq(informeAnualPreparacion.anio, anio));
      await this.auditar(tx, c, 'informe_anual_reabrir', anio, null, { motivo });
      return this.en(tx).leer(anio);
    });
  }

  // ── Versiones definitivas ──────────────────────────────────────────────────

  /** Guarda la copia que se firma. Una corrección es otra versión: nada se cambia (ADR-23). */
  async darPorDefinitivo(
    anio: number,
    b: DefinitivoInformeBody,
    c: ContextoPeticion,
  ): Promise<{ version: number }> {
    return this.d.db.transaction(async (tx) => {
      await this.bloquear(tx, anio);
      const svc = this.en(tx);
      const i = await svc.leer(anio);
      if (i.faltaParaDefinitivo.length)
        throw new DomainError('INFORME_INCOMPLETO', undefined, { falta: i.faltaParaDefinitivo });
      if (i.huella !== b.huella) throw new DomainError('INFORME_CIFRAS_CAMBIADAS');
      const version = (i.versiones[0]?.version ?? 0) + 1;
      if (version > 1 && !b.motivoCorreccion) throw new DomainError('INFORME_MOTIVO_CORRECCION');
      const motivoCorreccion = version > 1 ? taparDnis(b.motivoCorreccion!) : null;
      const existencias = i.confirmacion.existencias!;
      await tx.insert(informeAnual).values({
        anio,
        version,
        motivoCorreccion,
        criterios: i.calculo.criterios,
        existencias,
        datos: {
          anio,
          establecimiento: i.establecimiento,
          calculo: i.calculo,
          existencias,
          diferencia: i.diferencia,
          // Sin diferencias no se imprime ninguna explicación.
          explicacion: i.diferencia ? i.explicacion : null,
          lineas: await svc.lineas(anio),
        },
        creadoPor: c.usuario.id,
        creadoAt: ahoraDe(this.d),
      });
      await this.auditar(tx, c, 'informe_anual_definitivo', anio, null, {
        version,
        balance: i.calculo.balance,
        noConformes: i.calculo.noConformes,
        existencias,
        diferencia: i.diferencia,
        motivoCorreccion,
      });
      return { version };
    });
  }

  /** Solo la copia guardada: no recalcula nada (FR-027). */
  async version(anio: number, version: number): Promise<VersionInformeAnual> {
    this.exigirAnio(anio);
    const [v] = await this.d.db
      .select()
      .from(informeAnual)
      .where(and(eq(informeAnual.anio, anio), eq(informeAnual.version, version)));
    if (!v) throw new DomainError('NO_ENCONTRADO', 'No existe esa versión del informe');
    return VersionInformeAnual.parse({
      ...(v.datos as object),
      version: v.version,
      creadoAt: v.creadoAt.toISOString(),
      creadoPor: v.creadoPor,
      motivoCorreccion: v.motivoCorreccion,
    });
  }

  async preparar(anio: number, b: PrepararInformeBody, c: ContextoPeticion): Promise<InformeAnual> {
    await this.d.db.transaction(async (tx) => {
      const antes = await this.bloquear(tx, anio);
      await tx
        .update(informeAnualPreparacion)
        .set({
          ...b,
          ...(b.explicacion ? { explicacion: taparDnis(b.explicacion) } : {}),
          ...(b.inicialesMotivo ? { inicialesMotivo: taparDnis(b.inicialesMotivo) } : {}),
        })
        .where(eq(informeAnualPreparacion.anio, anio));
      if (b.iniciales !== undefined)
        await this.auditar(
          tx,
          c,
          'informe_anual_iniciales',
          anio,
          { iniciales: antes.iniciales },
          { iniciales: b.iniciales, motivo: b.inicialesMotivo ?? null },
        );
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
