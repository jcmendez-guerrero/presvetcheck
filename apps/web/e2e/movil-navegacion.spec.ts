import { expect, test } from '@playwright/test';

/** La app en un teléfono: barra al pie, filtros plegados y campos que no amplían la página. */
test.use({ viewport: { width: 390, height: 844 } });

test('la barra al pie lleva a las pantallas del puesto y no tapa las acciones', async ({ page }) => {
  await page.goto('/');
  const barra = page.getByRole('navigation', { name: 'Accesos principales' });
  await expect(barra.getByRole('link')).toHaveText(['Inicio', 'Receta', 'Venta', 'Recepción', 'Pendientes']);
  // «Receta» se ve sin desplazarse.
  await expect(page.getByTestId('boton-receta')).toBeInViewport({ ratio: 1 });
  await barra.getByRole('link', { name: 'Pendientes' }).click();
  await expect(page).toHaveURL(/\/pendientes/);
  await expect(barra.getByRole('link', { name: 'Pendientes' })).toHaveAttribute('aria-current', 'page');

  await page.goto('/retiradas/nueva');
  const confirmar = (await page.getByRole('button', { name: 'Confirmar retirada' }).boundingBox())!;
  const caja = (await barra.boundingBox())!;
  const preguntar = (await page.getByTestId('asistente-abrir').boundingBox())!;
  expect(confirmar.y + confirmar.height).toBeLessThanOrEqual(caja.y);
  expect(preguntar.y + preguntar.height).toBeLessThanOrEqual(caja.y);
  expect(confirmar.x + confirmar.width).toBeLessThanOrEqual(preguntar.x);

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(barra).toBeHidden();
});

test('administración, sin permisos de mostrador, ve sus propias pantallas', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mmx.devUser', 'dev-admin'));
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Accesos principales' }).getByRole('link')).toHaveText([
    'Inicio',
    'Registros',
    'Retiradas',
    'Lotes',
    'Ajustes',
  ]);
});

test('los filtros se pliegan y avisan de los que están puestos', async ({ page }) => {
  await page.goto('/retiradas');
  await expect(page.getByLabel('Lote')).toBeHidden();
  await page.getByRole('button', { name: 'Mostrar filtros' }).click();
  await page.getByLabel('Lote').fill('A1');
  await page.getByRole('button', { name: 'Ocultar filtros (1)' }).click();
  await expect(page.getByLabel('Lote')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Mostrar filtros (1)' })).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByLabel('Lote')).toBeVisible();
});

test('el buscador y el tema están a mano', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Buscar o saltar a pantalla', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Ir a una pantalla' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Abrir menú de navegación' }).click();
  await page.getByRole('radio', { name: 'Tema oscuro' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

for (const ruta of ['/recetas/nueva', '/registros', '/retiradas/nueva', '/vademecum', '/informe-anual'])
  test(`los campos de ${ruta} tienen letra de 16 px o más`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mmx.devUser', 'dev-veterinaria'));
    await page.goto(ruta);
    await expect(page.locator('main').locator('input, select').first()).toBeAttached();
    const pequenos = await page
      .locator('main')
      .locator('input:not([type=checkbox], [type=radio], [type=file]), select, textarea')
      .evaluateAll((es) =>
        es.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.outerHTML.slice(0, 90)),
      );
    expect(pequenos).toEqual([]);
  });
