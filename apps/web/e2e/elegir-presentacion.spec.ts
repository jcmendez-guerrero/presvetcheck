import { expect, test, type Page } from '@playwright/test';

/**
 * Elegir otro tamaño del mismo medicamento (specs/033), con la API real. Hoy hay existencias de CLAVUBAY de 10 (570016) y
 * de 20 comprimidos (570017), pero no de 100 (570019). La receta de demostración trae el de 10: se cambia al confirmarla.
 */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);
const HOY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(Date.now());
const titulo = 'Dispensación registrada';

async function hastaDispensar(page: Page, cn: string) {
  await page.route('**/api/recetas/*/confirmacion', async (ruta) => {
    const r = ruta.request().postDataJSON() as { lineas: object[] };
    await ruta.continue({ postData: { ...r, lineas: r.lineas.map((l) => ({ ...l, cn })) } });
  });
  await page.goto('/');
  await page.getByTestId('boton-receta').click();
  await page
    .getByTestId('subir-receta')
    .setInputFiles({ name: 'receta.png', mimeType: 'image/png', buffer: PNG });
  await page.getByTestId('enviar-receta').click();
  // Número propio: la receta de demostración puede constar ya como dispensada por otra prueba.
  await page.getByLabel(/^Nº de receta/).fill(`FORMATO-${Date.now()}`);
  await page.getByTestId('especie').selectOption('14');
  await page.getByTestId('firma').check();
  await page.getByTestId('comprobado').check();
  await page.getByTestId('evaluar').click();
  await page.getByTestId('dispensar-1').click();
  await page.getByTestId('abrir-presentaciones').click();
  await expect(page.getByTestId('elegir-presentacion')).toBeVisible();
}

async function aMano(page: Page, lote: string, envases: number) {
  await page.getByRole('button', { name: 'Introducir los datos a mano' }).click();
  await page.getByLabel('Lote', { exact: true }).fill(lote);
  await page.getByLabel('Caducidad', { exact: true }).fill('2067-11-30');
  await page.getByLabel('Envases', { exact: true }).fill(String(envases));
}

