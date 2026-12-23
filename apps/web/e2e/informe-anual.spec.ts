import { expect, test, type Page } from '@playwright/test';

/** Informe anual de existencias (specs/030), historia 1: borrador imprimible. */
const entrar = (page: Page, usuario: string) =>
  page.addInitScript((u) => localStorage.setItem('mmx.devUser', u), usuario);
const menu = (page: Page) =>
  page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Informe anual' });

/** Respuesta real de la API con las cifras cambiadas: así la prueba usa el esquema de verdad. */
const conCifras = (page: Page) =>
  page.route('**/api/informe-anual/2025', async (r) => {
    const res = await r.fetch();
    const json = await res.json();
    json.calculo.balance = { iniciales: 0, entradas: 150, salidas: 50, total: 100 };
    json.calculo.noConformes = {
      caducados: 3,
      rotos: 0,
      retiradosMercado: 1,
      devolucionesProveedor: 4,
      errorDispensacion: 1,
      total: 9,
    };
    json.calculo.fraccionadas = { entregas: 2, cajas: 1 };
    await r.fulfill({ response: res, json });
  });

test('el empleado no ve el informe ni su entrada de menú', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await entrar(page, 'dev-empleado');
  await page.goto('/informe-anual');
  await expect(page.getByText('No tienes permiso para ver el informe anual.')).toBeVisible();
  await expect(menu(page)).toHaveCount(0);
});

for (const usuario of ['dev-veterinaria', 'dev-admin'])
  test(`${usuario} lo abre desde el menú, en el año actual`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await entrar(page, usuario);
    await page.goto('/');
    await menu(page).click();
    await expect(page.getByRole('heading', { name: 'Informe anual', exact: true })).toBeVisible();
    await expect(page.getByLabel('Año')).toHaveValue(String(new Date().getFullYear()));
  });

