import { expect, test, type Page } from '@playwright/test';
import { auditarPantalla, doBoxesCollide, esperarFilaResaltada, fondoDe, type BoundingBox } from './helpers';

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
/** Celda de la primera fila. El medicamento es la cabecera de fila (`th`); las demás, `td` en el orden oficial. */
const celda = (page: Page, columna: string) =>
  cuerpo(page)
    .first()
    .locator('td')
    .nth(COLUMNAS.indexOf(columna) - 1);
const marco = (page: Page) => tabla(page).locator('..');
const estado = (page: Page) => page.getByRole('status').filter({ has: recuento(page) });
const cabeceras = (page: Page) => tabla(page).getByRole('columnheader');
/** Como «Todas las salidas»: el medicamento es la tercera columna. */
const CON_FECHA = [
  'FECHA',
  'TIPO DE SALIDA',
  'NOMBRE DEL FÁRMACO',
  'CÓDIGO NACIONAL',
  'LOTE',
  'CADUCIDAD',
  'UNIDADES DISPENSADAS',
  'VETERINARIO',
  'NOMBRE CLÍNICA',
  'DIRECCIÓN VETERINARIO',
  'EMPLEADO',
];
const LARGO = 'Suspensión oral de nombre larguísimo para perros y gatos con sabor a pollo '.repeat(3).trim();
const FILAS_FECHA: Fila[] = Array.from({ length: 30 }, (_, i) => [
  `${dos(i + 1)}/12/2026`,
  'Con receta',
  i === 1 ? '' : i === 2 ? LARGO : `Fármaco ${i}`,
  '570016',
  i === 5 ? 'L2345' : `A${i}`,
  '30/06/2027',
  i + 1,
  i % 2 ? 'García' : 'López',
  'Clínica de prueba',
  'Calle de prueba, 1',
  'Persona de prueba',
]);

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

