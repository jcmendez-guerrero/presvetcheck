import { expect, test } from '@playwright/test';

/**
 * specs/016: en modo formación, un producto sin stock hoy pero vendido en la fecha original se dispensa (no se
 * propone pedirlo) y se vincula al ticket ya cobrado. Siweb360 es el simulado de e2e/siweb-stub.mjs.
 */
test('modo formación: sin stock hoy, se dispensa y se vincula el ticket ya cobrado', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('boton-receta').click();
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64',
  );
  await page
    .getByTestId('subir-receta')
    .setInputFiles({ name: 'receta.png', mimeType: 'image/png', buffer: png });
  await page.getByTestId('enviar-receta').click();

  await expect(page.getByRole('heading', { name: 'Revisión de datos' })).toBeVisible();
  await expect(page.getByText('570016', { exact: true })).toBeVisible();
  await page.getByTestId('especie').selectOption('14');
  await page.getByTestId('firma').check();
  await page.getByTestId('comprobado').check();
  await page.getByRole('checkbox', { name: /Modo formación/ }).check();
  await page.getByTestId('evaluar').click();

  await expect(page.getByRole('heading', { name: 'Resultado' })).toBeVisible();
  await expect(page.getByText(/se ha comprobado la venta del/)).toBeVisible();
  await expect(page.locator('[data-decision="DISPENSAR"]').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Añadir a lista de pedido/ })).toHaveCount(0);
  await expect(page.getByText('(entregado)')).toHaveCount(0);
  await page.getByTestId('dispensar-1').click();

  await expect(page.getByTestId('campo-escaneo')).toBeVisible();
  await expect(page.getByTestId('lote-recomendado')).toHaveCount(0);
  await page.getByTestId('campo-escaneo').fill('01084700057001681730123110F-2030');
  await page.getByTestId('campo-escaneo').press('Enter');
  await expect(page.getByLabel('Lote').first()).toHaveValue('F-2030');
  await page.getByTestId('confirmar-dispensacion').click();
  await expect(page.getByRole('heading', { name: 'Dispensación registrada' })).toBeVisible();

  // Ticket ya emitido y «Pagado» (7001 en las muestras): se vincula y se consulta.
  await page.getByLabel('Número o ID de ticket').fill('7001');
  await page.getByRole('button', { name: 'Vincular ticket' }).click();
  await expect(page.getByText('Ticket vinculado a la receta correctamente.')).toBeVisible();
  await page.getByRole('button', { name: 'Ver conciliación del ticket' }).click();
  await expect(page.getByRole('dialog')).toContainText('570016');
});
