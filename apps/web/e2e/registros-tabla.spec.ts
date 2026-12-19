import { expect, test, type Page } from '@playwright/test';

/** Tabla de Registros (specs/020): filtrar, ordenar, copiar una fila y ficha del medicamento, con la API simulada. */

const COLUMNAS = [
  'NOMBRE DEL FÁRMACO',
  'FECHA VENTA',
  'CADUCIDAD',
  'LOTE',
  'CÓDIGO NACIONAL',
  'UNIDADES DISPENSADAS',
  'DIRECCIÓN VETERINARIO',
];
type Fila = (string | number)[];
const dos = (n: number) => String(n).padStart(2, '0');
/** 600 filas; la 450 es la única del lote L2345 y la 0 no tiene código nacional. */
const FILAS: Fila[] = Array.from({ length: 600 }, (_, i) => [
  i % 2 ? 'Amoxicilina 50 mg' : 'Meloxicam',
  `${dos((i % 28) + 1)}/12/2026`,
  `${dos((i % 28) + 1)}/${dos((i % 12) + 1)}/${2027 + (i % 3)}`,
  i === 450 ? 'L2345' : `A${i}`,
  i === 0 ? '' : i % 2 ? '570016' : '570017',
  (i % 12) + 1,
  i === 450 ? 'Calle Uno\nBajo' : '',
]);

const totales = { entradas: 10, salidas: 3, bajas: 1, altas: 0, conFracciones: false };
const mov = (o: object) => ({
  fecha: '2026-12-02',
  tipo: 'entrada',
  unidades: 10,
  unidadesTexto: null,
  referencia: 'A-1',
  importado: false,
  anulado: false,
  ...o,
});
const ficha = (cn: string) => ({
  cn,
  desde: '2026-12-01',
  hasta: '2026-12-18',
  nombre: 'Amoxicilina de prueba',
  catalogo: {
    nregistro: '1234 ESP',
    principiosActivos: 'amoxicilina',
    forma: 'Comprimido',
    labtitular: 'Laboratorio de prueba',
    receta: true,
    psicotropo: false,
    estupefaciente: false,
    actualizadoAt: '2026-12-17T03:00:00.000Z',
  },
  lotes: [
    {
      lote: 'A1',
      caducidades: ['2027-06-30'],
      totales,
      movimientos: [
        mov({}),
        mov({ tipo: 'salida_con_receta', unidades: 3, referencia: 'R-1', importado: true }),
        mov({ tipo: 'salida_presencial', unidades: 5, referencia: null, anulado: true }),
        mov({ tipo: 'baja', unidades: 1, referencia: 'Rotura' }),
      ],
    },
  ],
  totales,
});

async function abrir(page: Page, filas: Fila[] = FILAS, columnas = COLUMNAS) {
  const pedidas: string[] = [];
  await page.route('**/api/registros/**', async (route) => {
    const u = new URL(route.request().url());
    pedidas.push(u.pathname + u.search);
    if (u.pathname.includes('/medicamento/')) return route.fulfill({ json: ficha('570016') });
    if (u.searchParams.get('formato') === 'xlsx')
      return route.fulfill({ body: 'x', contentType: 'application/octet-stream' });
    return route.fulfill({
      json: { tablas: [{ nombre: u.pathname.split('/').pop(), columnas, filas }] },
    });
  });
  await page.goto('/registros');
  await page.getByLabel('Desde').fill('2026-12-01');
  await page.getByLabel('Hasta').fill('2026-12-18');
  await page.getByRole('button', { name: 'Ver salidas' }).click();
  await expect(page.getByTestId('recuento')).toHaveText(`${filas.length} de ${filas.length} filas`);
  return pedidas;
}
const recuento = (page: Page) => page.getByTestId('recuento');
const buscador = (page: Page) => page.getByLabel('Buscar en toda la tabla');
const tabla = (page: Page) => page.locator('table').first();
const cuerpo = (page: Page) => tabla(page).locator('tbody tr');
const celda = (page: Page, columna: string) =>
  cuerpo(page)
    .first()
    .locator('td')
    .nth(COLUMNAS.indexOf(columna) + 1);

