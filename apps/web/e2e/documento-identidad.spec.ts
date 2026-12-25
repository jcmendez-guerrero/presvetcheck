import { expect, test } from '@playwright/test';

/** Pedido online con DNI, NIE u otro documento (specs/023). Las respuestas de la API se simulan. */
test('venta online: un DNI con la letra mal no deja confirmar; un pasaporte, sí', async ({ page }) => {
  let enviado: { propietario: unknown } | null = null;
  await page.route('**/api/venta/comprobar?*', (r) =>
    r.fulfill({
      json: {
        presentacion: { cn: '570025', nombre: 'MEDICAMENTO DE PRUEBA' },
        medicamento: { nombre: 'MEDICAMENTO DE PRUEBA', receta: false, especies: ['Perros'] },
        incidencias: [],
        permitido: true,
        propuesta: null,
      },
    }),
  );
  await page.route('**/api/dispensaciones', (r) => {
    enviado = r.request().postDataJSON();
    return r.fulfill({ status: 201, json: { dispensaciones: [], recordatorioTpv: [] } });
  });
  await page.goto('/venta?canal=online');
  await page.getByRole('textbox', { name: 'Código nacional', exact: true }).fill('570025');
  await page.getByRole('button', { name: 'Comprobar' }).click();
  await page.getByRole('button', { name: 'Añadir envase a mano' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill('Cliente de prueba');
  await page.getByLabel('Móvil').fill('600111222');
  await page.getByLabel('Dirección de entrega').fill('Calle de prueba 1');

  const numero = page.getByLabel('Número de documento');
  const tipo = page.getByLabel('Tipo de documento');
  const confirmar = page.getByRole('button', { name: 'Confirmar venta' });
  await numero.fill('12345678A');
  await expect(page.getByText('El DNI no es correcto')).toBeVisible();
  await expect(confirmar).toBeDisabled();
  await tipo.selectOption('OTRO');
  await expect(confirmar).toBeDisabled();
  await numero.fill('AB123456');
  if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA, fullPage: true });
  await expect(confirmar).toBeEnabled();
  await confirmar.click();
  await expect(page.getByText('Venta registrada')).toBeVisible();
  expect(enviado!.propietario).toMatchObject({ dni: 'AB123456', tipoDocumento: 'OTRO' });
});
