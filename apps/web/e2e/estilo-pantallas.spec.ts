import { expect, test, type Page } from '@playwright/test';
import { SUSTITUCION, auditarPantalla, recetaHastaResultado } from './helpers';

/** Estilo común y accesibilidad de todas las pantallas (specs/023, US2 a US4). */
const EMPLEADA = { 'x-dev-user': 'dev-empleado' };

/** Rutas sin datos previos y el perfil que las ve. */
const RUTAS: [string, string?][] = [
  ['/'],
  ['/recetas/nueva'],
  ['/venta?canal=presencial'],
  ['/recepciones'],
  ['/retiradas'],
  ['/retiradas/nueva'],
  ['/pendientes'],
  ['/registros'],
  ['/trazabilidad'],
  ['/vademecum'],
  ['/asistente/historico'],
  ['/ayuda'],
  ['/movil'],
  ['/recetas/manual/nueva', 'dev-veterinaria'],
  ['/analisis', 'dev-veterinaria'],
  ['/informe-anual', 'dev-veterinaria'],
  ['/contactos', 'dev-admin'],
  ['/admin', 'dev-admin'],
];
/** Pantallas que destacan una sola acción principal (FR-014). */
const UNA_ACCION = ['/', '/recepciones', '/retiradas', '/pendientes', '/registros'];

async function ir(page: Page, ruta: string, perfil = 'dev-empleado') {
  if (page.url() === 'about:blank') await page.goto('/ayuda');
  await page.evaluate((p) => localStorage.setItem('mmx.devUser', p), perfil);
  await page.goto(ruta);
  await asentar(page);
}
async function asentar(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.getByText(/^Cargando/)).toHaveCount(0);
}
async function enAmbosTemas(page: Page, nombre: string) {
  // Sin transiciones: si no, se mide un color a medio cambiar.
  await page.addStyleTag({
    content: '*, ::before, ::after { transition: none !important; animation: none !important }',
  });
  for (const oscuro of [false, true]) {
    await page.evaluate((o) => document.documentElement.classList.toggle('dark', o), oscuro);
    expect.soft(await auditarPantalla(page), `${nombre} (${oscuro ? 'oscuro' : 'claro'})`).toEqual([]);
  }
}
/** SC-006 y FR-021. Los 640 px equivalen a una ventana de 1280 px con el texto al 200 %. */
async function enTodosLosAnchos(page: Page, nombre: string) {
  const desborde = () =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const plegar = page.getByRole('button', { name: /^(Plegar|Desplegar) menú$/ });
  for (const width of [1920, 1280, 1024, 768, 640, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(50);
    expect.soft(await desborde(), `${nombre} a ${width} px`).toBeLessThanOrEqual(0);
    if (!(await plegar.isVisible())) continue;
    await plegar.click();
    expect.soft(await desborde(), `${nombre} a ${width} px, menú cambiado`).toBeLessThanOrEqual(0);
  }
  // En el teléfono se mide también lo demás.
  expect.soft(await auditarPantalla(page), `${nombre} a 360 px`).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 800 });
}
/** FR-019: al final de la página, el botón fijo «Preguntar» no tapa ningún control. */
async function sinTaparElFinal(page: Page) {
  const fijo = page.getByTestId('asistente-abrir');
  if (!(await fijo.isVisible())) return;
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const boton = (await fijo.boundingBox())!;
  for (const control of await page.locator('main').locator('a, button, input, select').all()) {
    const caja = await control.boundingBox();
    if (!caja || (await control.getAttribute('data-testid')) === 'asistente-abrir') continue;
    const tapado =
      caja.y < boton.y + boton.height &&
      caja.y + caja.height > boton.y &&
      caja.x < boton.x + boton.width &&
      caja.x + caja.width > boton.x;
    expect.soft(tapado, `«Preguntar» tapa ${await control.innerText()}`).toBe(false);
  }
}
const principales = (page: Page) => page.locator('main .bg-accion:visible');

test.describe('a 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  for (const [ruta, perfil] of RUTAS) {
    test(`${ruta} cumple contraste, letra, tamaño y ancho en los dos temas`, async ({ page }) => {
      await ir(page, ruta, perfil);
      if (UNA_ACCION.includes(ruta)) expect(await principales(page).count()).toBeLessThanOrEqual(1);
      await enAmbosTemas(page, ruta);
      await enTodosLosAnchos(page, ruta);
      await sinTaparElFinal(page);
    });
  }

  test('administración: una sola acción principal por pestaña (FR-014)', async ({ page }) => {
    await ir(page, '/admin', 'dev-admin');
    for (const pestana of await page.getByRole('tab').all()) {
      await pestana.click();
      await asentar(page);
      expect(await principales(page).count(), await pestana.innerText()).toBeLessThanOrEqual(1);
    }
  });

  test('receta: revisión, resultado y dispensación, con lo importante a la vista', async ({ page }) => {
    test.slow();
    await recetaHastaResultado(page, {
      enRevision: async () => {
        await enAmbosTemas(page, 'revisión');
        await enTodosLosAnchos(page, 'revisión');
      },
    });
    await expect(page.getByTestId('dispensar-1')).toBeVisible();
    await enAmbosTemas(page, 'resultado');
    const accion = page.getByTestId('dispensar-1');
    for (const l of [page.locator('main [data-decision]').first(), accion])
      await expect(l).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(principales(page)).toHaveCount(1);

    // La ubicación solo llega si Siweb360 la tiene; el stock de demostración no la trae.
    await page.route('**/evaluar', async (r) => {
      const respuesta = await r.fetch();
      const ev = await respuesta.json();
      ev.lineas[0].resultado.evidencias.presentaciones[0].lotes.recomendado.ubicacion = 'B-12';
      await r.fulfill({ response: respuesta, json: ev });
    });
    await accion.click();
    await expect(page.getByTestId('campo-escaneo')).toBeFocused();
    await asentar(page);
    for (const l of [
      page.getByTestId('lote-recomendado'),
      page.getByText(/^Caduca: /),
      page.getByText('B-12'),
      page.getByTestId('campo-escaneo'),
    ])
      await expect(l).toBeInViewport({ ratio: 1 });
    await expect(principales(page)).toHaveCount(1);
    await enAmbosTemas(page, 'dispensación');
    await enTodosLosAnchos(page, 'dispensación');
    await sinTaparElFinal(page);
  });

  test('recepción abierta con una línea', async ({ page, request }) => {
    const r = await request.post('/api/recepciones', {
      headers: EMPLEADA,
      data: { distribuidor: 'Distribuidora Prueba', albaran: `EST-${Date.now()}` },
    });
    const { id } = (await r.json()) as { id: string };
    await request.post(`/api/recepciones/${id}/lineas`, {
      headers: EMPLEADA,
      data: { cn: '570016', lote: 'L-1', caducidad: '2030-06-30', unidades: 3 },
    });
    await ir(page, `/recepciones/${id}`);
    await expect(principales(page)).toHaveCount(1);
    await enAmbosTemas(page, 'recepción');
    await enTodosLosAnchos(page, 'recepción');
  });

  test('sustitución en curso', async ({ page }) => {
    await page.route('**/api/sustituciones/x', (r) => r.fulfill({ json: SUSTITUCION }));
    await ir(page, '/sustituciones/x');
    await enAmbosTemas(page, 'sustitución');
    await enTodosLosAnchos(page, 'sustitución');
  });
});
