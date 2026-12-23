import { and, desc, eq } from 'drizzle-orm';
import { auditEvent, type Db } from '@mmx/db';
import { DOMINIO_CORREO_TECNICO } from '@mmx/domain';
import { escribirNotas, leerNotas } from '@mmx/shared';
import type { SiwebClient } from './client';
import type { ContactDetail } from './schemas';

/**
 * Prueba de escritura de contactos (specs/027, R5). La API no permite borrar contactos: se busca o se crea uno solo, se
 * reutiliza en cada prueba y nunca se toca otro. Comprueba el alta en dos pasos y que las notas se leen como se escriben.
 */
export const NOMBRE_CONTACTO_PRUEBA = 'TEST-PRESVETCHECK';
export const ACCION_PRUEBA_CONTACTOS = 'siweb_prueba_contactos';

export interface ResultadoPruebaContactos {
  ok: boolean;
  contactId: number;
  creado: boolean;
  notasOk: boolean;
  tipoRelacion: string | null;
  tiposRelacion: string[] | null;
  /** Campos que Siweb360 devuelve al leer un contacto. */
  legibles: string[];
}

const CAMPOS_LEIDOS: (keyof ContactDetail)[] = [
  'nombre_empresa',
  'email_general',
  'telefono_principal',
  'cif',
  'direccion',
  'ciudad',
  'provincia',
  'codigo_postal',
  'notas',
  'archived_at',
];

export async function probarContactos(client: SiwebClient, ahora: Date): Promise<ResultadoPruebaContactos> {
  const { contactos } = await client.buscarContactos(NOMBRE_CONTACTO_PRUEBA, 10);
  const previo = contactos.find((c) => c.nombre_empresa?.trim() === NOMBRE_CONTACTO_PRUEBA);
  const contactId =
    previo?.id ??
    (await client.crearContacto({
      nombre: NOMBRE_CONTACTO_PRUEBA,
      email: `test-presvetcheck@${DOMINIO_CORREO_TECNICO}`,
      tipo: 'cliente',
    }));
  const notas = escribirNotas(`Contacto de prueba. No usar.\nÚltima prueba: ${ahora.toISOString()}`, {
    version: 1,
    tipo: 'clinica',
    veterinarios: [],
  })!;
  await client.actualizarContacto(contactId, { tipo: 'Proveedor', notas });
  const c = await client.contacto(contactId);
  const notasOk = c.notas === notas && leerNotas(c.notas).bloque !== null;
  const tipoRelacion = c.tipo_relacion ?? null;
  return {
    // Sin notas legibles también se puede dar de alta (R4); lo que no vale es que vuelvan distintas.
    ok: tipoRelacion === 'Proveedor' && (notasOk || c.notas === undefined),
    contactId,
    creado: !previo,
    notasOk,
    tipoRelacion,
    tiposRelacion: c.tipos_relacion ?? null,
    legibles: CAMPOS_LEIDOS.filter((k) => c[k] !== undefined),
  };
}

/** Fecha y resultado de la última prueba de contactos superada, o null. No caduca (R5). */
export async function ultimaPruebaContactos(
  db: Db,
): Promise<{ at: Date; resultado: ResultadoPruebaContactos } | null> {
  // La más reciente manda: si la última falló, no se envía nada hasta repetirla.
  const [f] = await db
    .select({ at: auditEvent.at, despues: auditEvent.despues })
    .from(auditEvent)
    .where(and(eq(auditEvent.accion, ACCION_PRUEBA_CONTACTOS), eq(auditEvent.entidad, 'siweb')))
    .orderBy(desc(auditEvent.seq))
    .limit(1);
  const resultado = f?.despues as ResultadoPruebaContactos | null | undefined;
  return f && resultado?.ok ? { at: f.at, resultado } : null;
}
