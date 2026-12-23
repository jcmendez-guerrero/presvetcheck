import { expect, test, type Page } from '@playwright/test';

/** Menú lateral plegable (specs/023, historia 1). */
const lateral = (page: Page) => page.getByLabel('Barra lateral de navegación');
const nav = (page: Page) => page.getByRole('navigation', { name: 'Navegación principal' });
const boton = (page: Page) => page.getByRole('button', { name: /^(Plegar|Desplegar) menú$/ });
const etiqueta = (page: Page, texto: string) =>
  nav(page).getByRole('link', { name: texto, exact: true }).locator('span');
const ancho = async (page: Page) => (await lateral(page).boundingBox())!.width;
const anchoContenido = async (page: Page) => (await page.locator('main').boundingBox())!.width;

async function abrir(page: Page, ruta = '/', alto = 800) {
  await page.setViewportSize({ width: 1280, height: alto });
  await page.goto(ruta);
  await expect(boton(page)).toBeVisible();
}
async function plegar(page: Page) {
  await page.getByRole('button', { name: 'Plegar menú' }).click();
  await expect.poll(() => ancho(page)).toBeLessThanOrEqual(80);
}

/** El nombre emergente se ve entero, a la derecha de su icono y a su misma altura. */
async function esperarJuntoAlIcono(page: Page, texto: string) {
  const enlace = nav(page).getByRole('link', { name: texto, exact: true });
  await expect(etiqueta(page, texto)).toHaveCSS('opacity', '1');
  const icono = (await enlace.locator('svg').boundingBox())!;
  const nombre = (await etiqueta(page, texto).boundingBox())!;
  expect(nombre.width).toBeGreaterThan(30);
  expect(nombre.x).toBeGreaterThan(icono.x + icono.width);
  expect(Math.abs(nombre.y + nombre.height / 2 - (icono.y + icono.height / 2))).toBeLessThanOrEqual(2);
}

test('plegar libera al menos 170 px de contenido y desplegar lo devuelve', async ({ page }) => {
  await abrir(page);
  const antes = await anchoContenido(page);
  expect(await ancho(page)).toBe(256);
  await plegar(page);
  await expect.poll(async () => (await anchoContenido(page)) - antes).toBeGreaterThanOrEqual(170);
  await page.getByRole('button', { name: 'Desplegar menú' }).click();
  await expect.poll(() => ancho(page)).toBe(256);
});

test('recargar y navegar conservan el menú plegado', async ({ page }) => {
  await abrir(page);
  await plegar(page);
  await page.reload();
  await expect(boton(page)).toHaveAccessibleName('Desplegar menú');
  expect(await ancho(page)).toBeLessThanOrEqual(80);
  await nav(page).getByRole('link', { name: 'Recepciones', exact: true }).click();
  await expect(page).toHaveURL(/\/recepciones/);
  expect(await ancho(page)).toBeLessThanOrEqual(80);
});