test.describe('medicamento fijo y filas (specs/025, historia 1)', () => {
  test('el medicamento va primero y no se pierde al desplazar en ambos sentidos', async ({ page }) => {
    await abrir(page, FILAS_FECHA, CON_FECHA);
    await expect(cabeceras(page).nth(0)).toContainText('NOMBRE DEL FÁRMACO');
    await expect(cabeceras(page).nth(1)).toContainText('FECHA');
    await expect(cabeceras(page).nth(2)).toContainText('TIPO DE SALIDA');
    await expect(cabeceras(page).nth(3)).toContainText('CÓDIGO NACIONAL');

    await marco(page).scrollIntoViewIfNeeded();
    await marco(page).evaluate((e) => e.scrollTo(e.scrollWidth, 400));
    const m = (await marco(page).boundingBox())!;
    const esquina = (await cabeceras(page).nth(0).boundingBox())!;
    const ultima = (await cabeceras(page).last().boundingBox())!;
    expect(Math.abs(esquina.x - m.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(esquina.y - m.y)).toBeLessThanOrEqual(1);
    expect(ultima.x + ultima.width).toBeLessThanOrEqual(m.x + m.width + 1);
    const fija = cuerpo(page).nth(12).getByRole('rowheader');
    expect(Math.abs((await fija.boundingBox())!.x - m.x)).toBeLessThanOrEqual(1);
    // Lo que se ve en la esquina es la cabecera, no una celda que pasa por debajo.
    expect(
      await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('thead'),
        [m.x + 20, m.y + 60],
      ),
    ).toBe(true);
  });

  for (const tema of ['claro', 'oscuro'])
    test(`filas alternas y resaltado de la fila entera, en ${tema}`, async ({ page }) => {
      await abrir(page, FILAS_FECHA, CON_FECHA);
      await page.evaluate((o) => document.documentElement.classList.toggle('dark', o), tema === 'oscuro');
      await page.mouse.move(0, 0);
      const [una, otra] = [cuerpo(page).nth(3), cuerpo(page).nth(4)];
      const fondos = [await fondoDe(una), await fondoDe(otra)];
      expect(fondos[0]).not.toBe(fondos[1]);
      for (const [fila, fondo] of [
        [una, fondos[0]!],
        [otra, fondos[1]!],
      ] as const) {
        // Opaco: lo que pasa por debajo de la celda fija no se transparenta.
        expect(fondo).toMatch(/^rgb\(/);
        expect(await fondoDe(fila.getByRole('rowheader'))).toBe(fondo);
        await fila.locator('td').nth(1).hover();
        await esperarFilaResaltada(fila, fondo);
        await page.mouse.move(0, 0);
        expect(await fondoDe(fila)).toBe(fondo);
        await fila.getByRole('button').first().focus();
        await esperarFilaResaltada(fila, fondo);
        await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      }
    });

  test('con colores forzados la fila activa también se distingue', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await abrir(page, FILAS_FECHA, CON_FECHA);
    const contornos = (fila: number) =>
      cuerpo(page)
        .nth(fila)
        .locator('th, td')
        .evaluateAll((cs) => [...new Set(cs.map((c) => getComputedStyle(c).outlineStyle))]);
    await cuerpo(page).nth(3).getByRole('rowheader').hover();
    expect(await contornos(3)).toEqual(['solid']);
    expect(await contornos(4)).toEqual(['none']);
    await cuerpo(page).nth(4).getByRole('button').first().focus();
    expect(await contornos(4)).toEqual(['solid']);
  });

  test('con un nombre largo, los botones no se mueven al pulsarlos con el ratón', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await abrir(page, FILAS_FECHA, CON_FECHA);
    const boton = page.getByRole('button', { name: `Copiar fila: ${LARGO}`, exact: true });
    await boton.hover();
    const antes = await boton.boundingBox();
    await page.mouse.down();
    await page.waitForTimeout(100);
    expect(await boton.boundingBox()).toEqual(antes);
    await page.mouse.up();
    await expect(page.getByRole('dialog', { name: 'Copiar fila' })).toBeVisible();
  });

  test('con el teclado, el control enfocado nunca queda tapado por la parte fija', async ({ page }) => {
    await abrir(page, FILAS_FECHA, CON_FECHA);
    const foco = () =>
      tabla(page).evaluate((t) => {
        const caja = (e: Element) => {
          const { left, top, right, bottom, width, height } = e.getBoundingClientRect();
          return { left, top, right, bottom, width, height };
        };
        const a = document.activeElement!;
        const thead = t.querySelector('thead')!;
        return {
          en: t.contains(a) ? (thead.contains(a) ? 'cabecera' : 'filas') : 'fuera',
          fija: !!a.closest('.sticky.left-0'),
          nombre: a.getAttribute('aria-label') ?? a.textContent,
          control: caja(a),
          cabecera: caja(thead),
          columna: caja(t.querySelector('tbody th')!),
          marco: caja(t.parentElement!),
          y: t.parentElement!.scrollTop,
        };
      });
    const comprobar = (f: Awaited<ReturnType<typeof foco>>) => {
      const c: BoundingBox = f.control;
      expect(c.left, f.nombre!).toBeGreaterThanOrEqual(f.marco.left - 1);
      expect(c.right, f.nombre!).toBeLessThanOrEqual(f.marco.right + 1);
      expect(c.bottom, f.nombre!).toBeLessThanOrEqual(f.marco.bottom + 1);
      if (f.en === 'filas') expect(doBoxesCollide(c, f.cabecera), f.nombre!).toBe(false);
      if (!f.fija) expect(doBoxesCollide(c, { ...f.columna, top: 0, bottom: 9999 }), f.nombre!).toBe(false);
    };
    const recorrer = async (tecla: string, en: string) => {
      let vistos = 0;
      for (let f = await foco(); f.en === en; f = await foco()) {
        comprobar(f);
        vistos++;
        await page.keyboard.press(tecla);
      }
      return vistos;
    };

    // Cabecera: 11 botones de orden y 11 filtros, con la tabla ya bajada; recorrerlos no la mueve en vertical.
    await marco(page).evaluate((e) => e.scrollTo(0, 400));
    await page.getByRole('button', { name: 'NOMBRE DEL FÁRMACO' }).focus();
    const y = (await foco()).y;
    expect(y).toBeGreaterThan(300);
    expect(await recorrer('Tab', 'cabecera')).toBe(22);
    await marco(page).evaluate((e, arriba) => e.scrollTo(e.scrollWidth, arriba), y);
    await page.getByLabel('Filtrar por EMPLEADO').focus();
    expect(await recorrer('Shift+Tab', 'cabecera')).toBe(22);
    await page.getByLabel('Filtrar por NOMBRE DEL FÁRMACO').focus();
    expect((await foco()).y).toBe(y);

    // Filas: dos botones en cada una de las 30.
    await cuerpo(page).last().getByRole('button').last().focus();
    expect(await recorrer('Shift+Tab', 'filas')).toBe(60);
    await cuerpo(page).first().getByRole('button').first().focus();
    expect(await recorrer('Tab', 'filas')).toBe(60);
  });

  test('números a la derecha, nombre largo recortado que se despliega y «—» sin nombre', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await abrir(page, FILAS_FECHA, CON_FECHA);
    const alinear = (nombre: string) =>
      cabeceras(page)
        .filter({ hasText: nombre })
        .evaluate((th) => {
          const i = [...th.parentElement!.children].indexOf(th);
          const td = document.querySelector('tbody tr')!.children[i]!;
          return [getComputedStyle(th).textAlign, getComputedStyle(td).textAlign];
        });
    expect(await alinear('UNIDADES DISPENSADAS')).toEqual(['right', 'right']);
    for (const c of ['CÓDIGO NACIONAL', 'LOTE']) expect(await alinear(c)).not.toContain('right');

    await expect(cuerpo(page).nth(1).getByRole('rowheader')).toContainText('—');
    const larga = page.getByRole('rowheader', { name: LARGO });
    const nombre = larga.getByTitle(LARGO);
    const alto = () => nombre.evaluate((e) => [e.clientHeight, e.scrollHeight] as const);
    const [visto, entero] = await alto();
    expect(entero).toBeGreaterThan(visto);
    await larga.getByRole('button').first().focus();
    await page.keyboard.press('Tab');
    const [abierto, total] = await alto();
    expect(abierto).toBe(total);
    expect(abierto).toBeGreaterThan(visto);

    await cuerpo(page)
      .first()
      .getByRole('button', { name: /^Copiar/ })
      .click();
    await page.getByRole('button', { name: 'Para hoja de cálculo con cabecera' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const [cab, fila] = (await page.evaluate(() => navigator.clipboard.readText())).split('\n');
    expect(cab).toBe(CON_FECHA.join('\t'));
    expect(fila).toBe(FILAS_FECHA[0]!.join('\t'));
  });
});