/** Ventas y registro simulados, como en lotes-vendidos.spec.ts: en estas pruebas no hay Siweb360. */
async function formacion(page: Page) {
  const consultas: { cn: string }[] = [];
  const registros: Record<string, unknown>[] = [];
  await page.route('**/api/inventario/movimientos/retrospectivo', async (ruta) => {
    const cuerpo = ruta.request().postDataJSON() as { cn: string };
    consultas.push(cuerpo);
    await ruta.fulfill({
      json: {
        estado: 'NO_ENCONTRADO',
        ...cuerpo,
        unidadesEncontradas: 0,
        movimientos: [],
        lotes: [],
        propuesto: null,
        unidadesSinLote: 0,
        motivoSinLotes: 'SIN_VENTAS',
      },
    });
  });
  await page.route('**/api/dispensaciones', async (ruta) => {
    registros.push(ruta.request().postDataJSON() as Record<string, unknown>);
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

test('en vivo se elige el pequeño aunque quede el recetado, y se puede cerrar el resto', async ({ page }) => {
  await hastaDispensar(page, '570017');
  await expect(page.getByTestId('presentacion-570017')).toBeChecked();
  await expect(page.getByTestId('lote-recomendado')).toHaveText('CLV20-2708');
  // La de 100 supera lo recetado: se ve, con el motivo, pero no se puede elegir.
  await expect(page.getByTestId('presentacion-570019')).toBeDisabled();
  await expect(page.getByTestId('elegir-presentacion')).toContainText('sería mayor que la prescrita');

  await page.getByTestId('presentacion-570016').check();
  await expect(page.getByTestId('lote-recomendado')).toHaveText('CLV-2611');
  await expect(page.getByTestId('compara-envases')).toContainText('Máximo que admite la receta2');

  await aMano(page, 'CLV-2611', 1);
  await expect(page.getByTestId('compara-envases')).not.toContainText('faltan');
  await page.getByTestId('confirmar-dispensacion').click();
  await expect(page.getByText('Confirma el cambio de formato con el cliente')).toBeVisible();
  await page.getByLabel(/He explicado al cliente/).check();
  await page.getByTestId('cerrar-resto').check();
  await page.getByTestId('confirmar-dispensacion').click();
  await expect(page.getByRole('heading', { name: titulo })).toBeVisible();
});

test('la casilla del resto solo aparece si queda algo por entregar', async ({ page }) => {
  await hastaDispensar(page, '570017');
  await page.getByTestId('presentacion-570016').check();
  await expect(page.getByTestId('cerrar-resto')).toHaveCount(0);
  await aMano(page, 'CLV-2611', 1);
  await expect(page.getByTestId('cerrar-resto')).toBeVisible();
  await page.getByLabel('Envases', { exact: true }).fill('2');
  await expect(page.getByTestId('cerrar-resto')).toHaveCount(0);
});

test('en formación se registra el envase pequeño que se entregó', async ({ page }) => {
  const { consultas, registros } = await formacion(page);
  await hastaDispensar(page, '570019');
  await page.getByLabel(/Activar modo formación/).check();
  await page.getByLabel(/Fecha original de la dispensación/).fill(HOY);
  // Sin existencias hoy: en una entrega pasada no cuentan.
  await expect(page.getByTestId('presentacion-570019')).toBeChecked();
  await page.getByTestId('presentacion-570016').check();
  await expect(page.getByTestId('elegir-presentacion')).toContainText('Hasta 10 envases');
  await expect.poll(() => consultas.at(-1)?.cn).toBe('570016');

  await aMano(page, 'B2026', 3);
  await page.getByLabel(/He explicado al cliente/).check();
  await page.getByTestId('confirmar-dispensacion').click();
  await expect(page.getByRole('heading', { name: titulo })).toBeVisible();
  expect(registros[0]).toMatchObject({
    cn: '570016',
    modo: 'retrospectivo',
    confirmaCambioFormato: true,
    cerrarResto: false,
    envases: [{ lote: 'B2026', unidades: 3 }],
  });
});

test('al cambiar de presentación avisa y quita los envases y las confirmaciones', async ({ page }) => {
  await hastaDispensar(page, '570017');
  await page.getByTestId('presentacion-570016').check();
  await aMano(page, 'CLV-2611', 1);
  await page.getByLabel(/He explicado al cliente/).check();

  page.once('dialog', (d) => void d.dismiss());
  await page.getByTestId('presentacion-570017').click();
  await expect(page.getByTestId('presentacion-570016')).toBeChecked();
  await expect(page.getByLabel('Lote', { exact: true })).toHaveCount(1);

  page.once('dialog', (d) => void d.accept());
  await page.getByTestId('presentacion-570017').click();
  await expect(page.getByTestId('presentacion-570017')).toBeChecked();
  await expect(page.getByLabel('Lote', { exact: true })).toHaveCount(0);
  await page.getByTestId('presentacion-570016').check();
  await expect(page.getByLabel(/He explicado al cliente/)).not.toBeChecked();
});

test('en alta manual se puede elegir también la que supera lo recetado, sin confirmaciones', async ({
  page,
}) => {
  await page.route(/\/api\/recetas\/[0-9a-f-]{36}$/, async (ruta) => {
    const r = await ruta.fetch();
    await ruta.fulfill({ response: r, json: { ...((await r.json()) as object), origen: 'manual' } });
  });
  await hastaDispensar(page, '570017');
  await page.getByTestId('presentacion-570019').check();
  await expect(page.getByTestId('elegir-presentacion')).toContainText('Se registrará con aviso');
  await expect(page.getByLabel(/He explicado al cliente/)).toHaveCount(0);
});
