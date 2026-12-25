import { expect, test, type Page } from '@playwright/test';
import { auditarPantalla, recetaHastaResultado } from './helpers';

/**
 * Dispensación fraccionada (specs/031, quickstart A, B, B2 y C) con la API real y las existencias de demostración:
 * 0 cajas de BENAZECARE, 10 comprimidos sueltos y 2 blísteres de 14. CIMAVet autoriza «1 blister de 14 comprimidos».
 */
async function recetaSinCajas(page: Page) {
  await recetaHastaResultado(page, {
    enRevision: async () => {
      // Número propio: la receta de demostración puede constar ya como dispensada por otra prueba.
      await page.getByLabel(/^Nº de receta/).fill(`FRAC-${Date.now()}`);
      await page.getByRole('button', { name: 'Cambiar' }).click();
      await page.getByLabel('Buscar medicamento').fill('BENAZECARE');
      await page.getByTestId('elegir-570361').click();
      await page.getByLabel(/^Nº de envases/).fill('1');
      await expect(page.getByTestId('stock-revision')).toHaveText(
        'Sin envases completos. En fracción: comprimido, 10 · blíster 14 comprimidos, 2',
      );
    },
  });
  await expect(page.getByTestId('formatos-fraccion')).toBeVisible();
}

const registrar = (page: Page) => page.getByTestId('confirmar-dispensacion');

test('A: sin cajas, se registra un blíster y la receta queda cerrada', async ({ page }) => {
  await recetaSinCajas(page);
  const formatos = page.getByTestId('formatos-fraccion').getByRole('listitem');
  await expect(formatos).toHaveCount(2);
  await expect(formatos.nth(1)).toContainText('blíster 14 comprimidos: 2');
  await expect(page.getByRole('button', { name: /Pedir|Sustituir/ })).toHaveCount(0);
  expect(await auditarPantalla(page)).toEqual([]);

  await page.getByTestId('dispensar-fraccion-1').click();
  await expect(page.getByTestId('fraccion')).toBeChecked();
  await expect(page.getByTestId('fraccion')).toBeDisabled();
  await expect(registrar(page)).toBeDisabled();
  await expect(
    page.getByText(/^Falta: el formato, la cantidad, el lote, el motivo, el acuerdo/),
  ).toBeVisible();

  await page.getByTestId('formato-0').selectOption({ label: 'blíster 14 comprimidos (hay 2)' });
  await expect(page.getByTestId('lote-0')).toHaveValue('BNZ-BLI-2709');
  await expect(page.getByText('Entrega el blíster intacto.')).toBeVisible();
  // La receta es de 1 caja de 28: tres blísteres la superan.
  await page.getByTestId('cantidad-0').fill('3');
  await expect(page.getByText('Supera lo recetado: son 42 y la receta indica 28.')).toBeVisible();
  await page.getByTestId('cantidad-0').fill('1');
  // Motivo y acuerdo, con el teclado.
  await page.getByLabel('Es lo que requiere el tratamiento').focus();
  await page.keyboard.press('Space');
  await page.getByLabel('El propietario está de acuerdo en llevarse una fracción').focus();
  await page.keyboard.press('Space');
  await expect(page.getByText(/quedará marcada para que la revise/)).toHaveCount(0);
  await registrar(page).click();

  await expect(page.getByRole('heading', { name: 'Dispensación registrada' })).toBeVisible();
  await expect(page.getByText(/Cobra: blíster 14 comprimidos, DEMO-0001-CN570361-V2, 1/)).toBeVisible();

  // Otra entrega con la misma receta se rechaza.
  const recetaId = /recetas\/([0-9a-f-]{36})/.exec(page.url())![1];
  const otra = await page.request.post('/api/dispensaciones', {
    headers: { 'x-dev-user': 'dev-empleado' },
    data: {
      conReceta: true,
      recetaId,
      lineaOrden: 1,
      cn: '570361',
      envases: [{ lote: 'X', caducidad: '2067-09-30', unidades: 1, metodoCaptura: 'manual' }],
    },
  });
  expect(otra.status()).toBe(409);
});