test.describe('filtrar y ordenar', () => {
  test('busca en todas las páginas, combina columnas y quita los filtros', async ({ page }) => {
    await abrir(page);
    await expect(cuerpo(page)).toHaveCount(100);
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await expect(page.getByText('Página 2 de 6')).toBeVisible();
    await buscador(page).fill('l2345');
    await expect(recuento(page)).toHaveText('1 de 600 filas');
    await expect(celda(page, 'LOTE')).toHaveText('L2345');

    await page.getByRole('button', { name: 'Quitar filtros' }).click();
    await expect(recuento(page)).toHaveText('600 de 600 filas');
    await page.getByLabel('Filtrar por NOMBRE DEL FÁRMACO').fill('AMOXICILÍNA');
    await expect(recuento(page)).toHaveText('300 de 600 filas');
    await page.getByLabel('Filtrar por LOTE').fill('a59');
    await expect(recuento(page)).toHaveText('6 de 600 filas');

    await page.getByLabel('Filtrar por LOTE').fill('zzz');
    await expect(page.getByText('No hay filas con estos filtros.')).toBeVisible();
    await page.getByRole('button', { name: 'Quitar filtros' }).click();
    await expect(recuento(page)).toHaveText('600 de 600 filas');
  });

  test('ordena fechas y números en ambos sentidos, con teclado', async ({ page }) => {
    await abrir(page);
    const cabecera = page.getByRole('button', { name: 'CADUCIDAD' });
    await cabecera.focus();
    await page.keyboard.press('Enter');
    await expect(celda(page, 'CADUCIDAD')).toHaveText('01/01/2027');
    const th = page.getByRole('columnheader', { name: 'CADUCIDAD' });
    await expect(th).toHaveAttribute('aria-sort', 'ascending');
    await page.keyboard.press('Enter');
    await expect(celda(page, 'CADUCIDAD')).toHaveText(/\/12\/2029$/);
    await expect(th).toHaveAttribute('aria-sort', 'descending');
    await page.getByRole('button', { name: 'UNIDADES DISPENSADAS' }).click();
    await page.getByRole('button', { name: 'UNIDADES DISPENSADAS' }).click();
    await expect(celda(page, 'UNIDADES DISPENSADAS')).toHaveText('12');
  });

  test('otro registro se abre sin filtros y la exportación no cambia', async ({ page }) => {
    const pedidas = await abrir(page);
    const exportar = async () => {
      const espera = page.waitForRequest((r) => r.url().includes('formato=xlsx'));
      await page.getByRole('button', { name: 'Salidas XLSX', exact: true }).click();
      return (await espera).url();
    };
    const antes = await exportar();
    await buscador(page).fill('l2345');
    await expect(recuento(page)).toHaveText('1 de 600 filas');
    expect(await exportar()).toBe(antes);
    for (const [boton, ruta] of [
      ['Ver entradas', 'entradas'],
      ['Registro de psicótropos', 'psicotropos'],
      ['Registro de bajas', 'bajas'],
      ['Todas las salidas', 'todas-salidas'],
      ['Ver entradas y salidas', 'movimientos'],
    ] as const) {
      await page.getByRole('button', { name: boton, exact: true }).click();
      await expect(page.getByRole('heading', { name: ruta, exact: true })).toBeVisible();
      await expect(recuento(page)).toHaveText('600 de 600 filas');
      await expect(buscador(page)).toHaveValue('');
      await buscador(page).fill('l2345');
      await expect(recuento(page)).toHaveText('1 de 600 filas');
    }
    expect(pedidas.some((p) => p.startsWith('/api/registros/movimientos'))).toBe(true);
  });
});

