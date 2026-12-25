import { expect, test, type Page } from '@playwright/test';

/** Recetas a la espera de pedido (specs/024): encontrarlas en Pendientes, abrirlas y dejar de esperarlas. */
const ID = '00000000-0000-4000-8000-000000000001';
const linea = (o: object = {}) => ({
  orden: 1,
  cn: '570016',
  nombre: 'CLAVUBAY COMPRIMIDOS',
  faltanEnvases: 1,
  faltanUnidadesForma: null,
  situacion: 'sin_pedido',
  ...o,
});
const receta = (o: object = {}) => ({
  recetaId: ID,
  numero: 'R-100',
  fecha: '2026-12-01',
  entregadaEnParte: false,
  haLlegado: false,
  lineas: [linea()],
  ...o,
});
const RECETAS = [
  receta({ haLlegado: true, lineas: [linea({ situacion: 'recibido' })] }),
  receta({
    recetaId: ID.replace(/1$/, '2'),
    numero: null,
    lineas: [linea({ cn: '580001', nombre: 'Solución ÓTICA', faltanEnvases: 2 })],
  }),
];
/** Sustituye solo `enEspera` en la respuesta real. */
const simular = (page: Page, actual: () => unknown[]) =>
  page.route('**/api/pendientes', async (ruta) => {
    const r = await ruta.fetch();
    await ruta.fulfill({ response: r, json: { ...(await r.json()), enEspera: actual() } });
  });

test('filtra por número, nombre sin tildes y código nacional; deja de esperar solo si se confirma', async ({
  page,
}) => {
  let recetas = RECETAS;
  await simular(page, () => recetas);
  let peticiones = 0;
  await page.route('**/dejar-de-esperar', async (ruta) => {
    peticiones++;
    recetas = [RECETAS[0]!];
    await ruta.fulfill({ json: { ok: true } });
  });
  await page.goto('/pendientes');
  const filas = page.getByTestId('receta-en-espera');
  await expect(filas).toHaveCount(2);
  await expect(filas.first()).toContainText('Ha llegado');
  await expect(filas.last()).toContainText('Receta sin número');
  await expect(filas.last()).toContainText('faltan 2 envases');

  const buscar = page.getByLabel(/^Buscar por número de receta/);
  for (const [texto, esperado] of [
    ['r-100', 'R-100'],
    ['solucion otica', 'ÓTICA'],
    ['58000', '580001'],
  ] as const) {
    await buscar.fill(texto);
    await expect(filas).toHaveCount(1);
    await expect(filas).toContainText(esperado);
  }
  await buscar.fill('nada de esto');
  await expect(page.getByText('Ninguna receta coincide con la búsqueda.')).toBeVisible();
  await buscar.fill('');

  const quitar = page.getByRole('button', { name: 'Ya no se espera Solución ÓTICA' });
  page.once('dialog', (d) => void d.dismiss());
  await quitar.click();
  expect(peticiones).toBe(0);
  await expect(filas).toHaveCount(2);
  page.once('dialog', (d) => void d.accept());
  await quitar.click();
  await expect(filas).toHaveCount(1);
  expect(peticiones).toBe(1);
});

test('distingue la lista vacía de un error al cargar', async ({ page }) => {
  await simular(page, () => []);
  await page.goto('/pendientes');
  await expect(page.getByText('No hay recetas a la espera de pedido.')).toBeVisible();
  await page.unroute('**/api/pendientes');
  await page.route('**/api/pendientes', (r) => r.fulfill({ status: 500, json: {} }));
  await page.reload();
  await expect(page.getByText(/No se han podido cargar los pendientes/)).toBeVisible();
  await expect(page.getByText('No hay recetas a la espera de pedido.')).toHaveCount(0);
});

