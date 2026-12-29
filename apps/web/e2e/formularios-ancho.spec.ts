import { expect, test, type Page } from '@playwright/test';

/** Un texto largo no saca los campos de su tarjeta (specs/036). */
const ANCHOS = [320, 375, 768, 1024, 1440, 1920];
const LARGO =
  'PREDNICORTONE 5 mg COMPRIMIDOS PARA PERROS Y GATOS, Caja de cartón con 3 Blísteres de 10 Comprimidos '
    .repeat(2)
    .slice(0, 150);

/** Lo que sobresale por la derecha de su tarjeta, y la página si se desplaza en horizontal. */
const sobresalen = (page: Page) =>
  page.evaluate(() => {
    const fuera = [...document.querySelectorAll('main section')].flatMap((s) =>
      [...s.querySelectorAll('select, input, button, label, li, li > span, p')]
        .filter((e) => !e.closest('.overflow-x-auto'))
        .filter((e) => e.getBoundingClientRect().right > s.getBoundingClientRect().right + 1)
        .map((e) => `${e.tagName} ${e.textContent?.slice(0, 40)}`),
    );
    if (document.documentElement.scrollWidth > window.innerWidth) fuera.push('página');
    return fuera;
  });

const movimiento = (id: number, o: object = {}) => ({
  id,
  fecha: '2026-10-03T10:00:00Z',
  cn: '570016',
  nombre: LARGO,
  lote: 'L'.repeat(60),
  caducidad: '2029-03-30',
  unidades: -1,
  motivoSiweb: 'sale_shipment',
  referencia: null,
  ...o,
});
const candidato = (n: number, o: object = {}) => ({
  tipo: 'VINCULO_SALIDA_IMPORTADA',
  id: `00000000-0000-4000-8000-00000000000${n}`,
  fecha: '2026-10-03',
  nombre: LARGO,
  lote: `LOTE-${n}`,
  unidades: 1,
  ...o,
});

test('justificar un movimiento con textos largos cabe en la tarjeta', async ({ page }) => {
  await page.route('**/api/movimientos-siweb', (r) =>
    r.fulfill({
      json: { corte: '2026-10-01', movimientos: [movimiento(7), movimiento(8, { unidades: 1 })] },
    }),
  );
  await page.route('**/api/movimientos-siweb/7/candidatos', (r) =>
    r.fulfill({
      json: { candidatos: [candidato(1), candidato(2), candidato(3, { tipo: 'VINCULO_RETIRADA' })] },
    }),
  );
  await page.route('**/api/movimientos-siweb/8/dispensaciones', (r) =>
    r.fulfill({
      json: {
        dispensaciones: [{ id: 'd', fecha: '2026-10-02', lote: 'L'.repeat(60), unidades: 1, anulada: false }],
      },
    }),
  );
  await page.goto('/pendientes');
  await page.getByLabel('Motivo').nth(0).selectOption('VINCULO');
  await page.getByLabel('Motivo').nth(1).selectOption('DEVOLUCION_CLIENTE');
  await expect(page.getByLabel('Dispensación devuelta')).toBeVisible();
  const venta = page.getByLabel('Venta', { exact: true });
  for (const width of ANCHOS) {
    await page.setViewportSize({ width, height: 800 });
    await venta.selectOption('');
    const antes = (await venta.boundingBox())?.width;
    await venta.selectOption({ index: 2 });
    expect((await venta.boundingBox())?.width, `ancho al elegir, ${width} px`).toBe(antes);
    expect(await sobresalen(page), `${width} px`).toEqual([]);
    // Lo elegido se lee entero fuera del desplegable, que corta el texto.
    await expect(page.getByText(/^Elegida: .* · 1 ud\. · lote LOTE-2 · importado$/)).toBeVisible();
  }
});

/** Pone una opción larga en cada desplegable de la pantalla y comprueba todos los anchos. */
const cabeEnTodosLosAnchos = async (page: Page) => {
  await expect(page.locator('main select').first()).toBeVisible();
  // El ancho propio de un campo depende de la letra del sistema: con una grande se detecta en cualquier equipo.
  await page.addStyleTag({ content: 'input { font-size: 24px !important }' });
  for (const width of ANCHOS) {
    await page.setViewportSize({ width, height: 800 });
    await page.locator('main select').evaluateAll((desplegables, t) => {
      for (const s of desplegables as HTMLSelectElement[]) s.add(new Option(t, 'larga'));
    }, LARGO);
    expect(await sobresalen(page), `${width} px`).toEqual([]);
  }
};

test.describe('una opción larga no ensancha los demás formularios', () => {
  test.beforeEach(({ page }) =>
    page.addInitScript(() => localStorage.setItem('mmx.devUser', 'dev-veterinaria')),
  );

  for (const ruta of ['/retiradas', '/recepciones', '/registros', '/analisis', '/asistente/historico'])
    test(ruta, async ({ page }) => {
      await page.goto(ruta);
      await cabeEnTodosLosAnchos(page);
    });

  test('nueva retirada', async ({ page }) => {
    await page.goto('/retiradas/nueva');
    await page.getByLabel(/^Código nacional/).fill('570016');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await cabeEnTodosLosAnchos(page);
  });

  test('revisión de una receta', async ({ page }) => {
    await page.goto('/recetas/manual/nueva');
    await page.getByTestId('alta-motivo').fill('Dispensada con la aplicación caída');
    await page.getByTestId('alta-custodia').fill('Archivador de recetas de octubre');
    await page.getByTestId('alta-continuar').click();
    await expect(page.getByRole('heading', { name: 'Revisión de datos' })).toBeVisible();
    await cabeEnTodosLosAnchos(page);
  });
});