test.describe('en una pantalla táctil (specs/025)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 768, height: 1024 } });

  test('el nombre largo se lee entero sin ratón ni teclado', async ({ page }) => {
    await abrir(page, FILAS_FECHA, CON_FECHA);
    const larga = page.getByRole('rowheader', { name: LARGO });
    const [visto, entero] = await larga
      .getByTitle(LARGO)
      .evaluate((e) => [e.clientHeight, e.scrollHeight] as const);
    expect(visto).toBe(entero);
    const [celdaFija, m] = [(await larga.boundingBox())!, (await marco(page).boundingBox())!];
    expect(celdaFija.width).toBeLessThanOrEqual(m.width / 2);
    await larga.getByRole('button', { name: /^Copiar fila/ }).tap();
    await expect(page.getByRole('dialog', { name: 'Copiar fila' })).toBeVisible();
  });
});

test.describe('filtros activos (specs/025, historia 2)', () => {
  const lista = (page: Page) => page.getByRole('list', { name: 'Filtros activos' });

  test('se ven, se quitan de uno en uno y todos a la vez', async ({ page }) => {
    await abrir(page);
    await expect(lista(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'CADUCIDAD' }).click();
    await expect(estado(page)).toContainText('Orden: CADUCIDAD, ascendente');
    await page.getByRole('button', { name: 'CADUCIDAD' }).click();
    await expect(estado(page)).toContainText('Orden: CADUCIDAD, descendente');

    await buscador(page).fill('Amoxi');
    await page.getByLabel('Filtrar por LOTE').fill('a59');
    await expect(recuento(page)).toHaveText('6 de 600 filas');
    await expect(lista(page).getByRole('button')).toHaveText(['Búsqueda: Amoxi', 'LOTE: a59']);
    await expect(page.getByRole('columnheader', { name: 'LOTE' })).toContainText('con filtro');
    await expect(page.getByRole('columnheader', { name: 'LOTE' }).locator('svg')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'CADUCIDAD' })).not.toContainText('con filtro');

    const quitar = lista(page).getByRole('button', { name: 'Quitar el filtro LOTE: a59' });
    await quitar.focus();
    await page.keyboard.press('Enter');
    await expect(recuento(page)).toHaveText('300 de 600 filas');
    await expect(lista(page).getByRole('button')).toHaveText(['Búsqueda: Amoxi']);
    await expect(page.getByLabel('Filtrar por LOTE')).toHaveValue('');
    await expect(estado(page)).toBeFocused();

    await page.getByLabel('Filtrar por LOTE').fill('a59');
    await page.getByRole('button', { name: 'Quitar filtros' }).click();
    await expect(recuento(page)).toHaveText('600 de 600 filas');
    await expect(lista(page)).toHaveCount(0);
    await expect(buscador(page)).toHaveValue('');
    await expect(estado(page)).toBeFocused();
    await expect(estado(page)).toContainText('Orden: CADUCIDAD, descendente');
  });

  test('un texto muy largo no ensancha la página y el filtro de la ficha también aparece', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await abrir(page);
    const ancho = () => page.evaluate(() => document.documentElement.scrollWidth);
    const antes = await ancho();
    await buscador(page).fill('x'.repeat(200));
    await expect(lista(page).getByRole('button')).toBeVisible();
    expect(await ancho()).toBe(antes);
    await page.getByRole('button', { name: 'Quitar filtros' }).click();
    await page
      .getByRole('button', { name: /^Ver medicamento: Amoxi/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Filtrar la tabla por este medicamento' }).click();
    await expect(lista(page).getByRole('button')).toHaveText(['CÓDIGO NACIONAL: 570016']);
  });
});

