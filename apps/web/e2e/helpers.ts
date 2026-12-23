/**
 * Utilidades compartidas para pruebas E2E en Playwright
 * PresVetCheck - Mundo Mascotix
 */
import { expect, type Locator, type Page } from '@playwright/test';

export interface BoundingBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Calcula si dos cajas delimitadoras colisionan en el plano 2D.
 * Se aplica una tolerancia de 1px para evitar falsos positivos por redondeo de bordes adyacentes.
 */
export function doBoxesCollide(a: BoundingBox, b: BoundingBox, tolerance = 1): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) {
    return false;
  }
  const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return xOverlap > tolerance && yOverlap > tolerance;
}

/**
 * Parsea colores en formato rgb(...), rgba(...) o hexadecimal (#hex).
 */
export function parseColor(color: string): { r: number; g: number; b: number; a: number } {
  const c = color.trim().toLowerCase();
  if (c.startsWith('#')) {
    const hex = c.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0]! + hex[0]!, 16),
        g: parseInt(hex[1]! + hex[1]!, 16),
        b: parseInt(hex[2]! + hex[2]!, 16),
        a: 1,
      };
    }
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: hex.length >= 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    };
  }

  const match = c.match(
    /rgba?\s*\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)(?:\s*[/,]\s*([\d.]+))?\s*\)/,
  );
  if (match && match[1] && match[2] && match[3]) {
    return {
      r: parseFloat(match[1]),
      g: parseFloat(match[2]),
      b: parseFloat(match[3]),
      a: match[4] !== undefined ? parseFloat(match[4]) : 1,
    };
  }

  const oklchMatch = c.match(/oklch\s*\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)/);
  if (oklchMatch && oklchMatch[1] && oklchMatch[3] && oklchMatch[4]) {
    let L = parseFloat(oklchMatch[1]);
    if (oklchMatch[2] === '%') L /= 100;
    const C = parseFloat(oklchMatch[3]);
    const H = parseFloat(oklchMatch[4]);
    const hRad = (H * Math.PI) / 180;
    const a = C * Math.cos(hRad);
    const b = C * Math.sin(hRad);

    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const rLin = +4.0767434721 * l - 3.3077115913 * m + 0.2309699292 * s;
    const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

    const toGamma = (v: number) => {
      const clamped = Math.max(0, Math.min(1, v));
      return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    };

    let alpha = 1;
    if (oklchMatch[5]) {
      const aVal = oklchMatch[5];
      alpha = aVal.endsWith('%') ? parseFloat(aVal) / 100 : parseFloat(aVal);
    }

    return {
      r: Math.round(toGamma(rLin) * 255),
      g: Math.round(toGamma(gLin) * 255),
      b: Math.round(toGamma(bLin) * 255),
      a: alpha,
    };
  }

  return { r: 0, g: 0, b: 0, a: 1 };
}

/**
 * Convierte un canal de color sRGB a espacio lineal según fórmula WCAG 2.1 / ITU-R BT.709
 */
export function sRGBtoLinear(c: number): number {
  const norm = c / 255;
  return norm <= 0.04045 ? norm / 12.92 : Math.pow((norm + 0.055) / 1.055, 2.4);
}

/**
 * Calcula la luminancia relativa según fórmula estándar WCAG 2.1
 * https://www.w3.org/TR/WCAG21/#dfn-relative-luminance
 */
export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * sRGBtoLinear(r) + 0.7152 * sRGBtoLinear(g) + 0.0722 * sRGBtoLinear(b);
}

/**
 * Calcula el ratio de contraste entre dos luminancias relativas (1:1 a 21:1).
 */
