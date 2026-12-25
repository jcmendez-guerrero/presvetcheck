import { expect, test, type Page } from '@playwright/test';
import { auditarPantalla } from './helpers';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);

/** Confirmar o quitar los medicamentos detectados (specs/032), con la API real y EXTRACTOR=fake. */
async function hastaRevision(page: Page, demo = 'demo-dos-medicamentos') {
  await page.goto('/recetas/nueva');
  await page.locator('select').filter({ hasText: 'demo-dos-medicamentos' }).selectOption(demo);
  await page.getByTestId('subir-receta').setInputFiles({ name: 'r.png', mimeType: 'image/png', buffer: PNG });
  await page.getByTestId('enviar-receta').click();
  await expect(page.getByRole('heading', { name: 'Revisión de datos' })).toBeVisible();
  // Otro número en cada prueba: con el mismo, la segunda sería una receta duplicada.
  await page
    .getByLabel(/^Nº de receta/)
    .first()
    .fill(`MED-${test.info().title.length}`);
  await page.getByTestId('especie').selectOption('14');
  await page.getByTestId('firma').check();
  await page.getByTestId('comprobado').check();
}
const opciones = (page: Page) => page.locator('input[name^="en-receta-"]');
const pregunta = (page: Page, n: number) =>
  page.getByRole('group', { name: `¿Está el medicamento ${n} en la receta?` });
const responder = (page: Page, n: number, r: 'Está en la receta' | 'No está en la receta') =>
  pregunta(page, n).getByRole('radio', { name: r, exact: true }).check();
const tarjeta = (page: Page, n: number) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: new RegExp(`^Medicamento ${n}`) }) });
const resultado = async (page: Page) => {
  await page.getByTestId('evaluar').click();
  await expect(page.getByRole('heading', { name: 'Resultado' })).toBeVisible();
};
const entregarPrimero = async (page: Page) => {
  await page.getByTestId('dispensar-1').click();
  await page.getByTestId('campo-escaneo').fill('01084700057001681766113010CLV-2611');
  await page.getByTestId('campo-escaneo').press('Enter');
  await expect(page.getByLabel('Lote').first()).toHaveValue('CLV-2611');
  await page.getByTestId('confirmar-dispensacion').click();
  await expect(page.getByRole('heading', { name: 'Dispensación registrada' })).toBeVisible();
};
const noLoQuiere = (page: Page, n: number) =>
  tarjeta(page, n).getByRole('button', { name: 'El propietario no lo quiere' });

test('quita el medicamento leído por error', async ({ page }) => {
  await hastaRevision(page);
  await expect(page.getByText('Se han detectado 2 medicamentos')).toBeVisible();
  await expect(opciones(page).and(page.locator(':checked'))).toHaveCount(0);

  // Sin responder no se llama a la API: se dice cuál falta y recibe el foco.
  let llamadas = 0;
  await page.route('**/comprobar', (r) => (llamadas++, r.continue()));
  await responder(page, 1, 'Está en la receta');
  await page.getByTestId('evaluar').click();
  await expect(page.getByText('Falta indicar si está en la receta: medicamento 2.')).toBeVisible();
  await expect(pregunta(page, 2).getByRole('radio').first()).toBeFocused();
  await expect(pregunta(page, 2)).toContainText('Elige una de las dos opciones.');
  await expect(page.getByAltText(/receta/i).first()).toBeInViewport();
  expect(await auditarPantalla(page)).toEqual([]);
  expect(llamadas).toBe(0);

  const guardado = page.waitForResponse(
    (r) => r.url().endsWith('/confirmacion') && !!r.request().postData()?.includes('"enReceta":false'),
  );
  await responder(page, 2, 'No está en la receta');
  await expect(tarjeta(page, 2)).toContainText('Quitado: Adoeqmina');
  await expect(tarjeta(page, 2).getByLabel('Buscar medicamento')).toHaveCount(0);
  await guardado;
  await page.reload();
  await expect(
    pregunta(page, 1).getByRole('radio', { name: 'Está en la receta', exact: true }),
  ).toBeChecked();
  await expect(pregunta(page, 2).getByRole('radio', { name: 'No está en la receta' })).toBeChecked();

  await expect(tarjeta(page, 2)).toContainText(/Quitado por Empleada de prueba el \d/);

  await page.getByTestId('comprobado').check();
  await resultado(page);
  await expect(tarjeta(page, 1)).toBeVisible();
  await expect(tarjeta(page, 2)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'El propietario no lo quiere' })).toHaveCount(0);
});

test('si el borrador no se guarda se avisa enseguida, y se reintenta', async ({ page }) => {
  await hastaRevision(page);
  const aviso = page.getByRole('alert').filter({ hasText: 'no se está guardando' });
  const numero = page.getByLabel(/^Nº de receta/).first();
  await page.route('**/confirmacion', (r) =>
    r.fulfill({ status: 409, json: { error: { code: 'MEDICAMENTO_YA_ENTREGADO' } } }),
  );
  await numero.fill('BORRADOR-1');
  await expect(aviso).toContainText('Este medicamento ya se ha entregado');
  await expect(aviso).toBeInViewport();
  await expect(numero).toHaveValue('BORRADOR-1');
  await page.route('**/confirmacion', (r) => r.abort());
  await numero.fill('BORRADOR-2');
  await expect(aviso).toContainText('Comprueba la conexión');
  expect(await auditarPantalla(page)).toEqual([]);

  // Al salir sin tocar nada más se vuelve a intentar: lo escrito no se pierde.
  await page.unroute('**/confirmacion');
  const url = page.url();
  const guardado = page.waitForResponse((r) => r.url().endsWith('/confirmacion') && r.ok());
  await page.getByRole('link', { name: 'Inicio' }).first().click();
  await guardado;
  await page.goto(url);
  await expect(numero).toHaveValue('BORRADOR-2');

  await page.route('**/confirmacion', (r) => r.abort(), { times: 1 });
  await numero.fill('BORRADOR-3');
  await expect(aviso).toBeVisible();
  await numero.fill('BORRADOR-4');
  await expect(aviso).toHaveCount(0);
});