test.describe('copiar una fila', () => {
  test('tres formatos, la fila correcta y el foco de vuelta', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await abrir(page);
    await buscador(page).fill('l2345');
    await expect(recuento(page)).toHaveText('1 de 600 filas');
    const boton = page.getByRole('button', { name: /^Copiar fila/ });
    const leer = () => page.evaluate(() => navigator.clipboard.readText());
    const hoja = 'Meloxicam\t03/12/2026\t03/07/2027\tL2345\t570017\t7\t"Calle Uno\nBajo"';

    await boton.click();
    await page.getByRole('button', { name: 'Para hoja de cálculo', exact: true }).click();
    await expect(page.getByText('Fila copiada')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(boton).toBeFocused();
    expect(await leer()).toBe(hoja);

    await boton.click();
    await page.getByRole('button', { name: 'Para hoja de cálculo con cabecera' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await leer()).toBe(`${COLUMNAS.join('\t')}\n${hoja}`);

    await boton.click();
    await page.getByRole('button', { name: 'Como texto' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await leer()).toContain('LOTE: L2345\nCÓDIGO NACIONAL: 570017');
  });

  test('si el navegador no deja copiar, enseña el texto seleccionado; Escape cierra', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      document.execCommand = () => false;
    });
    await abrir(page);
    const boton = page.getByRole('button', { name: /^Copiar fila/ }).first();
    await boton.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Como texto' }).click();
    await expect(page.getByText(/Pulsa Ctrl\+C/)).toBeVisible();
    const area = page.getByRole('dialog').locator('textarea');
    await expect(area).toBeFocused();
    expect(
      await area.evaluate((e: HTMLTextAreaElement) => e.selectionEnd - e.selectionStart === e.value.length),
    ).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(boton).toBeFocused();
    await expect(page.getByText('Fila copiada')).toHaveCount(0);
  });
});

test.describe('ficha del medicamento', () => {
  const abrirFicha = async (page: Page) => {
    await page
      .getByRole('button', { name: /^Ver medicamento: Amoxi/ })
      .first()
      .click();
    return page.getByRole('dialog', { name: 'Ficha del medicamento' });
  };

  test('datos, movimientos y periodo de la tabla; cerrar conserva filtros y orden', async ({ page }) => {
    const pedidas = await abrir(page);
    // La primera fila no tiene código nacional.
    await expect(cuerpo(page).first().getByRole('button')).toHaveCount(1);
    await buscador(page).fill('amoxi');
    await page.getByRole('button', { name: 'LOTE' }).click();
    await expect(recuento(page)).toHaveText('300 de 600 filas');
    await page.getByLabel('Desde').fill('2020-01-01'); // sin volver a cargar la tabla
    const panel = await abrirFicha(page);
    for (const t of [
      'Amoxicilina de prueba',
      '1234 ESP',
      'Laboratorio de prueba',
      'Con receta',
      'Movimientos del 01/12/2026 al 18/12/2026',
      'Son los movimientos registrados en este periodo, no el stock actual.',
      'Caducidad: 30/06/2027',
      'Total: entradas 10, salidas 3, bajas 1',
      'Salida con receta · importado',
      'Anulada, no cuenta',
      'Rotura',
    ])
      await expect(panel).toContainText(t);
    expect(pedidas.at(-1)).toBe('/api/registros/medicamento/570016?desde=2026-12-01&hasta=2026-12-18');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(recuento(page)).toHaveText('300 de 600 filas');
    await expect(page.getByRole('columnheader', { name: 'LOTE' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.getByRole('button', { name: /^Ver medicamento/ }).first()).toBeFocused();
  });

  test('filtra la tabla por el medicamento y copia la ficha', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await abrir(page);
    await buscador(page).fill('A599');
    await expect(recuento(page)).toHaveText('1 de 600 filas');
    const panel = await abrirFicha(page);
    await panel.getByRole('button', { name: 'Copiar ficha' }).click();
    await expect(panel.getByText('Ficha copiada')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      'Lote A1 (caducidad 30/06/2027): entradas 10, salidas 3, bajas 1',
    );
    await panel.getByRole('button', { name: 'Filtrar la tabla por este medicamento' }).click();
    await expect(panel).toHaveCount(0);
    await expect(buscador(page)).toHaveValue('');
    await expect(page.getByLabel('Filtrar por CÓDIGO NACIONAL')).toHaveValue('570016');
    await expect(recuento(page)).toHaveText('300 de 600 filas');
  });

  test('fuera del catálogo avisa; un error se puede reintentar', async ({ page }) => {
    await abrir(page);
    let fallar = true;
    await page.route('**/api/registros/medicamento/**', (route) =>
      fallar
        ? route.fulfill({ status: 500, json: { error: { code: 'ERROR_INTERNO', mensaje: 'caído' } } })
        : route.fulfill({ json: { ...ficha('570016'), catalogo: null } }),
    );
    const panel = await abrirFicha(page);
    const reintentar = panel.getByRole('button', { name: 'Reintentar' });
    await expect(reintentar).toBeVisible({ timeout: 20_000 });
    fallar = false;
    await reintentar.click();
    await expect(panel).toContainText('no figura en el catálogo actual');
    await panel.getByRole('button', { name: 'Cerrar la ficha' }).click();
    await expect(cuerpo(page)).toHaveCount(100);
  });
});

for (const ancho of [768, 375])
  test(`a ${ancho} px las acciones siguen a la vista al desplazar la tabla`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 800 });
    await abrir(page);
    const marco = tabla(page).locator('..');
    expect(await marco.evaluate((e) => ((e.scrollLeft = e.scrollWidth), e.scrollLeft))).toBeGreaterThan(0);
    const boton = page.getByRole('button', { name: /^Copiar fila/ }).first();
    const [b, m] = [(await boton.boundingBox())!, (await marco.boundingBox())!];
    expect(b.x).toBeGreaterThanOrEqual(m.x);
    expect(b.x + b.width).toBeLessThanOrEqual(m.x + m.width);
    await boton.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