test('avisa si falla la recarga aunque haya una lista anterior', async ({ page }) => {
  await simular(page, () => []);
  await page.goto('/pendientes');
  await expect(page.getByText('No hay recetas a la espera de pedido.')).toBeVisible();
  await page.getByRole('link', { name: 'Inicio' }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await page.unroute('**/api/pendientes');
  await page.route('**/api/pendientes', (r) => r.fulfill({ status: 500, json: {} }));
  await page
    .getByRole('link', { name: /^Pendientes/ })
    .first()
    .click();
  await expect(page.getByText(/No se han podido cargar los pendientes/)).toBeVisible();
  await expect(page.getByText('No hay recetas a la espera de pedido.')).toHaveCount(0);
});

test('una receta entregada a medias se encuentra, se completa y muestra lo ya entregado', async ({
  page,
}) => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
    'base64',
  );
  await page.goto('/recetas/nueva');
  await page.getByTestId('subir-receta').setInputFiles({ name: 'r.png', mimeType: 'image/png', buffer: png });
  await page.getByTestId('enviar-receta').click();
  await page.getByTestId('especie').selectOption('14');
  await page
    .getByLabel(/^Nº de receta/)
    .first()
    .fill('ESPERA-24');
  await page
    .getByLabel(/^Nº de envases que pone la receta/)
    .first()
    .fill('2');
  await page.getByTestId('firma').check();
  await page.getByTestId('comprobado').check();
  await page.getByTestId('evaluar').click();

  const entregar = async () => {
    await page.getByTestId('dispensar-1').click();
    await page.getByTestId('campo-escaneo').fill('01084700057001681766113010CLV-2611');
    await page.getByTestId('campo-escaneo').press('Enter');
    await expect(page.getByLabel('Lote').first()).toHaveValue('CLV-2611');
    await page.getByTestId('confirmar-dispensacion').click();
    await expect(page.getByRole('heading', { name: 'Dispensación registrada' })).toBeVisible();
  };
  await entregar();

  await page.goto('/pendientes');
  await page.getByLabel(/^Buscar por número de receta/).fill('espera-24');
  const fila = page.getByTestId('receta-en-espera');
  await expect(fila).toContainText('entregada en parte');
  await expect(fila).toContainText('falta 1 envase');
  await fila.getByRole('link', { name: 'Abrir la receta' }).click();
  await expect(page.getByRole('heading', { name: 'Resultado' })).toBeVisible();
  const url = page.url();

  // Con el resultado «Pedir», pulsar dos veces deja un solo pedido, vinculado a la receta.
  await page.route('**/evaluar', async (ruta) => {
    const r = await ruta.fetch();
    const ev = await r.json();
    const { resultado } = ev.lineas[0];
    resultado.decision = 'PEDIR';
    const pedido = { cn: '570016', nombre: 'CLAVUBAY', labtitular: null, psum: false, equivalentes: [] };
    resultado.evidencias = { ...resultado.evidencias, pedido };
    await ruta.fulfill({ response: r, json: ev });
  });
  await page.goto(url);
  const pedir = page.getByRole('button', { name: /Añadir a (la )?lista de pedido/ });
  await pedir.click();
  await expect(page.getByText(/^Añadido a la lista de pedido/)).toBeVisible();
  await pedir.click();
  await expect(page.getByText('Ya estaba en la lista de pedido')).toBeVisible();
  await page.unroute('**/evaluar');
  await page.goto('/pendientes');
  await page.getByLabel(/^Buscar por número de receta/).fill('espera-24');
  await expect(fila).toContainText('Pedido');
  await page.goto(url);
  await entregar();

  await page.goto('/pendientes');
  await expect(page.getByRole('heading', { name: /^Recetas a la espera de pedido/ })).toBeVisible();
  await expect(page.getByTestId('receta-en-espera').filter({ hasText: 'ESPERA-24' })).toHaveCount(0);
  await page.goto(url);
  await expect(page.getByText('Ya entregado')).toBeVisible();
  await expect(page.getByTestId('dispensar-1')).toHaveCount(0);

  // Al volver, el resultado anterior no se enseña mientras se comprueba otra vez.
  await page.getByRole('link', { name: 'Volver a la revisión' }).click();
  await expect(page.getByTestId('evaluar')).toBeVisible();
  let seguir = () => {};
  const espera = new Promise<void>((r) => (seguir = r));
  await page.route('**/evaluar', async (ruta) => {
    await espera;
    await ruta.continue();
  });
  await page.goBack();
  await expect(page.getByText('Comprobando la receta…')).toBeVisible();
  await expect(page.getByText('Ya entregado')).toHaveCount(0);
  seguir();
  await expect(page.getByText('Ya entregado')).toBeVisible();
});