test.describe('columnas a la vista (specs/025, historia 3)', () => {
  const casilla = (page: Page, c: string) => page.getByRole('checkbox', { name: c, exact: true });
  const nombres = (page: Page) =>
    cabeceras(page).evaluateAll((ths) => ths.map((t) => t.textContent!.replace(/ [↑↓↕].*$/, '').trim()));
  const abrirControl = (page: Page) => page.getByText('Columnas', { exact: true }).click();
  const ESENCIALES = [
    'NOMBRE DEL FÁRMACO',
    'FECHA',
    'TIPO DE SALIDA',
    'CÓDIGO NACIONAL',
    'LOTE',
    'CADUCIDAD',
    'UNIDADES DISPENSADAS',
  ];
  const TODAS = ['NOMBRE DEL FÁRMACO', ...CON_FECHA.filter((c) => c !== 'NOMBRE DEL FÁRMACO')];

  test('ocultar no cambia filas, filtros ni orden; la copia y el fichero llevan todas', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const pedidas = await abrir(page, FILAS_FECHA, CON_FECHA);
    const descargar = async () => {
      const espera = page.waitForRequest((r) => r.url().includes('formato=xlsx'));
      await page.getByRole('button', { name: 'Salidas XLSX', exact: true }).click();
      return (await espera).url();
    };
    const antes = await descargar();
    expect(await nombres(page)).toEqual(TODAS);
    await expect(estado(page)).not.toContainText('oculta');

    await page.getByLabel('Filtrar por VETERINARIO').fill('garcia');
    await page.getByRole('button', { name: 'VETERINARIO', exact: false }).last().click();
    await page.getByRole('button', { name: 'UNIDADES DISPENSADAS' }).click();
    await expect(recuento(page)).toHaveText('15 de 30 filas');
    const filas = () => cuerpo(page).getByRole('rowheader').allTextContents();
    const vistas = await filas();

    // Con teclado: se abre el control y se desmarca la columna.
    await page.getByText('Columnas', { exact: true }).focus();
    await page.keyboard.press('Enter');
    await casilla(page, 'VETERINARIO').focus();
    await page.keyboard.press('Space');
    await expect(estado(page)).toContainText('1 columna oculta');
    expect(await nombres(page)).toEqual(TODAS.filter((c) => c !== 'VETERINARIO'));
    expect(await filas()).toEqual(vistas);
    await expect(page.getByRole('button', { name: 'Quitar el filtro VETERINARIO: garcia' })).toBeVisible();
    await casilla(page, 'UNIDADES DISPENSADAS').uncheck();
    await expect(estado(page)).toContainText('2 columnas ocultas');
    await expect(estado(page)).toContainText('Orden: UNIDADES DISPENSADAS, ascendente');
    expect(await filas()).toEqual(vistas);

    // La búsqueda general sigue mirando las ocultas, y se avisa.
    const aviso = page.getByText('La búsqueda incluye las columnas ocultas.');
    await expect(aviso).toHaveCount(0);
    await buscador(page).fill('garcía');
    await expect(recuento(page)).toHaveText('15 de 30 filas');
    await expect(aviso).toBeVisible();

    await cuerpo(page)
      .first()
      .getByRole('button', { name: /^Copiar/ })
      .click();
    await expect(page.getByRole('dialog')).toContainText(
      'Se copian todas las columnas, también las ocultas.',
    );
    await page.getByRole('button', { name: 'Para hoja de cálculo con cabecera' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await page.evaluate(() => navigator.clipboard.readText())).split('\n')).toEqual([
      CON_FECHA.join('\t'),
      FILAS_FECHA[1]!.join('\t'),
    ]);
    expect(await descargar()).toBe(antes);
    expect(pedidas.filter((p) => p.includes('formato=json'))).toHaveLength(1);

    await page.getByRole('button', { name: 'Mostrar todas' }).click();
    expect(await nombres(page)).toEqual(TODAS);
    await expect(estado(page)).not.toContainText('oculta');
    await expect(aviso).toHaveCount(0);
  });

  test('«Solo lo esencial»; el medicamento no se puede ocultar ni quitando todas', async ({ page }) => {
    await abrir(page, FILAS_FECHA, CON_FECHA);
    await abrirControl(page);
    await expect(casilla(page, 'NOMBRE DEL FÁRMACO')).toBeChecked();
    await expect(casilla(page, 'NOMBRE DEL FÁRMACO')).toBeDisabled();
    await page.getByRole('button', { name: 'Solo lo esencial' }).click();
    expect(await nombres(page)).toEqual(ESENCIALES);
    await expect(estado(page)).toContainText('4 columnas ocultas');
    for (const c of ESENCIALES.slice(1)) await casilla(page, c).uncheck();
    expect(await nombres(page)).toEqual(['NOMBRE DEL FÁRMACO']);
    await expect(estado(page)).toContainText('10 columnas ocultas');
    await expect(cuerpo(page)).toHaveCount(30);
  });

  test('se recuerda por registro mientras no se sale de la página', async ({ page }) => {
    await abrir(page, FILAS_FECHA, CON_FECHA);
    await abrirControl(page);
    await casilla(page, 'EMPLEADO').uncheck();
    await expect(estado(page)).toContainText('1 columna oculta');

    await page.getByLabel('Hasta').fill('2026-12-10');
    const recarga = page.waitForResponse((r) => r.url().includes('hasta=2026-12-10'));
    await page.getByRole('button', { name: 'Ver salidas' }).click();
    await recarga;
    await expect(page.getByRole('checkbox', { name: 'EMPLEADO', exact: true })).toBeHidden(); // tabla nueva
    await expect(estado(page)).toContainText('1 columna oculta');

    await page.getByRole('button', { name: 'Ver entradas', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'entradas', exact: true })).toBeVisible();
    await expect(estado(page)).not.toContainText('oculta');
    await page.getByRole('button', { name: 'Ver salidas' }).click();
    await expect(estado(page)).toContainText('1 columna oculta');

    await page.goto('/retiradas');
    await page.goBack();
    await page.getByRole('button', { name: 'Ver salidas' }).click();
    await expect(recuento(page)).toHaveText('30 de 30 filas');
    await expect(estado(page)).not.toContainText('oculta');
  });
});

