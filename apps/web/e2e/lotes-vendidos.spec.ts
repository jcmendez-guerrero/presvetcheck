import { expect, test, type Page } from '@playwright/test';

/**
 * Lote propuesto en modo formación (specs/021). Sin Siweb360 en estas pruebas, se interceptan la consulta de ventas y el
 * registro; lo que comprueba el servidor se prueba en apps/api/test/dispensacion-retrospectiva.test.ts.
 */
const LOTE = { lote: 'B2026', caducidad: '2027-06-30', unidades: 1, documentos: ['T-2026-000101'] };
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);
const diaMadrid = (hace: number) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(Date.now() - hace * 86_400_000);

/** `fallos`: cuántas consultas fallan antes de responder bien. */
async function interceptar(page: Page, fallos = 0) {
  const consultas: Record<string, unknown>[] = [];
  const registros: { envases: Record<string, unknown>[] }[] = [];
  await page.route('**/api/inventario/movimientos/retrospectivo', async (ruta) => {
    const cuerpo = ruta.request().postDataJSON() as Record<string, unknown>;
    consultas.push(cuerpo);
    if (consultas.length <= fallos)
      return ruta.fulfill({
        status: 503,
        json: { error: { code: 'SIWEB_NO_DISPONIBLE', message: 'Siweb360 no responde' } },
      });
    await ruta.fulfill({
      json: {
        estado: 'OK',
        cn: cuerpo.cn,
        fechaOriginal: cuerpo.fechaOriginal,
        unidadesEncontradas: 1,
        unidadesRequeridas: 1,
        movimientos: [],
        lotes: [LOTE],
        propuesto: LOTE,
        unidadesSinLote: 0,
        motivoSinLotes: null,
      },
    });
  });
  await page.route('**/api/dispensaciones', async (ruta) => {
    registros.push(ruta.request().postDataJSON() as (typeof registros)[number]);
    await ruta.fulfill({
      status: 201,
      json: {
        dispensaciones: ['prueba'],
        recordatorioTpv: [],
        avisos: [],
        forzado: [],
        apartarReceta: null,
        notaAdministracion: null,
        resguardo: null,
      },
    });
  });
  return { consultas, registros };
}

/** Receta de demostración hasta la pantalla de dispensación, como en humo.spec.ts. */
async function hastaDispensar(page: Page) {
  await page.goto('/');
  await nuevaReceta(page);
  await expect(page.getByTestId('lote-recomendado')).toBeVisible();
}

/** Desde Inicio, sin recargar la página. */
async function nuevaReceta(page: Page) {
  await page.getByTestId('boton-receta').click();
  await page
    .getByTestId('subir-receta')
    .setInputFiles({ name: 'receta.png', mimeType: 'image/png', buffer: PNG });
  await page.getByTestId('enviar-receta').click();
  // Número propio: la receta de demostración puede constar ya como dispensada por otra prueba.
  await page.getByLabel(/^Nº de receta/).fill(`LOTES-${Date.now()}`);
  await page.getByTestId('especie').selectOption('14');
  await page.getByTestId('firma').check();
  await page.getByTestId('comprobado').check();
  await page.getByTestId('evaluar').click();
  await page.getByTestId('dispensar-1').click();
}

/** Presenta la receta como alta manual: solo importa lo que hace la pantalla de dispensación. */
const comoAltaManual = (page: Page) =>
  page.route(/\/api\/recetas\/[0-9a-f-]{36}$/, async (ruta) => {
    const r = await ruta.fetch();
    const json = (await r.json()) as { confirmacion: object | null };
    const confirmacion = json.confirmacion && { ...json.confirmacion, fechaOriginal: diaMadrid(0) };
    await ruta.fulfill({ response: r, json: { ...json, origen: 'manual', confirmacion } });
  });

const activarFormacion = async (page: Page, dia: string) => {
  await page.getByLabel(/Activar modo formación/).check();
  await page.getByLabel(/Fecha original de la dispensación/).fill(dia);
};

test('el lote vendido ese día se confirma antes de registrar', async ({ page }) => {
  const { consultas, registros } = await interceptar(page);
  await hastaDispensar(page);
  // En vivo no se consulta ni se propone nada.
  await expect(page.getByTestId('lote-vendido')).toHaveCount(0);
  expect(consultas).toHaveLength(0);

  await activarFormacion(page, diaMadrid(0));
  await expect(page.getByTestId('lote-vendido')).toContainText('B2026');
  await expect(page.getByTestId('confirmar-dispensacion')).toBeDisabled();
  await expect(page.getByText(/Para registrar la dispensación, confirma el lote/)).toBeVisible();

  await page.getByTestId('confirmar-lote').click();
  await expect(page.getByTestId('confirmar-lote')).toBeDisabled();
  await page.getByTestId('confirmar-dispensacion').click();
  await expect(page.getByRole('heading', { name: 'Dispensación registrada' })).toBeVisible();
  expect(registros[0]!.envases).toMatchObject([
    { lote: 'B2026', caducidad: '2027-06-30', unidades: 1, metodoCaptura: 'ventas_dia' },
  ]);
});

