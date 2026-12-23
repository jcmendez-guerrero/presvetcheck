import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FechaHora, marcaPersonal, separarPersonales } from '../src/privacidad';

describe('marca de datos personales (specs/028, R8)', () => {
  const nombre = z.string().meta({ personal: 'titular' });

  it.each([
    ['directa', nombre],
    ['optional', nombre.optional()],
    ['nullable', nombre.nullable()],
    ['nullable y optional', nombre.nullable().optional()],
    ['default', nombre.default('')],
  ])('se conserva: %s', (_caso, esquema) => {
    expect(marcaPersonal(esquema)).toBe('titular');
  });

  it('se conserva al ampliar un objeto', () => {
    const o = z.object({ nombre }).extend({ cn: z.string().meta({ personal: false }), nota: z.string() });
    expect(marcaPersonal(o.shape.nombre)).toBe('titular');
    expect(marcaPersonal(o.shape.cn)).toBe(false);
    // Sin marcar no es lo mismo que «no personal».
    expect(marcaPersonal(o.shape.nota)).toBeUndefined();
    expect(marcaPersonal(z.uuid())).toBeUndefined();
  });
});

describe('FechaHora', () => {
  it('convierte Date en texto ISO y deja pasar el texto ISO', () => {
    expect(FechaHora.parse(new Date('2026-12-22T10:00:00Z'))).toBe('2026-12-22T10:00:00.000Z');
    expect(FechaHora.parse('2026-12-22T10:00:00+01:00')).toBe('2026-12-22T10:00:00+01:00');
  });
  it('rechaza lo que no es una fecha y se describe como fecha en el contrato', () => {
    expect(FechaHora.safeParse('ayer').success).toBe(false);
    expect(FechaHora.safeParse(new Date('x')).success).toBe(false);
    expect(z.toJSONSchema(FechaHora, { io: 'output' })).toMatchObject({
      type: 'string',
      format: 'date-time',
    });
  });
});

describe('separarPersonales', () => {
  const publico = z.string().meta({ personal: false });
  const Esquema = z.object({
    cn: publico,
    unidades: z.number(),
    fecha: z.iso.date(),
    estado: z.enum(['A', 'B']),
    hecho: z.boolean(),
    tutor: z.object({ nombre: z.string().meta({ personal: 'titular' }).nullable() }).nullable(),
    lineas: z.array(z.object({ lote: publico, por: z.string().meta({ personal: 'profesional' }) })),
    avisos: z.array(z.string().meta({ personal: 'libre' })),
    origen: z.discriminatedUnion('tipo', [
      z.object({ tipo: z.literal('a'), albaran: publico }),
      z.object({ tipo: z.literal('b'), nota: z.string().meta({ personal: 'libre' }).optional() }),
    ]),
    params: z.record(publico, z.union([publico, z.number()])),
    olvido: z.string(),
    id: z.uuid(),
    abierto: z.unknown(),
  });
  const valor = {
    cn: '570016',
    unidades: 2,
    fecha: '2026-12-22',
    estado: 'A',
    hecho: true,
    tutor: { nombre: 'Ana' },
    lineas: [{ lote: 'L1', por: 'oid-1' }],
    avisos: ['llamar a Ana'],
    origen: { tipo: 'b', nota: 'de Ana' },
    params: { dias: 3, texto: 'x' },
    olvido: 'Ana',
    id: '3f2b8c1e-0000-4000-8000-000000000000',
    abierto: { nombre: 'Ana' },
  };

  it('quita lo personal y lo que nadie marcó, a cualquier nivel, y conserva el resto', () => {
    const copia = structuredClone(valor);
    const r = separarPersonales(Esquema, valor);
    expect(r.valor).toEqual({
      cn: '570016',
      unidades: 2,
      fecha: '2026-12-22',
      estado: 'A',
      hecho: true,
      tutor: {},
      lineas: [{ lote: 'L1' }],
      origen: { tipo: 'b' },
      params: { dias: 3, texto: 'x' },
    });
    expect(valor).toEqual(copia);
  });

  it('nombra cada campo personal con su marca, nunca su valor', () => {
    const { personales } = separarPersonales(Esquema, valor);
    expect(personales).toEqual([
      { campo: 'tutor.nombre', marca: 'titular' },
      { campo: 'lineas.0.por', marca: 'profesional' },
      { campo: 'avisos.0', marca: 'libre' },
      { campo: 'origen.nota', marca: 'libre' },
      { campo: 'olvido', marca: undefined },
      { campo: 'id', marca: undefined },
      { campo: 'abierto', marca: undefined },
    ]);
    expect(JSON.stringify(personales)).not.toContain('Ana');
  });

  it('un campo personal vacío se quita, pero no cuenta como dato', () => {
    const E = z.object({ nombre: z.string().meta({ personal: 'titular' }).nullable(), cn: publico });
    expect(separarPersonales(E, { nombre: null, cn: '1' })).toEqual({ valor: { cn: '1' }, personales: [] });
  });

  it.each([
    ['objeto marcado entero', z.object({ a: publico }).meta({ personal: 'titular' }), { a: 'x' }],
    ['texto suelto', z.string(), 'Ana'],
    ['valor que no encaja en ninguna opción', z.union([z.number(), z.boolean()]), 'Ana'],
    ['registro con claves sin marcar', z.record(z.string(), z.number()), { Ana: 1 }],
    ['objeto donde se espera una lista', z.array(publico), { a: 'Ana' }],
  ])('no deja pasar nada: %s', (_caso, esquema, v) => {
    const r = separarPersonales(esquema, v);
    expect(r.valor).toBeUndefined();
    expect(r.personales).toHaveLength(1);
  });
});
