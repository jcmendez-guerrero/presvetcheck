import { desc, eq } from 'drizzle-orm';
import {
  appendAudit,
  distribuidor,
  entradaImportada,
  importacion,
  retirada,
  retiradaAnulacion,
  salidaImportada,
  uuidv7,
} from '@mmx/db';
import {
  agruparRetiradas,
  analizarEntradas,
  analizarRetiradas,
  analizarSalidas,
  leerHoja,
  marcarOpuestos,
  sha256,
  textoSinDni,
  type RetiradaImportada,
} from '@mmx/reports';
import { aplicarDatosCimavet, datosCimavetImportacion, llevaMarca } from '@mmx/cimavet';
import {
  DomainError,
  LineaRetiradaBody,
  normalizeText,
  textoError,
  type ProveedorRetirada,
} from '@mmx/shared';
import { ahoraDe, type AppDeps } from '../deps';
import type { ContextoPeticion } from './recetas';
import { RetiradasService } from './retiradas';

export type TipoImportacion = 'entradas' | 'salidas' | 'retiradas';
/** Fila de retirada ya resuelta: CIMAVet comprobado y caducidad/proveedor completados (specs/018). */
type FilaRetirada = { fila: number; fecha: string; proveedor: string | null; linea: LineaRetiradaBody };

type FilaMedicamento = {
  fila: number;
  cn: string | null;
  nombreFarmaco: string;
  principioActivo: string | null;
  forma: string | null;
};
type Incidencias = { fila: number; mensajes: string[] }[];

const MAX_FILAS = 20_000;
const MUESTRA = 5;

/**
 * Importación de entradas y salidas anteriores a la app. Dos pasos: «analizar» (sin guardar: columnas
 * reconocidas, errores por fila y una muestra) e «importar» (solo si no hay errores). Lo importado aparece en los
 * registros e informes marcado como «importado»; se puede anular la importación entera (no se modifica ni borra).
 * Los datos del propietario de las salidas se guardan cifrados y nunca se devuelven en la muestra.
 */
export class ImportacionesService {
  constructor(private readonly d: AppDeps) {}

  /**
   * Validación contra CIMAVet (la caché local del Nomenclátor). Lo importado se guarda con los datos de CIMAVet
   * (nombre, principio activo y forma), no con lo escrito a mano en el fichero:
   * - con código nacional: tiene que existir en CIMAVet (si no, error de la fila). Se guarda con el nombre de la
   *   presentación; si el nombre del fichero no lleva la marca del medicamento, aviso;
   * - sin código nacional: si el nombre corresponde a un medicamento de CIMAVet, se importa con aviso y con su
   *   nombre, principio activo y forma (sin código nacional: no se sabe el envase); si no, no es un medicamento y
   *   no va al registro (se omite y se informa).
   */
  private async validarCimavet<T extends FilaMedicamento>(
    filas: T[],
  ): Promise<{
    filas: T[];
    errores: Incidencias;
    avisos: Incidencias;
    omitidas: { fila: number; nombre: string }[];
  }> {
    const out: T[] = [];
    const errores: Incidencias = [];
    const avisos: Incidencias = [];
    const omitidas: { fila: number; nombre: string }[] = [];
    const cimavet = datosCimavetImportacion(this.d.cimavet);
    for (const f of filas) {
      if (f.cn) {
        const cn = f.cn.replace(/\D/g, '').slice(0, 6);
        const c = await cimavet.cn(cn);
        if (!c) {
          errores.push({
            fila: f.fila,
            mensajes: [`El código nacional ${f.cn} no está en CIMAVet: revísalo`],
          });
          continue;
        }
        if (!llevaMarca(f.nombreFarmaco, c.marca))
          avisos.push({
            fila: f.fila,
            mensajes: [
              `El nombre no coincide con el del código nacional ${cn}: se guarda como «${c.nombre}» (CIMAVet)`,
            ],
          });
        out.push({ ...aplicarDatosCimavet(f, c), cn });
        continue;
      }
      const m = await cimavet.nombre(f.nombreFarmaco);
      if (!m) {
        omitidas.push({ fila: f.fila, nombre: f.nombreFarmaco });
        continue;
      }
      avisos.push({
        fila: f.fila,
        mensajes: [`Sin código nacional: se identifica como ${m.nombre} en CIMAVet`],
      });
      out.push(aplicarDatosCimavet(f, m));
    }
    return { filas: out, errores, avisos, omitidas };
  }