test('confirma los dos con el teclado en menos de 15 segundos', async ({ page }) => {
  await hastaRevision(page);
  const inicio = Date.now();
  for (const n of [1, 2]) {
    await pregunta(page, n).getByRole('radio').first().focus();
    await page.keyboard.press('Space');
  }
  await expect(opciones(page).and(page.locator(':checked'))).toHaveCount(2);
  expect(Date.now() - inicio).toBeLessThan(15_000);
  await resultado(page);
  await expect(tarjeta(page, 1)).toBeVisible();
  await expect(tarjeta(page, 2)).toBeVisible();
});

test('con un solo medicamento no se pregunta', async ({ page }) => {
  await hastaRevision(page, 'demo-compania-papel');
  await expect(page.getByText(/Se han detectado/)).toHaveCount(0);
  await expect(opciones(page)).toHaveCount(0);
  await resultado(page);
});

test('el propietario no quiere uno de los recetados', async ({ page }) => {
  await hastaRevision(page);
  await responder(page, 1, 'Está en la receta');
  await responder(page, 2, 'Está en la receta');
  await resultado(page);

  await noLoQuiere(page, 2).click();
  const aviso = page.getByRole('dialog');
  await expect(aviso).toContainText('La receta en papel se queda en la farmacia');
  await expect(aviso).not.toContainText('no se podrá deshacer');
  await aviso.getByRole('button', { name: 'Cancelar' }).click();
  await expect(noLoQuiere(page, 2)).toBeVisible();

  const marcar = async () => {
    await noLoQuiere(page, 2).click();
    await aviso.getByRole('button', { name: 'Confirmar que no lo quiere' }).click();
    await expect(tarjeta(page, 2)).toContainText('No entregado: el propietario no lo quiere');
  };
  await marcar();
  await expect(tarjeta(page, 2)).toContainText(/Marcado por .+ el \d/);
  await expect(tarjeta(page, 2).getByRole('button')).toHaveCount(1);
  expect(await auditarPantalla(page)).toEqual([]);
  await tarjeta(page, 2).getByRole('button', { name: 'Deshacer' }).click();
  await expect(noLoQuiere(page, 2)).toBeVisible();
  await marcar();

  const url = page.url();
  await entregarPrimero(page);
  await page.goto(url);
  await expect(tarjeta(page, 1)).toContainText('Ya entregado');
  await expect(tarjeta(page, 2)).toContainText('No entregado: el propietario no lo quiere');
  await expect(page.getByRole('button', { name: 'Deshacer' })).toHaveCount(0);
});

test('renunciar a lo último que falta avisa de que la receta se cierra', async ({ page }) => {
  await hastaRevision(page);
  await responder(page, 1, 'Está en la receta');
  await responder(page, 2, 'Está en la receta');
  await resultado(page);
  const url = page.url();
  await entregarPrimero(page);
  // Lo entregado no se puede quitar de la receta.
  await page.goto(url.replace('/resultado', '/revision'));
  await expect(pregunta(page, 1).getByRole('radio', { name: 'No está en la receta' })).toBeDisabled();
  await expect(pregunta(page, 2).getByRole('radio', { name: 'No está en la receta' })).toBeEnabled();
  await page.goto(url);
  await noLoQuiere(page, 2).click();
  await expect(page.getByRole('dialog')).toContainText('se cerrará y no se podrá deshacer');
  await page.getByRole('button', { name: 'Confirmar que no lo quiere' }).click();
  await expect(tarjeta(page, 2)).toContainText('No entregado: el propietario no lo quiere');
  await expect(page.getByRole('button', { name: 'Deshacer' })).toHaveCount(0);
});

test('en la lista de espera, una receta empezada ofrece renunciar', async ({ page }) => {
  const linea = { orden: 2, cn: '570025', nombre: 'ADOEQMINA', faltanEnvases: 1, faltanUnidadesForma: null };
  const id = '00000000-0000-4000-8000-000000000032';
  let enEspera: unknown[] = [
    {
      recetaId: id,
      numero: 'R-32',
      fecha: '2026-09-15',
      entregadaEnParte: true,
      haLlegado: false,
      lineas: [{ ...linea, situacion: 'pedido' }],
    },
  ];
  await page.route('**/api/pendientes', async (ruta) => {
    const r = await ruta.fetch();
    await ruta.fulfill({ response: r, json: { ...(await r.json()), enEspera } });
  });
  let cuerpo: unknown;
  await page.route(`**/api/recetas/${id}/lineas/2/no-querida`, async (ruta) => {
    cuerpo = ruta.request().postDataJSON();
    enEspera = [];
    await ruta.fulfill({ json: {} });
  });
  await page.goto('/pendientes');
  page.once('dialog', (d) => {
    expect(d.message()).toContain('no se podrá deshacer');
    void d.accept();
  });
  await page.getByRole('button', { name: 'El propietario no quiere ADOEQMINA' }).click();
  await expect(page.getByText('No hay recetas a la espera de pedido.')).toBeVisible();
  expect(cuerpo).toEqual({ noQuerida: true });
});