test('rendimiento: 5.000 filas y 36 columnas se filtran y ordenan en menos de 1 s (SC-002)', async ({
  page,
}) => {
  const columnas = [...COLUMNAS, ...Array.from({ length: 29 }, (_, i) => `COLUMNA ${i}`)];
  const filas = Array.from({ length: 5000 }, (_, i) => [
    ...FILAS[i % 600]!,
    ...Array.from({ length: 29 }, (_, j) => `Texto ${i}-${j}`),
  ]);
  await abrir(page, filas, columnas);
  /** Desde el evento hasta el fotograma en que la tabla ya enseña el resultado. */
  const medir = (accion: 'filtrar' | 'ordenar') =>
    page.evaluate(async (a) => {
      const t0 = performance.now();
      let listo: () => boolean;
      if (a === 'filtrar') {
        const campo = [...document.querySelectorAll('label')]
          .find((l) => l.textContent?.startsWith('Buscar en toda la tabla'))!
          .querySelector('input')!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          campo,
          'texto 4321-7',
        );
        campo.dispatchEvent(new Event('input', { bubbles: true }));
        listo = () =>
          document.querySelector('[data-testid=recuento]')!.textContent!.startsWith('1 de') &&
          document.querySelectorAll('tbody tr').length === 1;
      } else {
        const th = [...document.querySelectorAll('th')].find((x) => x.textContent?.startsWith('COLUMNA 5 '))!;
        th.querySelector('button')!.click();
        listo = () => document.querySelector('tbody tr')!.textContent!.includes('Texto 4999-5');
      }
      while (!listo()) {
        if (performance.now() - t0 > 10_000) throw new Error(`${a}: sin resultado en 10 s`);
        await new Promise((r) => requestAnimationFrame(r));
      }
      return Math.round(performance.now() - t0);
    }, accion);
  // En ascendente ya está así: se mide el paso a descendente, que cambia todas las filas.
  await page.getByRole('button', { name: 'COLUMNA 5 ', exact: false }).first().click();
  await expect(page.getByRole('columnheader', { name: /^COLUMNA 5\b/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  const ordenar = await medir('ordenar');
  const filtrar = await medir('filtrar');
  console.warn(`SC-002: ordenar ${ordenar} ms, filtrar ${filtrar} ms`);
  expect(ordenar).toBeLessThan(1000);
  expect(filtrar).toBeLessThan(1000);
});