export function contrastRatio(lum1: number, lum2: number): number {
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Mezcla un color en primer plano con canal alfa sobre un color de fondo opaco.
 */
export function compositeColor(
  fg: { r: number; g: number; b: number; a: number },
  bg: { r: number; g: number; b: number; a: number },
): { r: number; g: number; b: number } {
  const alpha = fg.a;
  return {
    r: Math.round(fg.r * alpha + bg.r * (1 - alpha)),
    g: Math.round(fg.g * alpha + bg.g * (1 - alpha)),
    b: Math.round(fg.b * alpha + bg.b * (1 - alpha)),
  };
}

/** La fila entera está resaltada (specs/025, FR-003): otro fondo y una línea a 3:1 o más en todas sus celdas. */
export async function esperarFilaResaltada(fila: Locator, fondoNormal: string) {
  const luz = (c: string) => {
    const { r, g, b } = parseColor(c);
    return relativeLuminance(r, g, b);
  };
  const { fondo, celdas } = await fila.evaluate((tr) => ({
    fondo: getComputedStyle(tr).backgroundColor,
    celdas: [...tr.children].map((c) => ({
      fondo: getComputedStyle(c).backgroundColor,
      linea: getComputedStyle(c).boxShadow,
    })),
  }));
  expect(fondo).not.toBe(fondoNormal);
  expect(parseColor(fondo).a).toBe(1);
  for (const c of celdas) {
    expect(c.linea).toMatch(/^rgb\(.* 0px 2px .*inset.* 0px -2px .*inset$/);
    expect(contrastRatio(luz(c.linea), luz(fondo))).toBeGreaterThanOrEqual(3);
    expect([fondo, 'rgba(0, 0, 0, 0)']).toContain(c.fondo);
  }
}
export const fondoDe = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);

/**
 * Audita la pantalla visible (specs/023, D13) y devuelve cada incumplimiento con su elemento: contraste, letra de
 * 12 px (14 px en campos y celdas), controles de 44 × 44 px y desplazamiento horizontal.
 */
export async function auditarPantalla(page: Page): Promise<string[]> {
  const { textos, tamanos, sobra } = await page.evaluate(() => {
    const lienzo = document.createElement('canvas');
    lienzo.width = lienzo.height = 1;
    const ctx = lienzo.getContext('2d', { willReadFrequently: true })!;
    // El navegador resuelve cualquier formato de color (oklab, color-mix…) al pintarlo.
    const rgba = (color: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return { r: r!, g: g!, b: b!, a: a! / 255 };
    };
    const nombre = (el: Element) => {
      const id = el.getAttribute('data-testid') ?? el.id;
      const texto = (el.textContent?.trim() || el.getAttribute('aria-label') || '').slice(0, 40);
      return `<${el.tagName.toLowerCase()}${id ? ` ${id}` : ''}> «${texto}» [${String(el.getAttribute('class') ?? '').slice(0, 70)}]`;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      return (
        r.width > 1 && r.height > 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      );
    };
    const desactivado = (el: Element) => !!el.closest(':disabled, [aria-disabled="true"], [inert]');
    const CAMPO = 'input:not([type=checkbox], [type=radio], [type=file]), select, textarea';

    const textos = [];
    for (const el of document.body.querySelectorAll('*')) {
      const campo = el.matches(CAMPO);
      const propio = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
      if ((!campo && !propio) || el.closest('option, script, style, svg') || !visible(el)) continue;
      const cs = getComputedStyle(el);
      const fondos = [];
      for (let p: Element | null = el; p; p = p.parentElement) {
        const f = rgba(getComputedStyle(p).backgroundColor);
        if (f.a > 0) fondos.push(f);
        if (f.a === 1) break;
      }
      textos.push({
        nombre: nombre(el),
        color: rgba(cs.color),
        fondos,
        px: parseFloat(cs.fontSize),
        negrita: Number(cs.fontWeight) >= 700,
        minimo: campo || el.matches('td') ? 14 : 12,
        desactivado: desactivado(el),
      });
    }

    const tamanos: string[] = [];
    const CONTROL =
      'a[href], button, input:not([type=hidden]), select, textarea, summary, label:has(input[type=file]), [role=button], [role=option], [role=radio]';
    for (const el of document.body.querySelectorAll(CONTROL)) {
      if (!visible(el)) continue;
      // Un enlace dentro de un texto no puede medir 44 px sin separar las líneas (excepción de WCAG 2.5.8).
      if (el.matches('a') && getComputedStyle(el).display === 'inline') continue;
      let { left, top, right, bottom } = el.getBoundingClientRect();
      const etiqueta = el.matches('[type=checkbox], [type=radio]') && (el as HTMLInputElement).labels?.[0];
      if (etiqueta) {
        const e = etiqueta.getBoundingClientRect();
        [left, top] = [Math.min(left, e.left), Math.min(top, e.top)];
        [right, bottom] = [Math.max(right, e.right), Math.max(bottom, e.bottom)];
      }
      const [an, al] = [right - left, bottom - top];
      if (an < 43.5 || al < 43.5) tamanos.push(`tamaño ${an.toFixed(0)}×${al.toFixed(0)}: ${nombre(el)}`);
    }
    return {
      textos,
      tamanos,
      sobra: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

  const fallos = sobra > 0 ? [`desplazamiento horizontal de ${sobra} px`] : [];
  for (const t of textos) {
    if (t.px < t.minimo) fallos.push(`letra de ${t.px} px (mínimo ${t.minimo}): ${t.nombre}`);
    if (t.desactivado) continue;
    let fondo = { r: 255, g: 255, b: 255, a: 1 };
    for (const f of t.fondos.reverse()) fondo = { ...compositeColor(f, fondo), a: 1 };
    const texto = compositeColor(t.color, fondo);
    const ratio = contrastRatio(
      relativeLuminance(texto.r, texto.g, texto.b),
      relativeLuminance(fondo.r, fondo.g, fondo.b),
    );
    const grande = t.px >= 24 || (t.px >= 18.66 && t.negrita);
    if (ratio < (grande ? 3 : 4.5)) fallos.push(`contraste ${ratio.toFixed(2)}: ${t.nombre}`);
  }
  return [...new Set([...fallos, ...tamanos])];
}

/** Receta de demostración (EXTRACTOR=fake) hasta el resultado, con la API real. Sin firma no es conforme. */
export async function recetaHastaResultado(
  page: Page,
  { firma = true, enRevision }: { firma?: boolean; enRevision?: () => Promise<void> } = {},
) {
  await page.goto('/recetas/nueva');
  await page.getByTestId('subir-receta').setInputFiles({
    name: 'receta.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await page.getByTestId('enviar-receta').click();
  await expect(page.getByRole('heading', { name: 'Revisión de datos' })).toBeVisible();
  await enRevision?.();
  await page.getByTestId('especie').selectOption('14');
  if (firma) await page.getByTestId('firma').check();
  await page.getByTestId('comprobado').check();
  await page.getByTestId('evaluar').click();
  if (!firma) await page.getByRole('button', { name: 'Continuar igualmente' }).click();
  await expect(page.getByRole('heading', { name: 'Resultado' })).toBeVisible();
}

/** Sustitución en curso, sin datos reales, para las pantallas que la muestran. */
export const SUSTITUCION = {
  id: 'x',
  estado: 'PROPUESTA',
  modo: 'POST',
  cnPropuesto: '570017',
  puedeDispensar: false,
  prescrito: { cn: '570016', nombre: 'Medicamento prescrito' },
  sustituto: { cn: '570017', nombre: 'Medicamento sustituto', laboratorio: 'Laboratorio' },
  plantillaAvisoVeterinario: 'Texto de aviso al veterinario.',
  etiqueta: 'Etiqueta',
  recetaId: '00000000-0000-4000-8000-000000000009',
  lineaOrden: 1,
  equivalencia: null,
};
