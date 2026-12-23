import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Convierte un canal sRGB [0..255] a luminancia lineal según W3C WCAG 2.1.
 */
function sRGBtoLinear(canal: number): number {
  const norm = canal / 255;
  return norm <= 0.04045 ? norm / 12.92 : Math.pow((norm + 0.055) / 1.055, 2.4);
}

/**
 * Calcula la luminancia relativa (0.0 a 1.0) para un código hexadecimal RGB.
 */
export function luminanciaRelativa(hex: string): number {
  const limpio = hex.replace('#', '').trim();
  const expandido =
    limpio.length === 3
      ? limpio
          .split('')
          .map((c) => c + c)
          .join('')
      : limpio;
  const num = parseInt(expandido, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return 0.2126 * sRGBtoLinear(r) + 0.7152 * sRGBtoLinear(g) + 0.0722 * sRGBtoLinear(b);
}

/**
 * Calcula el ratio de contraste entre dos colores según W3C WCAG 2.1:
 * Ratio = (L1 + 0.05) / (L2 + 0.05) con L1 >= L2.
 */
export function ratioContraste(hex1: string, hex2: string): number {
  const l1 = luminanciaRelativa(hex1);
  const l2 = luminanciaRelativa(hex2);
  const masClaro = Math.max(l1, l2);
  const masOscuro = Math.min(l1, l2);
  return (masClaro + 0.05) / (masOscuro + 0.05);
}

/**
 * Extrae tokens CSS (--color-*) en formato hexadecimal desde un bloque de texto.
 */
function extraerTokensHex(bloque: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const regex = /(--[\w-]+):\s*(#[0-9a-fA-F]{3,8})/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(bloque)) !== null) {
    if (match[1] && match[2]) {
      tokens[match[1]] = match[2].toLowerCase();
    }
  }
  return tokens;
}

describe('Matemática de Contraste WCAG 2.1 AA', () => {
  it('valida referencias absolutas estándar (blanco y negro)', () => {
    expect(ratioContraste('#ffffff', '#000000')).toBeCloseTo(21.0, 1);
    expect(ratioContraste('#ffffff', '#ffffff')).toBeCloseTo(1.0, 1);
    expect(ratioContraste('#000000', '#000000')).toBeCloseTo(1.0, 1);
  });
});

describe('Tokens de Diseño y Accesibilidad en estilos.css', () => {
  const rutaCss = resolve(__dirname, 'estilos.css');
  const contenidoCss = readFileSync(rutaCss, 'utf-8');

  const bloqueTheme = contenidoCss.match(/@theme\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const bloqueDark = contenidoCss.match(/\.dark\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';

  const tokensClaro = extraerTokensHex(bloqueTheme);
  const tokensOscuro = extraerTokensHex(bloqueDark);

  describe('Capa 1: Primitivas Institucionales Mundo Mascotix', () => {
    it('declara los 5 colores corporativos oficiales más el dorado normativo', () => {
      expect(tokensClaro['--color-mmx-petroleo']).toBe('#016581');
      expect(tokensClaro['--color-mmx-azul-medio']).toBe('#2f8198');
      expect(tokensClaro['--color-mmx-turquesa']).toBe('#60abb8');
      expect(tokensClaro['--color-mmx-noche']).toBe('#002028');
      expect(tokensClaro['--color-mmx-hielo']).toBe('#f2f8f9');
      expect(tokensClaro['--color-mmx-dorado']).toBe('#e3a857');
    });
  });

  describe('Capa 2: Tema Claro (Light Theme) — Cumplimiento WCAG 2.1 AA', () => {
    it('texto de lectura principal cumple ratio AAA (>= 7.0:1)', () => {
      const texto = tokensClaro['--color-texto']!;
      const fondo = tokensClaro['--color-fondo']!;
      const superficie = tokensClaro['--color-superficie']!;

      expect(ratioContraste(texto, fondo)).toBeGreaterThanOrEqual(7.0);
      expect(ratioContraste(texto, superficie)).toBeGreaterThanOrEqual(7.0);
    });

    it('texto atenuado cumple ratio WCAG 2.1 AA (>= 4.5:1)', () => {
      const atenuado = tokensClaro['--color-texto-atenuado']!;
      const superficie = tokensClaro['--color-superficie']!;
      const fondo = tokensClaro['--color-fondo']!;

      expect(ratioContraste(atenuado, superficie)).toBeGreaterThanOrEqual(4.5);
      expect(ratioContraste(atenuado, fondo)).toBeGreaterThanOrEqual(4.5);
    });

    it('texto blanco sobre el color de marca cumple ratio WCAG 2.1 AA (>= 4.5:1)', () => {
      const blanco = '#ffffff';
      const marca = tokensClaro['--color-marca']!;

      expect(ratioContraste(blanco, marca)).toBeGreaterThanOrEqual(4.5);
    });

    it('estados regulatorios en modo claro cumplen ratio WCAG 2.1 AA (>= 4.5:1)', () => {
      expect(
        ratioContraste(tokensClaro['--color-dispensar']!, tokensClaro['--color-dispensar-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensClaro['--color-sustituir']!, tokensClaro['--color-sustituir-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensClaro['--color-noconforme']!, tokensClaro['--color-noconforme-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensClaro['--color-pedir']!, tokensClaro['--color-pedir-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensClaro['--color-dorado']!, tokensClaro['--color-dorado-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensClaro['--color-dorado']!, tokensClaro['--color-superficie']!),
      ).toBeGreaterThanOrEqual(4.5);
    });
  });

  describe('Capa 2 y 3: Tema Oscuro (.dark) — Calibración y Elevación', () => {
    it('lienzo y superficie de tarjeta están diferenciados para permitir elevación visual', () => {
      const fondo = tokensOscuro['--color-fondo']!;
      const superficie = tokensOscuro['--color-superficie']!;

      expect(fondo).not.toBe(superficie);
      // El lienzo debe ser más oscuro que la superficie de la tarjeta
      expect(luminanciaRelativa(superficie)).toBeGreaterThan(luminanciaRelativa(fondo));
    });

    it('texto de lectura principal en modo oscuro cumple ratio AAA (>= 7.0:1)', () => {
      const texto = tokensOscuro['--color-texto']!;
      const superficie = tokensOscuro['--color-superficie']!;
      const fondo = tokensOscuro['--color-fondo']!;

      expect(ratioContraste(texto, superficie)).toBeGreaterThanOrEqual(7.0);
      expect(ratioContraste(texto, fondo)).toBeGreaterThanOrEqual(7.0);
    });

    it('texto atenuado en modo oscuro cumple ratio WCAG 2.1 AA (>= 4.5:1)', () => {
      const atenuado = tokensOscuro['--color-texto-atenuado']!;
      const superficie = tokensOscuro['--color-superficie']!;

      expect(ratioContraste(atenuado, superficie)).toBeGreaterThanOrEqual(4.5);
    });

    it('contornos y elementos de interfaz en modo oscuro cumplen ratio UI (>= 3.0:1)', () => {
      const marca = tokensOscuro['--color-marca']!;
      const superficie = tokensOscuro['--color-superficie']!;

      expect(ratioContraste(marca, superficie)).toBeGreaterThanOrEqual(3.0);
    });

    it('estados regulatorios en modo oscuro cumplen ratio WCAG 2.1 AA (>= 4.5:1)', () => {
      expect(
        ratioContraste(tokensOscuro['--color-dispensar']!, tokensOscuro['--color-dispensar-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensOscuro['--color-sustituir']!, tokensOscuro['--color-sustituir-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensOscuro['--color-noconforme']!, tokensOscuro['--color-noconforme-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensOscuro['--color-pedir']!, tokensOscuro['--color-pedir-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensOscuro['--color-dorado']!, tokensOscuro['--color-dorado-bg']!),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratioContraste(tokensOscuro['--color-dorado']!, tokensOscuro['--color-superficie']!),
      ).toBeGreaterThanOrEqual(4.5);
    });

    it('tooltip informativo con fondo fijo noche (--color-mmx-noche) mantiene ratio AAA (>= 7.0:1) con texto blanco en ambos modos', () => {
      const fondoNoche = tokensClaro['--color-mmx-noche']!;
      const textoBlanco = '#ffffff';

      // bg-mmx-noche (#002028) sobre text-white (#ffffff) rinde 16.97:1 (> 7.0:1)
      expect(ratioContraste(fondoNoche, textoBlanco)).toBeGreaterThanOrEqual(7.0);
    });
  });

  // Pares de contracts/ui.md §1 (specs/023), en los dos temas.
  describe.each([
    ['claro', tokensClaro],
    ['oscuro', { ...tokensClaro, ...tokensOscuro }],
  ])('Pares de la interfaz en tema %s', (_tema, t) => {
    it.each([
      ['sobre-accion', 'accion', 4.5],
      ['sobre-accion', 'accion-hover', 4.5],
      ['marca', 'secundario', 4.5],
      ['marca', 'superficie', 4.5],
      ['marca', 'fondo', 4.5],
      ['marca', 'menu', 4.5],
      ['texto-atenuado', 'menu', 4.5],
      ['texto-atenuado', 'fondo-secundario', 4.5],
      ['borde-campo', 'superficie', 3],
      ['borde-campo', 'fondo', 3],
      ...['dispensar', 'sustituir', 'noconforme', 'pedir', 'psicotropo'].flatMap((e) =>
        [`${e}-bg`, 'superficie', 'fondo'].map((f) => [e, f, 4.5] as const),
      ),
    ] as const)('%s sobre %s llega a %d:1', (texto, fondo, minimo) => {
      expect(ratioContraste(t[`--color-${texto}`]!, t[`--color-${fondo}`]!)).toBeGreaterThanOrEqual(minimo);
    });
  });
});

describe('Los colores y tamaños salen de los tokens', () => {
  const PALETAS =
    'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
  const PROHIBIDO = new RegExp(
    `(?<!print:)\\b(?:(?:bg|text|border|ring|divide|from|to|via|fill|stroke|outline|shadow)-(?:[trblxy]-)?(?:${PALETAS})-\\d{2,3}\\b|bg-white\\b)|#[0-9a-fA-F]{6}\\b|text-\\[(?:[0-9]|1[01])(?:\\.\\d+)?px\\]`,
    'g',
  );
  // El impreso es blanco y negro; el código QR necesita fondo blanco en los dos temas.
  const PERMITIDO: Record<string, string[]> = {
    'paginas/retirada-albaran.tsx': ['bg-white'],
    'componentes/documento-informe-anual.tsx': ['bg-white'],
    'componentes/movil-pc.tsx': ['bg-white'],
  };
  const raiz = resolve(__dirname);
  const ficheros = (readdirSync(raiz, { recursive: true }) as string[]).filter(
    (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && (f.endsWith('.tsx') || f.startsWith('lib')),
  );

  it.each(ficheros)('%s', (f) => {
    const usos = readFileSync(resolve(raiz, f), 'utf-8').match(PROHIBIDO) ?? [];
    expect(usos.filter((u) => !PERMITIDO[f]?.includes(u))).toEqual([]);
  });
});