test('al desactivar el modo o cambiar la fecha se descarta lo confirmado, no lo escrito', async ({
  page,
}) => {
  const { consultas } = await interceptar(page);
  await hastaDispensar(page);
  await activarFormacion(page, diaMadrid(0));
  await page.getByRole('button', { name: 'Introducir los datos a mano' }).click();
  await page.getByLabel('Lote', { exact: true }).fill('A-MANO');
  await page.getByTestId('confirmar-lote').click();
  await expect(page.getByLabel('Lote', { exact: true })).toHaveCount(2);

  await page.getByLabel(/Fecha original de la dispensación/).fill(diaMadrid(1));
  await expect(page.getByLabel('Lote', { exact: true })).toHaveCount(1);
  await expect(page.getByLabel('Lote', { exact: true })).toHaveValue('A-MANO');
  await expect.poll(() => consultas.map((c) => c.fechaOriginal)).toEqual([diaMadrid(0), diaMadrid(1)]);

  await page.getByTestId('confirmar-lote').click();
  await expect(page.getByLabel('Lote', { exact: true })).toHaveCount(2);
  await page.getByLabel(/Activar modo formación/).uncheck();
  await expect(page.getByLabel('Lote', { exact: true })).toHaveCount(1);
  await expect(page.getByTestId('lote-vendido')).toHaveCount(0);
});

test('en alta manual no se consultan las ventas ni aparece la propuesta', async ({ page }) => {
  const { consultas } = await interceptar(page);
  await hastaDispensar(page);
  await comoAltaManual(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Escanea el envase' })).toBeVisible();
  await expect(page.getByTestId('lote-recomendado')).toHaveCount(0);
  await expect(page.getByTestId('lote-vendido')).toHaveCount(0);
  expect(consultas).toHaveLength(0);
});

test('un lote escrito ocupa el sitio del confirmado, con aviso y sin impedir el registro', async ({
  page,
}) => {
  const { registros } = await interceptar(page);
  await hastaDispensar(page);
  await activarFormacion(page, diaMadrid(0));
  await page.getByTestId('confirmar-lote').click();
  await page.getByRole('button', { name: 'Introducir los datos a mano' }).click();
  await expect(page.getByLabel('Lote', { exact: true })).toHaveCount(1);
  await page.getByLabel('Lote', { exact: true }).fill('C2026');
  await expect(page.getByText(/No consta en las ventas de ese día: lote C2026/)).toBeVisible();

  await page.getByTestId('confirmar-dispensacion').click();
  await expect(page.getByRole('heading', { name: 'Dispensación registrada' })).toBeVisible();
  expect(registros[0]!.envases).toMatchObject([{ lote: 'C2026', metodoCaptura: 'manual' }]);
});

test('si la consulta falla se puede reintentar', async ({ page }) => {
  await interceptar(page, 1);
  await hastaDispensar(page);
  await activarFormacion(page, diaMadrid(0));
  await expect(page.getByText(/No se han podido consultar las ventas/)).toBeVisible();
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByTestId('lote-vendido')).toContainText('B2026');
});

test('en una sustitución se consultan las ventas del sustituto, no las del prescrito', async ({ page }) => {
  const { consultas } = await interceptar(page);
  const sustitucion = '00000000-0000-4000-8000-000000000021';
  await page.route(`**/api/sustituciones/${sustitucion}`, (ruta) =>
    ruta.fulfill({
      json: {
        cnPropuesto: '999901',
        restantes: 7,
        prescrito: { nombre: 'Prescrito' },
        sustituto: { nombre: 'Sustituto', laboratorio: null },
      },
    }),
  );
  await hastaDispensar(page);
  await page.goto(`${new URL(page.url()).pathname}?sustitucion=${sustitucion}`);
  await activarFormacion(page, diaMadrid(0));
  await expect(page.getByTestId('lote-vendido')).toBeVisible();
  expect(consultas.map((c) => c.cn)).toEqual(['999901']);
  // El máximo es el del sustituto, no el número de envases de la receta (specs/033, US6).
  await expect(page.getByText('Máximo que admite la receta').locator('..')).toContainText('7');
});

test('con varios lotes, elegir otro corrige la elección anterior', async ({ page }) => {
  const { registros } = await interceptar(page);
  const lotes = [{ ...LOTE, lote: 'A2026' }, LOTE];
  await page.route('**/api/inventario/movimientos/retrospectivo', async (ruta) => {
    const { cn, fechaOriginal } = ruta.request().postDataJSON() as { cn: string; fechaOriginal: string };
    await ruta.fulfill({
      json: {
        estado: 'OK',
        cn,
        fechaOriginal,
        unidadesEncontradas: 2,
        unidadesRequeridas: 1,
        movimientos: [],
        lotes,
        propuesto: null,
        unidadesSinLote: 0,
        motivoSinLotes: null,
      },
    });
  });
  await hastaDispensar(page);
  await activarFormacion(page, diaMadrid(0));
  await page.getByRole('button', { name: /Elegir: lote A2026/ }).click();
  await page.getByRole('button', { name: /Elegir: lote B2026/ }).click();
  await expect(page.getByLabel('Lote', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Elegir: lote A2026/ })).toBeEnabled();
  await page.getByTestId('confirmar-dispensacion').click();
  await expect(page.getByRole('heading', { name: 'Dispensación registrada' })).toBeVisible();
  expect(registros[0]!.envases).toMatchObject([{ lote: 'B2026', metodoCaptura: 'ventas_dia' }]);
});

test('en alta manual no se pide confirmar el lote aunque se acabe de consultar en formación', async ({
  page,
}) => {
  const { consultas } = await interceptar(page);
  await hastaDispensar(page);
  await activarFormacion(page, diaMadrid(0));
  await expect(page.getByText(/confirma el lote vendido ese día/)).toBeVisible();

  // Mismo producto y fecha, sin recargar: la consulta anterior sigue en memoria.
  await page.getByRole('link', { name: 'Inicio', exact: true }).first().click();
  await comoAltaManual(page);
  await nuevaReceta(page);
  await expect(page.getByText('Receta de alta manual: entrega ya realizada')).toBeVisible();
  await expect(page.getByText(/confirma el lote vendido ese día/)).toHaveCount(0);
  expect(consultas).toHaveLength(1);
});
