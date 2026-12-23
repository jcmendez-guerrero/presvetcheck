import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { ContactoPorRevisar, DiferenciaContacto } from '@mmx/shared';
import { Diferencia, PorRevisar } from './contactos';

/** Qué puede hacer cada persona con cada caso de «Veterinarios y clínicas» (specs/027). */
vi.mock('../lib/auth', () => ({ useAuth: () => ({ tiene: () => true }) }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: unknown }) => children }));
vi.mock('../componentes/layout', () => ({ Pagina: ({ children }: { children: unknown }) => children }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: undefined, error: null }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const texto = (html: string) => html.replace(/<!-- -->/g, '');
const revisar = (c: Partial<ContactoPorRevisar>, rol = { gestion: true, admin: true }) =>
  texto(
    renderToString(
      <PorRevisar
        c={{
          entidad: 'veterinario',
          id: 'v1',
          nombre: 'Ana Prueba',
          estado: 'dudoso',
          motivo: 'SOLO_NOMBRE',
          contactId: null,
          notasPendientes: false,
          falta: null,
          mismas: [],
          ...c,
        }}
        {...rol}
        ocupado={false}
        hacer={vi.fn()}
      />,
    ),
  );
const diferencia = (d: Partial<DiferenciaContacto>, gestion = true) =>
  texto(
    renderToString(
      <Diferencia
        d={{
          id: 'd1',
          entidad: 'veterinario',
          entidadId: 'v1',
          nombre: 'Ana Prueba',
          campo: 'clinica',
          valorConocido: 'Clínica Alfa',
          valorNuevo: 'Clínica Beta',
          origen: 'receta',
          recetaId: 'r1',
          fecha: '2026-12-22T10:00:00Z',
          ...d,
        }}
        gestion={gestion}
        verReceta
        ocupado={false}
        hacer={vi.fn()}
      />,
    ),
  );

describe('Por revisar', () => {
  it('un dudoso se puede relacionar, crear o reintentar; un empleado solo lo ve', () => {
    expect(revisar({})).toMatch(/contactos parecidos.*crear nuevo.*Reintentar/s);
    expect(revisar({})).toContain('Hay otro con el mismo nombre');
    expect(revisar({}, { gestion: false, admin: false })).not.toContain('<button');
  });
  it('con un contacto a medias no se ofrece crear otro', () => {
    const a = revisar({ estado: 'por_comprobar', motivo: 'RESPUESTA_DUDOSA', contactId: 7 });
    expect(a).not.toContain('crear nuevo');
    expect(a).toContain('Reintentar');
  });
  it('un incompleto pide solo lo que falta', () => {
    const a = revisar({ estado: 'incompleto', motivo: 'FALTA_COLEGIO', falta: 'FALTA_COLEGIO' });
    expect(a).toContain('Colegio (provincia)');
    expect(a).not.toContain('Nº de colegiado');
    expect(a).not.toContain('Reintentar');
  });
  it('una clínica dudosa sin datos los pide, dice qué falta y ofrece la que ya conoce la app', () => {
    const c = {
      entidad: 'clinica',
      falta: 'CLINICA_SIN_DATOS',
      mismas: [{ id: 'c2', nombre: 'Clínica Alfa', direccion: 'Calle Uno, 1' }],
    } as const;
    const a = revisar({ ...c, mismas: [...c.mismas] });
    for (const t of ['Falta la dirección, el teléfono o el CIF', 'CIF</', 'Calle Uno, 1', 'Es la misma'])
      expect(a).toContain(t);
    // Sin esos datos siempre darían error.
    expect(a).not.toMatch(/Reintentar|crear nuevo|contactos parecidos/);
    expect(revisar({ ...c, mismas: [...c.mismas] }, { gestion: false, admin: false })).not.toContain(
      '<button',
    );
  });
  it('«Visto» es de administración y las notas exigen declararlas revisadas', () => {
    const cliente = { estado: 'registrado', motivo: 'YA_ES_CLIENTE' } as const;
    expect(revisar(cliente)).toContain('Visto');
    expect(revisar(cliente, { gestion: true, admin: false })).not.toContain('Visto');
    const notas = revisar({ estado: 'registrado', motivo: 'NOTAS_DANADAS', notasPendientes: true });
    expect(notas).toMatch(/<button[^>]*disabled=""[^>]*>Escribir las notas/);
  });
});

describe('Diferencias', () => {
  it('la de clínica ofrece las tres respuestas y enlaza la receta', () => {
    const h = diferencia({});
    for (const t of [
      'Ha cambiado de clínica',
      'Trabaja en las dos',
      'Es un error',
      'Ver la receta',
      'Clínica Beta',
    ])
      expect(h).toContain(t);
    expect(diferencia({}, false)).not.toContain('<button');
  });
  it('la de un dato de Siweb360 deja elegir el valor', () => {
    const h = diferencia({
      campo: 'telefono',
      valorConocido: '600',
      valorNuevo: '699',
      origen: 'siweb',
      recetaId: null,
    });
    expect(h).toMatch(/En Siweb360.*Usar «699».*Mantener «600»/s);
  });
});
