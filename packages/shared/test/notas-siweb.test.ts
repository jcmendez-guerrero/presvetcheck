import { describe, expect, it } from 'vitest';
import { escribirNotas, leerNotas, type BloqueNotas } from '../src';

const BLOQUE: BloqueNotas = {
  version: 1,
  tipo: 'veterinario',
  numColegiado: '28/0001',
  colegio: 'Madrid',
  clinicas: [{ id: 1201, nombre: 'Clínica de Prueba' }],
};
const OTRO: BloqueNotas = { ...BLOQUE, clinicas: [] };

describe('notas de un contacto de Siweb360', () => {
  it.each([null, undefined, ''])('sin notas (%j): solo el bloque', (t) => {
    const n = escribirNotas(t, BLOQUE)!;
    expect(leerNotas(n)).toEqual({ antes: '', despues: '', bloque: BLOQUE });
  });

  it('conserva el texto ajeno carácter a carácter, antes y después', () => {
    const antes = '  Llamar «por la tarde» <b>&\r\n\tñandú\n\n';
    const despues = '\n\nOtra nota…  ';
    const con = escribirNotas('', BLOQUE)!;
    const nuevo = escribirNotas(antes + con + despues, OTRO)!;
    expect(leerNotas(nuevo)).toEqual({ antes, despues, bloque: OTRO });
    // Escribir lo mismo no cambia nada.
    expect(escribirNotas(nuevo, OTRO)).toBe(nuevo);
  });

  it('sin bloque previo, lo añade al final sin tocar el texto', () => {
    const texto = 'Nota de otra persona \n';
    expect(escribirNotas(texto, BLOQUE)!.startsWith(texto)).toBe(true);
  });

  const con = escribirNotas('', BLOQUE)!;
  it.each([
    ['JSON_DANADO', '---PRESVET---\n{"version":1,\n---FIN PRESVET---'],
    ['JSON_DANADO', '---PRESVET---\n{"version":1,"tipo":"otro"}\n---FIN PRESVET---'],
    ['VERSION_DESCONOCIDA', '---PRESVET---\n{"version":2}\n---FIN PRESVET---'],
    ['VERSION_DESCONOCIDA', '---PRESVET---\nnull\n---FIN PRESVET---'],
    ['VARIOS_BLOQUES', `${con}\n${con}`],
    ['SIN_CIERRE', '---PRESVET---\n{"version":1}'],
    ['SIN_CIERRE', '---FIN PRESVET---\n---PRESVET---'],
  ])('%s: ni lanza ni escribe', (motivo, texto) => {
    expect(leerNotas(texto)).toEqual({ antes: texto, despues: '', bloque: null, motivo });
    expect(escribirNotas(texto, BLOQUE)).toBeNull();
  });
});