test('B: si el propietario no quiere la fracción, se propone la siguiente opción', async ({ page }) => {
  await recetaSinCajas(page);
  await page.getByTestId('sin-fraccion-1').click();
  await expect(page.getByTestId('formatos-fraccion')).toHaveCount(0);
  await expect(page.getByTestId('dispensar-fraccion-1')).toHaveCount(0);
  await page.getByRole('button', { name: 'Volver a ofrecer la fracción' }).click();
  await expect(page.getByTestId('formatos-fraccion')).toBeVisible();
});

test('B2 y C, en móvil: dos formatos con aviso de fracción distinta', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await recetaSinCajas(page);
  await page.getByTestId('dispensar-fraccion-1').click();
  await page.getByTestId('formato-0').selectOption({ label: 'blíster 14 comprimidos (hay 2)' });
  await page.getByTestId('cantidad-0').fill('1');
  await page.getByRole('button', { name: 'Añadir otro lote o formato' }).click();
  await page.getByTestId('formato-1').selectOption({ label: 'comprimido (hay 10)' });
  await page.getByTestId('cantidad-1').fill('11');
  await expect(page.getByText('En Siweb360 constan 10. Compruébalo antes de seguir.')).toBeVisible();
  await page.getByTestId('cantidad-1').fill('4');
  await expect(page.getByText(/quedará marcada para que la revise/)).toBeVisible();
  await page.getByLabel('Lo pide el propietario').check();
  await page.getByLabel('El propietario está de acuerdo en llevarse una fracción').check();
  expect(await auditarPantalla(page)).toEqual([]);
  await registrar(page).click();
  await expect(page.getByText(/Cobra: blíster 14 comprimidos, .*, 1/)).toBeVisible();
  await expect(page.getByText(/Cobra: comprimido, .*, 4/)).toBeVisible();
});

test('relación de productos: se clasifica el dudoso como fracción', async ({ page }) => {
  // La demostración no tiene Siweb360: se simulan sus respuestas.
  const productos = [
    {
      variantId: 1,
      sku: 'P-CN570361',
      nombre: 'BENAZECARE 14',
      tipo: 'caja',
      formato: null,
      contenido: null,
    },
    {
      variantId: 2,
      sku: 'P-CN570361-V1',
      nombre: 'BENAZECARE suelto',
      tipo: null,
      formato: null,
      contenido: null,
    },
  ];
  await page.route('**/api/admin/mapeo-siweb/resolver', (r) =>
    r.fulfill({ json: { estado: 'MAPEADO', variantes: [{ variantId: 1, sku: 'P-CN570361' }], productos } }),
  );
  await page.route('**/api/admin/mapeo-siweb', (r) => {
    const { variantId, tipo, formato, contenido } = r.request().postDataJSON();
    Object.assign(
      productos.find((p) => p.variantId === variantId)!,
      { tipo, formato, contenido },
    );
    return r.fulfill({ json: {} });
  });
  await page.addInitScript(() => localStorage.setItem('mmx.devUser', 'dev-admin'));
  await page.goto('/admin');
  await page.getByRole('tab', { name: 'Siweb360', exact: true }).click();
  await page.getByLabel('Código nacional').fill('570361');
  await page.getByRole('button', { name: 'Buscar en Siweb360' }).click();
  const dudoso = page.getByRole('group', { name: 'BENAZECARE suelto' });
  await expect(dudoso).toContainText('¿Es la caja o una fracción?');
  await expect(page.getByRole('button', { name: 'Guardar BENAZECARE suelto' })).toBeDisabled();
  await dudoso.getByLabel('Fracción').check();
  await dudoso.getByLabel('Formato', { exact: true }).fill('comprimido');
  await dudoso.getByLabel(/^Unidades por formato/).fill('1');
  expect(await auditarPantalla(page)).toEqual([]);
  await page.getByRole('button', { name: 'Guardar BENAZECARE suelto' }).click();
  await expect(dudoso).toContainText('Fracción: comprimido');
});
