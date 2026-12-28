import { expect, test } from '@playwright/test';

/** Movimientos de Siweb360 sin justificar: vincular a una salida importada (specs/035). */
test('una salida de Siweb360 se vincula a una salida importada', async ({ page }) => {
  let guardada: unknown = null;
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  await page.route('**/api/movimientos-siweb', (r) =>
    r.fulfill({
      json: {
        corte: '2026-10-01',
        movimientos: guardada
          ? []
          : [
              {
                id: 7,
                fecha: '2026-10-03T10:00:00Z',
                cn: '570016',
                nombre: 'CLAVUBAY',
                lote: null,
                caducidad: null,
                unidades: -1,
                motivoSiweb: 'sale_shipment',
                referencia: null,
              },
            ],
      },
    }),
  );
  const candidato = (n: number, o: object) => ({
    tipo: 'VINCULO_SALIDA_IMPORTADA',
    id: id(n),
    fecha: '2026-10-03',
    nombre: 'CLAVUBAY',
    lote: `L-${n}`,
    unidades: null,
    ...o,
  });
  await page.route('**/api/movimientos-siweb/7/candidatos', (r) =>
    r.fulfill({
      json: {
        candidatos: [
          candidato(1, { unidades: 2 }),
          candidato(2, { unidadesTexto: '20 comprimidos' }),
          candidato(3, { unidadesTexto: null }),
        ],
      },
    }),
  );
  await page.route('**/api/movimientos-siweb/7/justificar', async (r) => {
    guardada = r.request().postDataJSON();
    await r.fulfill({ json: {} });
  });
  await page.goto('/pendientes');
  await page.getByLabel('Motivo').selectOption('VINCULO');
  const venta = page.getByLabel('Venta', { exact: true });
  await expect(venta.locator('option')).toHaveText([
    'Elige una',
    /CLAVUBAY · 2 ud\. · lote L-1 · importado$/,
    /CLAVUBAY · 20 comprimidos · lote L-2 · importado$/,
    /CLAVUBAY · cantidad sin indicar · lote L-3 · importado$/,
  ]);
  await venta.selectOption(id(1));
  await page.getByLabel('Nota').fill('Venta importada');
  await page.getByRole('button', { name: 'Guardar justificación' }).click();
  await expect(page.getByText('No hay movimientos por justificar.')).toBeVisible();
  expect(guardada).toEqual({
    tipo: 'VINCULO_SALIDA_IMPORTADA',
    salidaImportadaId: id(1),
    nota: 'Venta importada',
  });
});
