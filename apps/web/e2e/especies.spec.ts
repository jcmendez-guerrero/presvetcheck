import { expect, test, type Page } from '@playwright/test';
import { recetaHastaResultado } from './helpers';

/** Especies de destino de CIMAVet (specs/037), con la API de demostración salvo donde se simula. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);
const VETERINARIA = { 'x-dev-user': 'dev-veterinaria' };
const opciones = (page: Page) => page.getByTestId('especie').locator('option');

test('revisión: buscar cualquier especie, ver el texto leído y responder si es de producción', async ({
  page,
}) => {
  await page.goto('/recetas/nueva');
  await page.getByTestId('subir-receta').setInputFiles({ name: 'r.png', mimeType: 'image/png', buffer: PNG });
  await page.getByTestId('enviar-receta').click();
  const especie = page.getByTestId('especie');
  // «Perro» llega propuesto como «Perros» y lo leído sigue a la vista.
  await expect(especie).toHaveValue('14');
  await expect(page.getByText('Especie (leído: Perro)')).toBeVisible();

  await page.getByLabel('Buscar especie').fill('COB');
  await expect(opciones(page)).toHaveText(['(Elegir)', 'Perros', 'Cobayas']);
  await especie.selectOption({ label: 'Cobayas' });
  await expect(especie.locator('option:checked')).toHaveText('Cobayas');

  await page.getByLabel('Buscar especie').fill('burro');
  await especie.selectOption({ label: 'Burros' });
  await expect(page.getByText('¿Es un animal productor de alimentos?')).toBeVisible();
  await page.getByTestId('firma').check();
  await page.getByTestId('comprobado').check();
  await page.getByTestId('evaluar').click();
  await expect(page.getByText('Indica si el animal es productor de alimentos.')).toBeVisible();
  await expect(page).toHaveURL(/revision/);
  await page.getByRole('radio', { name: 'No', exact: true }).last().check();
  await page.getByTestId('evaluar').click();
  await expect(page.getByText('Indica si el animal es productor de alimentos.')).toBeHidden();
});

test('comparador: sin especie elegida de inicio y sin las que CIMAVet no usa', async ({ page }) => {
  await page.goto('/vademecum');
  await expect(page.getByTestId('especie')).toHaveValue('');
  await expect(opciones(page).filter({ hasText: /^Perros$/ })).toHaveCount(1);
  await expect(opciones(page).filter({ hasText: /^Equino$/ })).toHaveCount(0);
});

test('resultado: si la receta no tiene especie, hay que elegirla para comparar', async ({ page }) => {
  await page.route(/\/api\/recetas\/[^/]+$/, async (ruta) => {
    const r = await ruta.fetch();
    const json = await r.json();
    if (page.url().includes('/resultado')) json.confirmacion.especie = { texto: 'peludito', especieId: null };
    await ruta.fulfill({ response: r, json });
  });
  const comparadas: { especieId: number }[] = [];
  await page.route('**/api/medicamentos/comparar', async (ruta) => {
    comparadas.push(ruta.request().postDataJSON());
    await ruta.continue();
  });
  await recetaHastaResultado(page);
  await page.getByTestId('btn-buscar-sustituto-1').click();
  await expect(page.getByText(/La receta no tiene una especie de CIMAVet/)).toBeVisible();
  await page.getByTestId('input-busqueda-sust-1').fill('clavubay');
  const evaluar = page.getByRole('button', { name: 'Evaluar' }).first();
  await expect(evaluar).toBeDisabled();
  await page.getByTestId('especie').selectOption('15');
  await evaluar.click();
  await expect.poll(() => comparadas).toEqual([expect.objectContaining({ especieId: 15 })]);
});

test('venta sin receta: la especie se elige de la lista', async ({ page }) => {
  await page.route('**/api/venta/comprobar**', (ruta) =>
    ruta.fulfill({
      json: {
        presentacion: { cn: '570025', nombre: 'Medicamento sin receta' },
        medicamento: { nombre: 'Medicamento sin receta', receta: false, especies: ['Perros', 'Gatos'] },
        incidencias: [],
        permitido: true,
        propuesta: null,
      },
    }),
  );
  await page.goto('/venta?canal=presencial');
  await page.getByLabel('Código nacional', { exact: true }).fill('570025');
  await page.getByRole('button', { name: 'Comprobar' }).click();
  await expect(page.getByText('Especie (si no se indica: Perros, Gatos)')).toBeVisible();
  await expect(opciones(page).first()).toHaveText('(Sin indicar)');
  await page.getByTestId('especie').selectOption('15');
  await expect(page.getByTestId('especie')).toHaveValue('15');
});

test('pendientes: la veterinaria responsable asigna y cambia una especie; el empleado no la ve', async ({
  page,
  request,
}) => {
  const texto = `bichejo ${Date.now()}`;
  const csv =
    'FECHA;TIPO DE SALIDA;NOMBRE DEL FÁRMACO;ESPECIE;CÓDIGO NACIONAL;LOTE;UNIDADES DISPENSADAS\r\n' +
    `05/02/2024;Sin receta (presencial);CLAVUBAY 400 MG/100 MG;${texto};570016;ESPECIE-1;1\r\n`;
  const importada = await request.post('/api/importaciones', {
    headers: VETERINARIA,
    multipart: {
      tipo: 'salidas',
      fichero: { name: `${texto}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) },
    },
  });
  expect(importada.status(), await importada.text()).toBe(201);

  await page.goto('/pendientes');
  await expect(page.getByRole('heading', { name: /Discrepancias con el TPV/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Especies sin identificar/ })).toHaveCount(0);

  await page.evaluate(() => localStorage.setItem('mmx.devUser', 'dev-veterinaria'));
  await page.reload();
  const elegir = async (boton: string, id: string) => {
    await page.getByRole('button', { name: boton }).click();
    await page.getByTestId('especie').selectOption(id);
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByTestId('especie')).toHaveCount(0);
  };
  await elegir(`Asignar especie a «${texto}»`, '14');
  await page.getByText(/Especies asignadas/).click();
  const fila = page.getByRole('listitem').filter({ hasText: `«${texto}» →` });
  await expect(fila.locator('strong')).toHaveText('Perros');
  await elegir(`Cambiar la especie de «${texto}»`, '15');
  await expect(fila.locator('strong')).toHaveText('Gatos');
  await expect(fila.getByRole('listitem')).toHaveCount(2);
});
