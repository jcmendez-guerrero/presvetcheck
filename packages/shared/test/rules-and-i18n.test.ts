import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CODIGOS_INCIDENCIA,
  CODIGOS_ERROR,
  catalogoDefectos,
  catalogoErrores,
  textoDefecto,
  EspeciesRulesSchema,
  MotivosDniRulesSchema,
  normalizeText,
  formatFechaEs,
  MOTIVOS_CONTACTO,
  textoMotivoContacto,
} from '../src';
import { loadRules, streamXmlRecords, xmlChildren, xmlText, xmlTexts } from '../src/node';

const ROOT = resolve(__dirname, '../../..');

describe('reglas en config/rules', () => {
  it('cargan, validan y producen una versión con hash', () => {
    const { bundle, files } = loadRules(resolve(ROOT, 'config/rules'));
    expect(files).toHaveLength(7);
    expect(bundle.version).toMatch(/^receta-campos\.v1@[0-9a-f]{8}\+validez\.v1@/);
    expect(bundle.validez.antimicrobiano).toEqual({ dias: 5 });
    expect(bundle.recetaCampos.campos.titular_telefono).toMatchObject({
      compania: 'AVISO',
      produccion: 'BLOQUEANTE_FORMA',
    });
    expect(bundle.recetaCampos.incidencias.RECETA_YA_DISPENSADA).toBe('BLOQUEANTE_DURO');
    expect(bundle.precios.recargo_equivalencia['10']).toBe(1.4);
  });

  it('todas las incidencias tienen severidad por defecto o son de campo', () => {
    const { bundle } = loadRules(resolve(ROOT, 'config/rules'));
    const deCampo = new Set(Object.values(bundle.recetaCampos.campos).map((c) => c.codigo));
    for (const code of CODIGOS_INCIDENCIA) {
      expect(deCampo.has(code) || code in bundle.recetaCampos.incidencias, code).toBe(true);
    }
  });
});

describe('motivos para ver un DNI completo (specs/023)', () => {
  it('cinco motivos; solo «otra obligación legal» exige explicación', () => {
    const { motivos } = loadRules(resolve(ROOT, 'config/rules')).bundle.motivosDni;
    expect(motivos.map((m) => [m.codigo, m.exige_explicacion])).toEqual([
      ['INSPECCION_SANITARIA', false],
      ['JUDICIAL_POLICIAL', false],
      ['ACCESO_TITULAR', false],
      ['ALERTA_SANITARIA', false],
      ['OTRA_OBLIGACION', true],
    ]);
  });
  it('no admite códigos repetidos', () => {
    const m = { codigo: 'A', texto: 'a' };
    expect(MotivosDniRulesSchema.safeParse({ version: 'x', motivos: [m, m] }).success).toBe(false);
  });
});

describe('especies de destino (specs/037)', () => {
  const { especies } = loadRules(resolve(ROOT, 'config/rules')).bundle;
  it('proponen perro y gato, y empiezan por las especies habituales', () => {
    expect(especies.sinonimos).toMatchObject({ canina: 14, felina: 15 });
    expect(especies.habituales).toEqual([14, 15, 119, 16, 5, 1, 2, 3, 7, 47]);
  });
  it('los sinónimos están normalizados', () => {
    for (const s of Object.keys(especies.sinonimos)) expect(normalizeText(s)).toBe(s);
  });
  it.each([
    { genericas: [6] },
    { habituales: [6] },
    { sinonimos: { equino: 6 } },
    { produccion: { '6': true } },
  ])('una especie excluida no puede estar en otra lista: %o', (mal) => {
    expect(EspeciesRulesSchema.safeParse({ ...especies, ...mal }).success).toBe(false);
  });
});

describe('catálogo de textos', () => {
  it.each(CODIGOS_INCIDENCIA)('defecto %s tiene texto en español', (code) => {
    expect(catalogoDefectos[code]?.titulo).toBeTruthy();
  });
  it.each(CODIGOS_ERROR)('error %s tiene texto en español', (code) => {
    expect(catalogoErrores[code]).toBeTruthy();
  });
  it('interpola parámetros', () => {
    expect(textoDefecto('RECETA_CADUCADA', { fecha: '12/10/2026' }).titulo).toBe(
      'La receta caducó el 12/10/2026',
    );
    expect(textoDefecto('ENVASE_CADUCADO', {}).titulo).toContain('{fecha}');
  });
});

describe('utilidades de texto', () => {
  it('normaliza acentos y mayúsculas', () => {
    expect(normalizeText('  AMOXICILINA  Ácido   Clavulánico ')).toBe('amoxicilina acido clavulanico');
    expect(formatFechaEs('2026-10-14')).toBe('14/10/2026');
  });
});

describe('streamXmlRecords', () => {
  it('lee el diccionario de especies real en streaming', async () => {
    const fichero = resolve(ROOT, 'fixtures/nomenclator/DICCIONARIO_ESPECIES_DESTINO.xml');
    const out = [];
    for await (const r of streamXmlRecords(fichero, 'especiesdestino', { highWaterMark: 512 })) {
      out.push(r);
    }
    // El fichero se descarga de CIMAVet y crece: se compara con los registros del propio fichero, no con un número fijo.
    const total = readFileSync(fichero, 'utf8').match(/<especiesdestino[\s>]/g)?.length ?? 0;
    expect(total).toBeGreaterThan(300);
    expect(out.length).toBe(total);
    expect(xmlText(out[0]!, 'cod_espdes')).toBe('1');
    expect(xmlText(out[0]!, 'des_espdes')).toBe('Bovino');
  });

  it('lee registros anidados y repetidos de la muestra del Nomenclátor', async () => {
    const it = streamXmlRecords(
      resolve(ROOT, 'fixtures/nomenclator/PrescripcionVET.sample.xml'),
      'prescription',
    );
    const first = (await it.next()).value!;
    expect(xmlText(first, 'cod_nacion')).toBe('570004');
    const forma = xmlChildren(first, 'formafarmaceutica')[0]!;
    expect(xmlText(forma, 'cod_forma_farmaceutica')).toBe('95');
    expect(xmlChildren(first, 'especiesdestino').map((e) => xmlText(e, 'cod_espdes'))).toContain('14');
    expect(xmlTexts(first, 'no_existe')).toEqual([]);
    expect(xmlText(first, 'no_existe')).toBeNull();
    expect(xmlChildren(first, 'no_existe')).toEqual([]);
  });
});

describe('motivos de contacto (specs/027)', () => {
  it.each(MOTIVOS_CONTACTO)('%s tiene texto en español', (m) => {
    expect(textoMotivoContacto(m)).not.toBe(m);
  });
});