test('el documento sigue el modelo, con «BORRADOR», y al imprimir sale solo', async ({ page }) => {
  await entrar(page, 'dev-veterinaria');
  await conCifras(page);
  await page.goto('/informe-anual?anio=2025');
  const doc = page.getByRole('article', { name: 'Documento del informe anual 2025' });
  await expect(doc.getByText('BORRADOR', { exact: true })).toBeVisible();

  const texto = (await doc.innerText()).replace(/\s+/g, ' ');
  const orden = [
    'REAL DECRETO 666/2023 (ART. 23.7) — REGLAMENTO (UE) 2019/6',
    'INSPECCIÓN ANUAL DE MEDICAMENTOS VETERINARIOS 2025',
    'IDENTIFICACIÓN DEL ESTABLECIMIENTO',
    'EXISTENCIAS INICIALES A 1.01.2025 0',
    'ENTRADAS 2025 150',
    'SALIDAS 2025 (*) 50',
    'TOTAL EXISTENCIAS A 31.12.2025 100',
    'CADUCADOS 2025 3',
    'ROTOS/DETERIORADOS 2025 0',
    'RETIRADOS DEL MERCADO 2025 1',
    'DEVOLUCIONES A PROVEEDOR 2025 4',
    'ERROR DE DISPENSACIÓN 2025 1',
    'TOTAL MV NO CONFORMES 9',
    'ENTREGAS FRACCIONADAS CAJAS 2 1',
    'Estas cajas ya están incluidas en las salidas.',
    'Destino de los productos no conformes',
    'Existencias sin confirmar',
    'Representante Legal',
  ].map((t) => [t, texto.indexOf(t)] as const);
  for (const [t, i] of orden) expect(i, t).toBeGreaterThanOrEqual(0);
  expect(orden.map(([, i]) => i)).toEqual(orden.map(([, i]) => i).sort((a, b) => a - b));

  await page.emulateMedia({ media: 'print' });
  await expect(doc.getByText('BORRADOR', { exact: true })).toHaveCSS('position', 'fixed');
  await expect(page.getByRole('heading', { name: 'Informe anual', exact: true })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Imprimir o guardar en PDF' })).toBeHidden();
  const visible = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim();
  expect(visible).toBe((await doc.innerText()).replace(/\s+/g, ' ').trim());
});

test('guarda los datos del establecimiento y las existencias iniciales con su motivo', async ({ page }) => {
  await entrar(page, 'dev-veterinaria');
  await page.goto('/informe-anual?anio=2024');
  const doc = page.getByRole('article');
  for (const [campo, v] of [
    ['Nombre del establecimiento', 'Tienda Inventada'],
    ['NIF', 'X0000000T'],
    ['Dirección', 'Calle Falsa 1'],
    ['Población', 'Villa Inventada'],
  ] as const)
    await page.getByLabel(campo, { exact: true }).fill(v);
  await page.getByRole('button', { name: 'Guardar los datos' }).click();
  await expect(page.getByText('Datos del establecimiento guardados.')).toBeVisible();
  await expect(doc.getByText('Calle Falsa 1 - Villa Inventada')).toBeVisible();

  await page.getByLabel('Existencias iniciales (unidades)').fill('7');
  await page.getByLabel(/^Motivo del cambio/).fill('Recuento de enero');
  await page.getByRole('button', { name: 'Cambiar las existencias iniciales' }).click();
  await expect(doc.getByRole('row', { name: 'EXISTENCIAS INICIALES A 1.01.2024 7' })).toBeVisible();
  // El año siguiente avisa de que este está sin cerrar.
  await page.getByLabel('Año').selectOption('2025');
  await expect(page.getByRole('link', { name: 'Abrir el informe de 2024' })).toBeVisible();
});

test('una devolución de cliente exige confirmar el error y decir qué dispensación era', async ({ page }) => {
  let guardada: unknown = null;
  let pedida = '';
  const dispensacionId = '00000000-0000-4000-8000-000000000009';
  await page.route('**/api/movimientos-siweb?*', (r) => {
    pedida = new URL(r.request().url()).search;
    return r.fulfill({
      json: {
        corte: '2025-01-01',
        movimientos: guardada
          ? []
          : [
              {
                id: 9,
                fecha: '2025-10-03T10:00:00Z',
                cn: '570016',
                nombre: 'CLAVUBAY',
                lote: 'L-1',
                caducidad: null,
                unidades: 1,
                motivoSiweb: 'return',
                referencia: null,
              },
            ],
      },
    });
  });
  await page.route('**/api/movimientos-siweb/9/dispensaciones', (r) =>
    r.fulfill({
      json: {
        dispensaciones: [
          { id: dispensacionId, fecha: '2025-10-01', lote: 'L-1', unidades: 1, anulada: true },
        ],
      },
    }),
  );
  await page.route('**/api/movimientos-siweb/9/justificar', async (r) => {
    guardada = r.request().postDataJSON();
    await r.fulfill({ json: {} });
  });
  await entrar(page, 'dev-veterinaria');
  await page.goto('/informe-anual?anio=2025');
  await page.getByLabel('Motivo', { exact: true }).selectOption('DEVOLUCION_CLIENTE');
  expect(pedida).toBe('?desde=2025-01-01&hasta=2025-12-31');
  await page.getByLabel('Nota').fill('Se entregó otro formato');
  const boton = page.getByRole('button', { name: 'Guardar justificación' });
  await expect(boton).toBeDisabled();
  await page.getByLabel('Dispensación devuelta').selectOption('anterior');
  await page.getByLabel('Confirmo que fue un error de dispensación').check();
  await expect(boton).toBeDisabled();
  await page.getByLabel('Fecha en que se dispensó').fill('2024-12-01');
  await expect(boton).toBeEnabled();
  await page.getByLabel('Dispensación devuelta').selectOption(dispensacionId);
  await boton.click();
  await expect(page.getByText('No hay movimientos por justificar.')).toBeVisible();
  expect(guardada).toEqual({
    tipo: 'MOTIVO',
    motivo: 'DEVOLUCION_CLIENTE',
    nota: 'Se entregó otro formato',
    errorDispensacion: true,
    dispensacionId,
  });
});