test.describe('páginas (specs/025, historia 5)', () => {
  const MUCHAS: Fila[] = Array.from({ length: 5000 }, (_, i) => [
    `Fármaco ${i + 1}`,
    '01/12/2026',
    '30/06/2027',
    `A${i}`,
    '570016',
    1,
    '',
  ]);
  const boton = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

  test('primera, última y una página concreta', async ({ page }) => {
    await abrir(page, MUCHAS);
    const paginaActual = page.getByRole('status').filter({ hasText: /^Página/ });
    const primera = cuerpo(page).first().getByRole('rowheader');
    const campo = page.getByLabel('Ir a la página');
    await expect(boton(page, 'Primera')).toBeDisabled();
    await expect(boton(page, 'Anterior')).toBeDisabled();

    await marco(page).evaluate((e) => e.scrollTo(0, 500));
    await boton(page, 'Última').click();
    await expect(paginaActual).toHaveText('Página 50 de 50');
    await expect(primera).toContainText('Fármaco 4901');
    expect(await marco(page).evaluate((e) => e.scrollTop)).toBe(0);
    await expect(boton(page, 'Última')).toBeDisabled();
    await expect(boton(page, 'Siguiente')).toBeDisabled();

    await campo.fill('25');
    await campo.press('Enter');
    await expect(paginaActual).toHaveText('Página 25 de 50');
    await expect(primera).toContainText('Fármaco 2401');

    const error = page.getByRole('alert').filter({ hasText: 'Escribe un número entre 1 y 50.' });
    for (const malo of ['0', '51', '2,5', '-1', 'abc', '']) {
      await campo.fill(malo);
      await boton(page, 'Ir').click();
      await expect(error).toBeVisible();
      await expect(campo).toHaveAttribute('aria-invalid', 'true');
      await expect(paginaActual).toHaveText('Página 25 de 50');
      await campo.fill('26');
      await boton(page, 'Ir').click();
      await expect(error).toHaveCount(0);
      await boton(page, 'Anterior').click();
      await expect(paginaActual).toHaveText('Página 25 de 50');
    }
    await boton(page, 'Primera').click();
    await expect(paginaActual).toHaveText('Página 1 de 50');

    await campo.fill('99');
    await boton(page, 'Ir').click();
    await expect(error).toBeVisible();
    await buscador(page).fill('Fármaco 12');
    await expect(paginaActual).toHaveText('Página 1 de 2');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await buscador(page).fill('Fármaco 4999');
    await expect(recuento(page)).toHaveText('1 de 5000 filas');
    for (const b of ['Primera', 'Anterior', 'Siguiente', 'Última', 'Ir'])
      await expect(boton(page, b)).toHaveCount(0);
  });

  test('con el teclado, el foco no se pierde al desactivarse el botón pulsado', async ({ page }) => {
    await abrir(page, MUCHAS.slice(0, 300));
    const paginaActual = page.getByRole('status').filter({ hasText: /^Página/ });
    const campo = page.getByLabel('Ir a la página');
    const pulsar = async (nombre: string, pagina: number) => {
      await boton(page, nombre).focus();
      await page.keyboard.press('Enter');
      await expect(paginaActual).toHaveText(`Página ${pagina} de 3`);
    };
    await pulsar('Última', 3);
    await expect(paginaActual).toBeFocused();
    // En una página intermedia el botón sigue activo y conserva el foco.
    await pulsar('Anterior', 2);
    await expect(boton(page, 'Anterior')).toBeFocused();
    await pulsar('Anterior', 1);
    await expect(paginaActual).toBeFocused();
    await pulsar('Siguiente', 2);
    await expect(boton(page, 'Siguiente')).toBeFocused();
    await pulsar('Siguiente', 3);
    await expect(paginaActual).toBeFocused();
    await pulsar('Primera', 1);
    await expect(paginaActual).toBeFocused();
    await campo.fill('3');
    await campo.press('Enter');
    await expect(paginaActual).toHaveText('Página 3 de 3');
    await expect(campo).toBeFocused();
  });
});

