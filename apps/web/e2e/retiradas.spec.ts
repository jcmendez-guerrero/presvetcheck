import { expect, test } from '@playwright/test';

/** Retirada de medicamentos con albarán (specs/018): alta, albarán original sin «Copia» y reaperturas con «Copia». */
test('la empleada registra una retirada de un caducado y obtiene su albarán', async ({ page }) => {
  await page.goto('/retiradas/nueva');
  await expect(page.getByRole('heading', { name: 'Nueva retirada de medicamentos' })).toBeVisible();

  await page.getByLabel(/^Código nacional/).fill('570016');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page.getByText(/CLAVUBAY/i).first()).toBeVisible();
  await page.getByLabel(/^Lote/).fill('CLV-2611');
  await page.getByLabel(/^Caducidad/).fill('2026-11');
  await page.getByLabel(/^Unidades/).fill('1');
  await page.getByLabel(/^Motivo/).selectOption('CADUCADO');
  await page.getByLabel('Actualizar stock en Siweb360').uncheck();
  await page.getByRole('button', { name: 'Confirmar retirada' }).click();

  await expect(page.getByRole('heading', { name: 'Retirada registrada' })).toBeVisible();
  await expect(page.getByText(/Albarán RET-\d{4}-\d{4} registrado/)).toBeVisible();
  // Línea sin marcar: recordatorio para darla de baja a mano.
  await expect(page.getByText('Da de baja a mano en Siweb360')).toBeVisible();

  await page.getByRole('button', { name: 'Ver e imprimir el albarán' }).click();
  await expect(page.getByRole('heading', { name: 'Albarán de retirada de medicamentos' })).toBeVisible();
  await expect(page.getByText('CLV-2611')).toBeVisible();
  await expect(page.getByText('COPIA', { exact: true })).toHaveCount(0);

  // Cualquier otra apertura del mismo albarán es una copia.
  await page.goto(page.url().split('?')[0]!);
  await expect(page.getByText('COPIA', { exact: true })).toBeVisible();
});