test('el nombre de cada opción sale junto a su icono con ratón y con teclado', async ({ page }) => {
  await abrir(page, '/', 500);
  await plegar(page);
  await page.mouse.move(700, 400);
  await expect(etiqueta(page, 'Inicio')).toHaveCSS('opacity', '0');
  await nav(page).getByRole('link', { name: 'Inicio', exact: true }).hover();
  await esperarJuntoAlIcono(page, 'Inicio');

  // Con el menú desplazado (ventana de 500 px de alto).
  const ayuda = nav(page).getByRole('link', { name: 'Ayuda', exact: true });
  await ayuda.scrollIntoViewIfNeeded();
  await ayuda.hover();
  await esperarJuntoAlIcono(page, 'Ayuda');

  // Con teclado: Tab desde el botón pasa por las opciones.
  await page.mouse.move(700, 400);
  await boton(page).focus();
  await page.keyboard.press('Tab');
  await expect(nav(page).getByRole('link', { name: 'Inicio', exact: true })).toBeFocused();
  await esperarJuntoAlIcono(page, 'Inicio');

  // Escape oculta el nombre sin mover el foco; al pasar a otra opción vuelve a salir.
  await page.keyboard.press('Escape');
  await expect(etiqueta(page, 'Inicio')).toHaveCSS('opacity', '0');
  await expect(nav(page).getByRole('link', { name: 'Inicio', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await esperarJuntoAlIcono(page, 'Nueva Receta');
});

test('al plegar con el ratón, el nombre de la opción ya enfocada sale junto a su icono', async ({ page }) => {
  await abrir(page);
  await boton(page).focus();
  await page.keyboard.press('Tab');
  await plegar(page);
  await expect(nav(page).getByRole('link', { name: 'Inicio', exact: true })).toBeFocused();
  await esperarJuntoAlIcono(page, 'Inicio');
});

test('plegar no toca un formulario a medias ni mueve el foco del campo', async ({ page }) => {
  await abrir(page, '/retiradas/nueva');
  const lote = page.getByLabel(/^Lote/);
  await lote.fill('AB');
  await lote.press('End');
  await page.getByRole('button', { name: 'Plegar menú' }).click();
  await expect(lote).toBeFocused();
  await page.keyboard.type('CD');
  await expect(lote).toHaveValue('ABCD');
});

test('con teclado el foco se queda en el botón, que anuncia su estado', async ({ page }) => {
  await abrir(page);
  await boton(page).focus();
  await expect(boton(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Enter');
  await expect(boton(page)).toBeFocused();
  await expect(boton(page)).toHaveAttribute('aria-expanded', 'false');
  const controla = await boton(page).getAttribute('aria-controls');
  await expect(page.locator(`[id="${controla}"]`)).toHaveAccessibleName('Navegación principal');
});

test('por debajo de 1024 px manda el cajón con textos y al volver se respeta lo guardado', async ({
  page,
}) => {
  await abrir(page);
  await plegar(page);
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(lateral(page)).toBeHidden();
  await page.getByRole('button', { name: 'Abrir menú de navegación' }).click();
  const cajon = page.getByRole('dialog', { name: 'Menú de navegación principal' });
  await expect(cajon.getByText('Recepciones', { exact: true })).toBeVisible();
  expect((await cajon.getByText('Recepciones', { exact: true }).boundingBox())!.width).toBeGreaterThan(60);
  await cajon.getByRole('button', { name: 'Cerrar menú' }).click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => ancho(page)).toBeLessThanOrEqual(80);
});

test('un grupo sin opciones permitidas no deja rótulo ni separador', async ({ page }) => {
  await abrir(page);
  await plegar(page);
  const rotulos = nav(page).getByRole('heading');
  const separadores = nav(page).locator('[data-separador]');
  await expect(rotulos).toHaveCount(4);
  await expect(separadores).toHaveCount(3);
  // Con un rol sin opciones propias quedan solo los dos grupos con opciones para todo el mundo.
  await page.route('**/api/me', async (r) => {
    const respuesta = await r.fetch();
    const yo = (await respuesta.json()) as object;
    await r.fulfill({ response: respuesta, json: { ...yo, roles: ['garante'] } });
  });
  await page.reload();
  await expect(rotulos).toHaveCount(2);
  await expect(separadores).toHaveCount(1);
});

test('el aviso de demostración se ve plegado y desplegado, y el botón también en ventanas bajas', async ({
  page,
}) => {
  await abrir(page, '/', 500);
  await expect(page.getByText(/^Modo demostración/)).toBeInViewport();
  await nav(page).getByRole('link', { name: 'Ayuda', exact: true }).scrollIntoViewIfNeeded();
  await expect(boton(page)).toBeInViewport({ ratio: 1 });
  await plegar(page);
  await expect(page.getByText(/^Modo demostración/)).toBeInViewport();
  await expect(boton(page)).toBeInViewport({ ratio: 1 });
  const caja = (await boton(page).boundingBox())!;
  expect(Math.min(caja.width, caja.height)).toBeGreaterThanOrEqual(44);
});

test('plegado, cada opción se encuentra por su nombre y lleva a su pantalla con una pulsación', async ({
  page,
}) => {
  await abrir(page);
  await plegar(page);
  for (const [nombre, ruta] of [
    ['Nueva Receta', '/recetas/nueva'],
    ['Venta Mostrador', '/venta?canal=presencial'],
    ['Pedido Online', '/venta?canal=online'],
    ['Recepciones', '/recepciones'],
    ['Retiradas', '/retiradas'],
    ['Pendientes', '/pendientes'],
    ['Libros y Registros', '/registros'],
    ['Trazabilidad', '/trazabilidad'],
    ['Vademécum', '/vademecum'],
    ['Histórico Asistente', '/asistente/historico'],
    ['Ayuda', '/ayuda'],
    ['Inicio', '/'],
  ] as const) {
    const opcion = nav(page).getByRole('link', { name: nombre, exact: true });
    await opcion.click();
    await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(ruta);
    await expect(opcion).toHaveAttribute('aria-current', 'page');
  }
});

test('con movimiento reducido el menú cambia de ancho al instante', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await abrir(page);
  const duraciones = await page.evaluate(() =>
    [...document.querySelectorAll('*')].map((el) => parseFloat(getComputedStyle(el).transitionDuration)),
  );
  expect(Math.max(...duraciones)).toBeLessThan(0.001);
  await page.getByRole('button', { name: 'Plegar menú' }).click();
  // La transición de 0,01 ms termina al pintar el siguiente fotograma.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await ancho(page)).toBeLessThanOrEqual(80);
});