for (const ancho of [768, 375])
  test(`a ${ancho} px las acciones siguen a la vista al desplazar la tabla`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 800 });
    await abrir(page);
    expect(await marco(page).evaluate((e) => ((e.scrollLeft = e.scrollWidth), e.scrollLeft))).toBeGreaterThan(
      0,
    );
    const boton = page.getByRole('button', { name: /^Copiar fila/ }).first();
    const [b, m] = [(await boton.boundingBox())!, (await marco(page).boundingBox())!];
    const fija = (await cuerpo(page).first().getByRole('rowheader').boundingBox())!;
    expect(fija.width).toBeLessThanOrEqual(m.width / 2);
    expect(b.x).toBeGreaterThanOrEqual(m.x);
    expect(b.x + b.width).toBeLessThanOrEqual(m.x + m.width);
    await boton.click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

test('con filas, filtros y el control de columnas abierto cumple el estilo común en claro y en oscuro (specs/023)', async ({
  page,
}) => {
  await abrir(page, FILAS_FECHA, CON_FECHA);
  await page.getByLabel('Filtrar por LOTE').fill('A');
  await page.locator('summary', { hasText: 'Columnas' }).click();
  await page.addStyleTag({ content: '*, ::before, ::after { transition: none !important }' });
  for (const oscuro of [false, true]) {
    await page.evaluate((o) => document.documentElement.classList.toggle('dark', o), oscuro);
    expect(await auditarPantalla(page)).toEqual([]);
  }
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
  const medir = (accion: 'filtrar' | 'ordenar' | 'ocultar') =>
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
      } else if (a === 'ocultar') {
        const caja = [...document.querySelectorAll('details label')]
          .find((l) => l.textContent === 'COLUMNA 5')!
          .querySelector('input')!;
        caja.click();
        listo = () =>
          ![...document.querySelectorAll('th')].some((x) => x.textContent?.startsWith('COLUMNA 5 '));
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
  const ocultar = await medir('ocultar'); // specs/025, SC-006
  const filtrar = await medir('filtrar');
  console.warn(`SC-002: ordenar ${ordenar} ms, filtrar ${filtrar} ms; ocultar una columna ${ocultar} ms`);
  expect(ocultar).toBeLessThan(1000);
  expect(ordenar).toBeLessThan(1000);
  expect(filtrar).toBeLessThan(1000);
});