  /**
   * Retiradas (specs/018, R10): el código nacional tiene que estar en CIMAVet; la caducidad o el proveedor que
   * falten se toman del registro de entradas para ese lote (con aviso); una devolución sin proveedor es un error.
   * Nunca escriben stock (sin casilla).
   */
  private async validarRetiradas(filas: RetiradaImportada[]) {
    const svc = new RetiradasService(this.d);
    const dists = new Map(
      (await this.d.db.select({ id: distribuidor.id, nombre: distribuidor.nombre }).from(distribuidor)).map(
        (x) => [normalizeText(x.nombre), x],
      ),
    );
    const lotesPorCn = new Map<string, Awaited<ReturnType<RetiradasService['lotesConocidos']>> | null>();
    const out: FilaRetirada[] = [];
    const errores: Incidencias = [];
    const avisos: Incidencias = [];
    for (const f of filas) {
      if (!lotesPorCn.has(f.cn))
        lotesPorCn.set(
          f.cn,
          await svc.presentacion(f.cn).then(
            () => svc.lotesConocidos(f.cn),
            () => null,
          ),
        );
      const lotes = lotesPorCn.get(f.cn);
      if (!lotes) {
        errores.push({ fila: f.fila, mensajes: [`El código nacional ${f.cn} no está en CIMAVet: revísalo`] });
        continue;
      }
      const conocido = lotes.get(f.lote.trim().toLowerCase());
      const av: string[] = [];
      let caducidad = f.caducidad;
      if (!caducidad && conocido) {
        caducidad = conocido.caducidad;
        av.push(`Caducidad tomada del registro de entradas (${caducidad})`);
      }
      let proveedor: ProveedorRetirada = null;
      let nombre: string | null = null;
      if (f.proveedor) {
        const d = dists.get(normalizeText(f.proveedor));
        proveedor = d ? { distribuidorId: d.id } : { texto: f.proveedor };
        nombre = d?.nombre ?? f.proveedor;
      } else if (conocido?.proveedores.length === 1) {
        const p = conocido.proveedores[0]!;
        proveedor = p.id ? { distribuidorId: p.id } : { texto: p.nombre };
        nombre = p.nombre;
        av.push(`Proveedor tomado del registro de entradas (${p.nombre})`);
      }
      const m: string[] = [];
      if (!caducidad) m.push('Falta la caducidad y el lote no está en el registro de entradas');
      if (f.motivo === 'DEVOLUCION_PROVEEDOR' && !proveedor)
        m.push(
          'Una devolución a proveedor necesita el proveedor (no viene en el fichero ni en las entradas)',
        );
      const linea = LineaRetiradaBody.safeParse({
        cn: f.cn,
        lote: f.lote,
        caducidad: caducidad ?? '',
        unidades: f.unidades,
        motivo: f.motivo,
        ...(f.referenciaAlerta ? { referenciaAlerta: f.referenciaAlerta } : {}),
        ...(f.nota ? { nota: f.nota } : {}),
        proveedor,
        actualizarStock: false,
        devueltoPorCliente: f.devueltoPorCliente,
      });
      if (!m.length && !linea.success)
        m.push(...linea.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
      if (m.length || !linea.success) {
        errores.push({ fila: f.fila, mensajes: m });
        continue;
      }
      if (av.length) avisos.push({ fila: f.fila, mensajes: av });
      out.push({ fila: f.fila, fecha: f.fecha, proveedor: nombre, linea: linea.data });
    }
    const sinCubrir = await svc.devolucionesSinCubrir(out.map((x) => x.linea));
    for (const i of sinCubrir)
      errores.push({ fila: out[i]!.fila, mensajes: [textoError('DEVOLUCION_CLIENTE_NO_ENCONTRADA')] });
    return { filas: out.filter((_, i) => !sinCubrir.has(i)), errores, avisos };
  }

  private async hoja(fichero: { nombre: string; bytes: Uint8Array }) {
    if (!/\.(xlsx|csv)$/i.test(fichero.nombre))
      throw new DomainError('VALIDACION', 'El fichero debe ser Excel (.xlsx) o CSV', { campo: 'fichero' });
    let hoja;
    try {
      hoja = await leerHoja(fichero.bytes, fichero.nombre);
    } catch {
      throw new DomainError(
        'VALIDACION',
        'No se ha podido leer el fichero: comprueba que es un Excel (.xlsx) o un CSV',
        { campo: 'fichero' },
      );
    }
    if (hoja.filas.length > MAX_FILAS)
      throw new DomainError('VALIDACION', `El fichero tiene más de ${MAX_FILAS} filas: divídelo en varios`);
    return hoja;
  }

  /** Formato del fichero (pura) y después CIMAVet. Las filas ya con error de formato no se consultan. */
  private async analizar(
    tipo: TipoImportacion,
    fichero: { nombre: string; bytes: Uint8Array },
    plantilla: 'A' | 'B' | 'C' | null,
  ) {
    const h = await this.hoja(fichero);
    if (tipo === 'retiradas') {
      const r = analizarRetiradas(h.cabecera, h.filas);
      const v = await this.validarRetiradas(r.filas);
      return {
        reconocidas: r.reconocidas,
        ignoradas: r.ignoradas,
        ent: null,
        sal: null,
        ret: v.filas,
        errores: [...r.errores, ...v.errores].sort((a, b) => a.fila - b.fila),
        avisos: v.avisos,
        omitidas: [] as { fila: number; nombre: string }[],
      };
    }
    const ent = tipo === 'entradas' ? analizarEntradas(h.cabecera, h.filas) : null;
    const sal = tipo === 'salidas' ? analizarSalidas(h.cabecera, h.filas, plantilla) : null;
    const base = (ent ?? sal)!;
    const vEnt = ent ? await this.validarCimavet(ent.filas) : null;
    const vSal = sal ? await this.validarCimavet(sal.filas) : null;
    const v = (vEnt ?? vSal)!;
    const errores = [...base.errores, ...v.errores].sort((a, b) => a.fila - b.fila);
    return {
      reconocidas: base.reconocidas,
      ignoradas: base.ignoradas,
      ent: vEnt?.filas ?? null,
      sal: vSal?.filas ?? null,
      ret: null,
      errores,
      avisos: v.avisos,
      omitidas: v.omitidas,
    };
  }

  /**
   * Vista previa: columnas, filas válidas (medicamentos validados en CIMAVet), errores y avisos por fila, filas
   * omitidas (no son medicamentos) y una muestra (sin datos del propietario).
   */
  async vistaPrevia(
    tipo: TipoImportacion,
    fichero: { nombre: string; bytes: Uint8Array },
    plantilla: 'A' | 'B' | 'C' | null,
  ) {
    const a = await this.analizar(tipo, fichero, plantilla);
    const filas: object[] =
      a.ent ?? a.sal ?? a.ret?.map(({ linea, ...r }) => ({ ...r, ...linea, proveedor: r.proveedor })) ?? [];
    const muestra = filas
      .slice(0, MUESTRA)
      .map((f) =>
        'propietario' in f ? { ...f, propietario: f.propietario ? '(datos del propietario)' : null } : f,
      );
    return {
      tipo,
      reconocidas: a.reconocidas,
      ignoradas: a.ignoradas,
      validas: filas.length,
      errores: a.errores.slice(0, 200),
      totalErrores: a.errores.length,
      avisos: a.avisos.slice(0, 200),
      totalAvisos: a.avisos.length,
      omitidas: a.omitidas.slice(0, 200),
      totalOmitidas: a.omitidas.length,
      muestra,
    };
  }

  async importar(
    tipo: TipoImportacion,
    fichero: { nombre: string; bytes: Uint8Array },
    plantilla: 'A' | 'B' | 'C' | null,
    c: ContextoPeticion,
  ) {
    const a = await this.analizar(tipo, fichero, plantilla);
    const ent = a.ent ? { filas: a.ent } : null;
    const sal = a.sal ? { filas: a.sal } : null;
    const errores = a.errores;
    const n = ent?.filas.length ?? sal?.filas.length ?? a.ret?.length ?? 0;
    if (errores.length)
      throw new DomainError(
        'VALIDACION',
        `El fichero tiene ${errores.length} fila(s) con errores: corrígelas y vuelve a importarlo`,
        { errores: errores.slice(0, 50) },
      );
    if (!n)
      throw new DomainError(
        'VALIDACION',
        a.omitidas.length
          ? 'El fichero no tiene medicamentos que importar (las filas no están en CIMAVet)'
          : 'El fichero no tiene filas que importar',
      );
    const hash = sha256(fichero.bytes);
    const [repetida] = await this.d.db.select().from(importacion).where(eq(importacion.sha256, hash));
    if (repetida && !repetida.anuladaAt)
      throw new DomainError(
        'CONFLICTO',
        `Este fichero ya se importó el ${repetida.createdAt.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' })}`,
      );
    const cf = this.d.cipher;
    // Retiradas: una por (FECHA, PROVEEDOR), preparadas (CIMAVet, caducidad) antes de abrir la transacción.
    const retiradas = new RetiradasService(this.d);
    const grupos: { fecha: string; lineas: Awaited<ReturnType<RetiradasService['prepararLineas']>> }[] = [];
    for (const g of a.ret ? agruparRetiradas(a.ret, (r) => r.proveedor) : [])
      grupos.push({
        fecha: g[0]!.fecha,
        lineas: await retiradas.prepararLineas(
          g.map((r) => r.linea),
          { conStock: false },
        ),
      });
    const ahora = ahoraDe(this.d);
    const id = await this.d.db.transaction(async (tx) => {
      const [imp] = await tx
        .insert(importacion)
        .values({
          tipo,
          fichero: fichero.nombre.slice(0, 200),
          sha256: hash,
          filas: n,
          creadaPor: c.usuario.id,
          createdAt: ahora,
        })
        .returning();
      const impId = imp!.id;
      for (const g of grupos)
        await retiradas.insertar(tx, {
          fecha: g.fecha,
          nota: null,
          importacionId: impId,
          actor: c.usuario.id,
          ahora,
          lineas: g.lineas,
        });
      const lote = 500;
      if (ent) {
        for (let i = 0; i < ent.filas.length; i += lote)
          await tx
            .insert(entradaImportada)
            .values(ent.filas.slice(i, i + lote).map((f) => ({ ...f, importacionId: impId })));
      }
      if (sal) {
        const filas = sal.filas.map(({ propietario, ...resto }) => ({
          ...resto,
          id: uuidv7(),
          importacionId: impId,
          propietarioNombreEnc: cf.encrypt(propietario?.nombre ?? null),
          propietarioMovilEnc: cf.encrypt(propietario?.movil ?? null),
          propietarioDniEnc: cf.encrypt(propietario?.dni ?? null),
          propietarioDireccionEnc: cf.encrypt(propietario?.direccion ?? null),
        }));
        for (let i = 0; i < filas.length; i += lote) {
          await tx.insert(salidaImportada).values(filas.slice(i, i + lote));
          await marcarOpuestos(
            tx,
            cf,
            sal.filas.slice(i, i + lote).map(({ propietario: p }, j) => ({
              id: filas[i + j]!.id,
              nombre: p?.nombre ?? null,
              telefono: p?.movil ?? null,
              dni: p?.dni ?? null,
            })),
          );
        }
      }
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'importar_registros',
        entidad: 'importacion',
        entidadId: impId,
        despues: {
          tipo,
          filas: n,
          omitidas: a.omitidas.length,
          sha256: hash,
          ...(grupos.length ? { retiradas: grupos.length } : {}),
        },
        ip: c.ip,
        userAgent: c.userAgent,
      });
      return impId;
    });
    return { id, filas: n, omitidas: a.omitidas.length };
  }

  async listar() {
    const filas = await this.d.db.select().from(importacion).orderBy(desc(importacion.createdAt)).limit(100);
    return filas.map((i) => ({ ...i, motivoAnulacion: textoSinDni(i.motivoAnulacion) }));
  }

  /** Anula una importación: sus filas dejan de contar en registros e informes (siguen guardadas y auditadas). */
  async anular(id: string, motivo: string, c: ContextoPeticion) {
    if (motivo.trim().length < 10)
      throw new DomainError('VALIDACION', 'Explica el motivo de la anulación (10 caracteres como mínimo)', {
        campo: 'motivo',
      });
    const [imp] = await this.d.db.select().from(importacion).where(eq(importacion.id, id));
    if (!imp) throw new DomainError('NO_ENCONTRADO');
    if (imp.anuladaAt) throw new DomainError('ANULACION_DUPLICADA', 'Esta importación ya está anulada');
    await this.d.db.transaction(async (tx) => {
      await tx
        .update(importacion)
        .set({ anuladaAt: ahoraDe(this.d), anuladaPor: c.usuario.id, motivoAnulacion: motivo.trim() })
        .where(eq(importacion.id, id));
      // Retiradas importadas: una anulación por cada una que siga vigente (nunca se borran).
      if (imp.tipo === 'retiradas') {
        const suyas = await tx
          .select({ id: retirada.id, anulada: retiradaAnulacion.id })
          .from(retirada)
          .leftJoin(retiradaAnulacion, eq(retiradaAnulacion.retiradaId, retirada.id))
          .where(eq(retirada.importacionId, id));
        const svc = new RetiradasService(this.d);
        for (const r of suyas.filter((x) => !x.anulada))
          await svc.anular(r.id, `Importación anulada: ${motivo.trim()}`, c, { tx, importacionId: id });
      }
      await appendAudit(tx, {
        actor: c.usuario.id,
        accion: 'anular_importacion',
        entidad: 'importacion',
        entidadId: id,
        despues: { motivo: motivo.trim() },
        ip: c.ip,
        userAgent: c.userAgent,
      });
    });
  }
}
