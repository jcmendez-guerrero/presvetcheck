import { z } from 'zod';

/**
 * De quién es un dato del contrato (specs/028): `false` no es personal; `titular`, propietario o quien retira;
 * `profesional`, veterinario o personal; `libre`, texto que podría llevar datos de alguien. Se pone con
 * `.meta({ personal })`. Un texto o uuid sin marcar se trata como personal.
 */
export type MarcaPersonal = false | 'titular' | 'profesional' | 'libre';

declare module 'zod' {
  interface GlobalMeta {
    personal?: MarcaPersonal;
  }
}

/** Marca de un campo, también a través de `.optional()`, `.nullable()` o `.default()`. `undefined` = sin marcar. */
export function marcaPersonal(esquema: z.core.$ZodType): MarcaPersonal | undefined {
  const marca = z.globalRegistry.get(esquema)?.personal;
  if (marca !== undefined) return marca;
  const { innerType } = esquema._zod.def as { innerType?: z.core.$ZodType };
  return innerType && marcaPersonal(innerType);
}

export interface CampoPersonal {
  /** Ruta del campo (`lineas.0.nota`); nunca su valor. */
  campo: string;
  /** `undefined`: un texto o uuid sin marcar, o un valor que el esquema no describe. */
  marca: Exclude<MarcaPersonal, false> | undefined;
}

/** Tipos que no llevan texto de nadie. Uno marcado como personal se quita igual. */
const SIN_TEXTO = new Set(['number', 'bigint', 'boolean', 'date', 'enum', 'literal', 'null', 'nan', 'void']);
const FECHAS = new Set(['date', 'datetime', 'time', 'duration']);
const FUERA = Symbol('fuera');

const tieneDatos = (v: unknown): boolean =>
  v !== null &&
  v !== undefined &&
  v !== '' &&
  (typeof v !== 'object' || v instanceof Date || Object.values(v).some(tieneDatos));

/**
 * Recorre un valor con su esquema y devuelve una copia sin lo personal, y la lista de campos personales que tenían
 * datos (specs/028, R8). Falla cerrado: lo que no está marcado, o no encaja en el esquema, también se quita.
 */
export function separarPersonales(
  esquema: z.core.$ZodType,
  valor: unknown,
): { valor: unknown; personales: CampoPersonal[] } {
  const personales: CampoPersonal[] = [];

  const andar = (s: z.core.$ZodType, v: unknown, campo: string): unknown => {
    const quitar = (marca?: CampoPersonal['marca']) => {
      if (tieneDatos(v)) personales.push({ campo, marca });
      return FUERA;
    };
    const bajo = (k: string | number) => (campo ? `${campo}.${k}` : String(k));
    const marca = z.globalRegistry.get(s)?.personal;
    if (v === undefined || marca === false) return v;
    if (marca) return quitar(marca);
    const d = (s as z.core.$ZodTypes)._zod.def;
    switch (d.type) {
      case 'optional':
      case 'nullable':
      case 'default':
      case 'prefault':
      case 'nonoptional':
      case 'readonly':
      case 'catch':
        return andar(d.innerType, v, campo);
      case 'pipe':
        return andar(d.out._zod.def.type === 'transform' ? d.in : d.out, v, campo);
      case 'union': {
        const opcion = d.options.find((o) => z.safeParse(o, v).success);
        return opcion ? andar(opcion, v, campo) : quitar();
      }
      case 'string':
        return 'format' in d && FECHAS.has(String(d.format)) ? v : quitar();
      case 'object': {
        if (v === null) return v;
        if (typeof v !== 'object' || Array.isArray(v)) return quitar();
        const o: Record<string, unknown> = {};
        for (const [k, campoEsquema] of Object.entries(d.shape)) {
          const x = andar(campoEsquema, (v as Record<string, unknown>)[k], bajo(k));
          if (x !== FUERA && x !== undefined) o[k] = x;
        }
        return o;
      }
      case 'record': {
        if (v === null) return v;
        if (typeof v !== 'object' || Array.isArray(v)) return quitar();
        const o: Record<string, unknown> = {};
        for (const [k, dato] of Object.entries(v)) {
          // La clave no se nombra: aquí también es un dato.
          if (andar(d.keyType, k, campo) === FUERA) return FUERA;
          const x = andar(d.valueType, dato, bajo(k));
          if (x !== FUERA && x !== undefined) o[k] = x;
        }
        return o;
      }
      case 'array': {
        if (v === null) return v;
        if (!Array.isArray(v)) return quitar();
        const xs = v.map((x, i) => andar(d.element, x, bajo(i)));
        return xs.includes(FUERA) ? FUERA : xs;
      }
      default:
        return SIN_TEXTO.has(d.type) ? v : quitar();
    }
  };

  const r = andar(esquema, valor, '');
  return { valor: r === FUERA ? undefined : r, personales };
}

/** Fecha y hora de una respuesta: los servicios devuelven `Date` y el contrato promete texto ISO. */
export const FechaHora = z
  .union([z.date(), z.string()])
  .transform((v) => (v instanceof Date ? v.toISOString() : v))
  .pipe(z.iso.datetime({ offset: true }))
  .meta({ personal: false });
