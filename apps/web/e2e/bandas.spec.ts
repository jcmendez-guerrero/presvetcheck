import { expect, test, type Locator, type Page } from '@playwright/test';
import { recetaHastaResultado, SUSTITUCION } from './helpers';

/** Bandas fijas de sustitución y psicótropo (specs/023, FR-019 y FR-023). No dispensa: `humo.spec.ts` usa la misma receta. */
const NOMBRE_LARGO =
  'MEDICAMENTO DE EJEMPLO 100 mg/ml SOLUCIÓN INYECTABLE PARA BOVINO, PORCINO, PERROS Y GATOS, 1 vial de 100 ml';
const bajo = async (l: Locator) => {
  const caja = (await l.boundingBox())!;
  return caja.y + caja.height;
};

/** Con Mayús+Tab el navegador sube la página: el control enfocado tiene que quedar a la vista bajo las bandas. */
async function esperarFocoALaVista(page: Page, banda: Locator) {
  const controles = page.locator('main').locator('input, select, textarea, button').locator('visible=true');
  await controles.last().focus();
  let vistos = 0;
  for (let i = 1; i < (await controles.count()); i++) {
    await page.keyboard.press('Shift+Tab');
    const foco = page.locator('main :focus');
    if (!(await foco.count())) break;
    expect((await foco.boundingBox())!.y).toBeGreaterThanOrEqual((await bajo(banda)) - 1);
    vistos++;
  }
  expect(vistos).toBeGreaterThan(0);
}

for (const [width, height] of [
  [1280, 800],
  [1280, 500],
  [375, 800],
] as const)
  test(`la banda de sustitución se queda bajo la cabecera y no tapa el foco (${width} × ${height})`, async ({
    page,
  }) => {
    await page.route('**/api/sustituciones/x', (r) =>
      r.fulfill({
        json: {
          ...SUSTITUCION,
          prescrito: { ...SUSTITUCION.prescrito, nombre: NOMBRE_LARGO },
          sustituto: { ...SUSTITUCION.sustituto, nombre: NOMBRE_LARGO },
        },
      }),
    );
    await page.setViewportSize({ width, height });
    await page.goto('/sustituciones/x');
    const banda = page.locator('[data-banda="sustitucion"]');
    await expect(banda).toBeVisible();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    const cabecera = await bajo(page.locator('header').first());
    await expect.poll(async () => Math.round((await banda.boundingBox())!.y - cabecera)).toBe(8);
    // La banda y la cabecera dejan libre al menos media pantalla.
    expect(await bajo(banda)).toBeLessThanOrEqual(height / 2);
    await esperarFocoALaVista(page, banda);
  });

test('en la sustitución de un psicótropo se ven las dos bandas al desplazar', async ({ page }) => {
  await recetaHastaResultado(page);
  await page.route('**/api/sustituciones/x', (r) => r.fulfill({ json: SUSTITUCION }));
  await page.route('**/api/recetas/*/evaluar', async (r) => {
    const respuesta = await r.fetch();
    const datos = (await respuesta.json()) as { lineas: { resultado: { evidencias: object } }[] };
    for (const l of datos.lineas) Object.assign(l.resultado.evidencias, { psicotropo: true });
    await r.fulfill({ response: respuesta, json: datos });
  });
  const ruta = new URL(page.url()).pathname.replace('/resultado', '/dispensar/1');
  for (const [width, height] of [
    [1280, 800],
    [640, 360],
    [375, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`${ruta}?sustitucion=x`);
    const psicotropo = page.locator('[data-banda="psicotropo"]');
    const sustitucion = page.locator('[data-banda="sustitucion"]');
    await expect(psicotropo).toBeVisible();
    await expect(sustitucion).toBeVisible();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    const cabecera = await bajo(page.locator('header').first());
    await expect.poll(async () => Math.round((await psicotropo.boundingBox())!.y - cabecera)).toBe(8);
    expect((await sustitucion.boundingBox())!.y).toBeGreaterThanOrEqual(await bajo(psicotropo));
    await esperarFocoALaVista(page, sustitucion);
  }
});
