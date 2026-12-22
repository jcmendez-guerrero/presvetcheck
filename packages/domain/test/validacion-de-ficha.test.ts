import { describe, expect, it } from 'vitest';
import { RecetaConfirmada } from '@mmx/shared';
import { validarCampos } from '../src/validacion-receta';
import { HOY, politica, receta } from './builders';

/** Lo rellenado desde la ficha del veterinario no consta en la receta (specs/027, FR-008). */
const vet = receta().veterinario;
const codigos = (o: object) =>
  validarCampos(RecetaConfirmada.parse({ ...receta(), ...o }), [], politica(), HOY).map((i) => i.code);
const FALTAN = ['VETERINARIO_TELEFONO_FALTA', 'VETERINARIO_EMAIL_FALTA'];

describe('Datos del veterinario rellenados desde la ficha', () => {
  it.each<[string, object, string[]]>([
    ['compañía', { veterinario: { ...vet, deFicha: ['telefono', 'email'] } }, FALTAN],
    [
      'producción',
      { especieProduccion: true, veterinario: { ...vet, deFicha: ['telefono', 'email'] } },
      FALTAN,
    ],
    ['solo el teléfono', { veterinario: { ...vet, deFicha: ['telefono'] } }, [FALTAN[0]!]],
    ['ninguno: constan en la receta', { veterinario: { ...vet, deFicha: [] } }, []],
    ['otros campos', { veterinario: { ...vet, deFicha: ['colegio', 'clinica', 'direccion'] } }, []],
  ])('%s', (_n, o, faltan) => {
    expect(codigos(o).filter((c) => FALTAN.includes(c))).toEqual(faltan);
  });

  it('en el registro diferido quedan pendientes de transcribir', () => {
    const r = RecetaConfirmada.parse({
      ...receta(),
      registroDiferido: true,
      veterinario: { ...vet, deFicha: ['telefono'] },
    });
    const p = validarCampos(r, [], politica(), HOY).find((i) => i.code === 'REGISTRO_PENDIENTE');
    expect(p?.params?.campos).toContain('veterinario_telefono');
    expect(p?.params?.campos).not.toContain('veterinario_email');
  });

  it('una receta guardada antes, sin la lista, no cambia', () => {
    const { deFicha: _, ...antiguo } = vet;
    expect(RecetaConfirmada.parse({ ...receta(), veterinario: antiguo }).veterinario.deFicha).toEqual([]);
    expect(codigos({ veterinario: antiguo }).filter((c) => FALTAN.includes(c))).toEqual([]);
  });
});
