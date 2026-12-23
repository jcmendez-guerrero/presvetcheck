import { z } from 'zod';

/**
 * Bloque propio en las notas de un contacto de Siweb360 (specs/027). Lo que hayan escrito otras personas se conserva
 * carácter a carácter; si el bloque no se entiende, no se escribe nada.
 */
const INICIO = '---PRESVET---';
const FIN = '---FIN PRESVET---';

const ClinicaNota = z.object({ id: z.number().int().nullable(), nombre: z.string() });
const VeterinarioNota = z.object({
  id: z.number().int().nullable(),
  nombre: z.string(),
  numColegiado: z.string().nullable(),
});
export const BloqueNotas = z.object({
  version: z.literal(1),
  /** `veterinario_y_clinica`: un veterinario y su clínica comparten contacto. */
  tipo: z.enum(['veterinario', 'clinica', 'veterinario_y_clinica']),
  numColegiado: z.string().nullable().optional(),
  colegio: z.string().nullable().optional(),
  clinicas: z.array(ClinicaNota).optional(),
  veterinarios: z.array(VeterinarioNota).optional(),
});
export type BloqueNotas = z.infer<typeof BloqueNotas>;

export type MotivoNotas = 'SIN_CIERRE' | 'VARIOS_BLOQUES' | 'JSON_DANADO' | 'VERSION_DESCONOCIDA';
export interface NotasLeidas {
  /** Texto de otras personas, antes y después del bloque. */
  antes: string;
  despues: string;
  bloque: BloqueNotas | null;
  motivo?: MotivoNotas;
}

export function leerNotas(texto: string | null | undefined): NotasLeidas {
  const t = texto ?? '';
  const inicios = t.split(INICIO).length - 1;
  const finales = t.split(FIN).length - 1;
  if (!inicios && !finales) return { antes: t, despues: '', bloque: null };
  const mal = (motivo: MotivoNotas): NotasLeidas => ({ antes: t, despues: '', bloque: null, motivo });
  if (inicios > 1 || finales > 1) return mal('VARIOS_BLOQUES');
  const i = t.indexOf(INICIO);
  const f = t.indexOf(FIN);
  if (i < 0 || f < i) return mal('SIN_CIERRE');
  let json: unknown;
  try {
    json = JSON.parse(t.slice(i + INICIO.length, f));
  } catch {
    return mal('JSON_DANADO');
  }
  if ((json as { version?: unknown } | null)?.version !== 1) return mal('VERSION_DESCONOCIDA');
  const r = BloqueNotas.safeParse(json);
  if (!r.success) return mal('JSON_DANADO');
  return { antes: t.slice(0, i), despues: t.slice(f + FIN.length), bloque: r.data };
}

/** Notas con el bloque añadido o sustituido; `null` si las actuales tienen un bloque que no se entiende. */
export function escribirNotas(texto: string | null | undefined, bloque: BloqueNotas): string | null {
  const n = leerNotas(texto);
  if (n.motivo) return null;
  const propio = `${INICIO}\n${JSON.stringify(BloqueNotas.parse(bloque))}\n${FIN}`;
  if (!n.bloque && n.antes) return `${n.antes}\n\n${propio}`;
  return `${n.antes}${propio}${n.despues}`;
}
