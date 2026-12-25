import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/** DNI completo por obligación legal (specs/023), con la API de registros simulada. DNI sintéticos. */
const PROPIETARIO = '12345678Z';
const RETIRA = 'X1234567L';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const COLUMNAS = ['NOMBRE DEL FÁRMACO', 'LOTE', 'CÓDIGO NACIONAL'];
// En orden de llegada: C (con DNI), A (sin DNI), B (con DNI).
const TABLA = {
  nombre: 'Todas las salidas',
  columnas: COLUMNAS,
  filas: [
    ['Medicamento', 'C', '570016'],
    ['Medicamento', 'A', '570016'],
    ['Medicamento', 'B', '570016'],
  ],
  salidasConDni: [id(3), null, id(2)],
};
const APUNTE = {
  at: '2026-12-10T09:30:00.000Z',
  actor: '00000000-0000-4000-8000-00000000000a',
  nombre: 'Administración de prueba',
  resultado: 'concedida',
  tipo: 'exportacion',
  motivo: 'JUDICIAL_POLICIAL',
  motivoTexto: 'Requerimiento judicial o policial',
  motivoVersion: 'motivos-dni.v1@00000000',
  referencia: 'Diligencias 7/2026',
  destinatario: 'Juzgado de prueba',
  explicacion: null,
  alcance: {
    salidaId: null,
    desde: '2026-12-01',
    hasta: '2026-12-09',
    cn: '570016',
    lote: null,
    numSalidas: 4,
  },
  numDni: 5,
};

async function abrir(
  page: Page,
  usuario: 'dev-admin' | 'dev-veterinaria' | 'dev-empleado',
  o: { dobleFactor?: boolean; consultas?: object[] } = {},
) {
  const pedidas: { ruta: string; cuerpo: Record<string, unknown> | null }[] = [];
  await page.addInitScript(
    ([u, doble]) => {
      localStorage.setItem('mmx.devUser', u);
      if (doble) localStorage.setItem('mmx.devMfa', '1');
    },
    [usuario, o.dobleFactor !== false] as const,
  );
  await page.route('**/api/registros/**', async (route) => {
    const ruta = new URL(route.request().url()).pathname.replace('/api/registros/', '');
    const cuerpo = route.request().postDataJSON() as Record<string, unknown> | null;
    pedidas.push({ ruta, cuerpo });
    if (ruta === 'dni/motivos')
      return route.fulfill({
        json: {
          version: 'motivos-dni.v1@00000000',
          motivos: [
            { codigo: 'INSPECCION_SANITARIA', texto: 'Inspección sanitaria', exigeExplicacion: false },
            { codigo: 'OTRA_OBLIGACION', texto: 'Otra obligación legal', exigeExplicacion: true },
          ],
        },
      });
    if (ruta === 'dni/consulta') {
      if (String(cuerpo?.referencia).includes(PROPIETARIO))
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: 'VALIDACION',
              mensaje: 'No escribas un DNI o NIE',
              detalles: { campo: 'referencia' },
            },
          },
        });
      return route.fulfill({ json: { propietario: PROPIETARIO, retira: RETIRA } });
    }
    if (ruta === 'dni/exportacion/vista-previa') return route.fulfill({ json: { salidas: 4, dnis: 5 } });
    if (ruta === 'dni/exportacion')
      return route.fulfill({ body: 'x', contentType: 'application/octet-stream' });
    if (ruta === 'dni/consultas') return route.fulfill({ json: { consultas: o.consultas ?? [] } });
    return route.fulfill({ json: { tablas: [TABLA] } });
  });
  await page.goto('/registros');
  await page.getByLabel('Desde').fill('2026-12-01');
  await page.getByLabel('Hasta').fill('2026-12-18');
  await page.getByRole('button', { name: 'Todas las salidas', exact: true }).click();
  await expect(page.getByTestId('recuento')).toHaveText('3 de 3 filas');
  return pedidas;
}
const accion = (page: Page) => page.getByRole('button', { name: /^Ver DNI completo:/ });
const dialogo = (page: Page) => page.getByRole('dialog', { name: 'Ver DNI completo' });
const tarjeta = (page: Page) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'DNI completo por obligación legal' }) });
type Zona = ReturnType<typeof dialogo>;
async function justificar(zona: Zona) {
  await zona.getByLabel('Motivo legal').selectOption('INSPECCION_SANITARIA');
  await zona.getByLabel('Referencia').fill('Oficio 1/2026');
  await zona.getByLabel('Organismo o destinatario').fill('Inspección de prueba');
}

test('ordenar y filtrar piden la salida correcta; el DNI se oculta a los 2 minutos', async ({ page }) => {
  await page.clock.install();
  const pedidas = await abrir(page, 'dev-admin');
  await expect(accion(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'LOTE' }).click();
  const filas = page.locator('table').first().locator('tbody tr');
  await expect(filas.first().getByRole('button', { name: /DNI/ })).toHaveCount(0);
  await page.getByLabel('Filtrar por LOTE').fill('b');
  await expect(page.getByTestId('recuento')).toHaveText('1 de 3 filas');
  await accion(page).click();
  const d = dialogo(page);
  await expect(d.getByText('Esta consulta queda registrada.')).toBeVisible();
  await justificar(d);
  await d.getByRole('button', { name: 'Ver DNI completo' }).click();

  await expect(d).toContainText(`Propietario${PROPIETARIO}`);
  await expect(d).toContainText(`Persona que retiró el medicamento${RETIRA}`);
  await expect(d.getByText(/Se ocultará en (2:00|1:5\d)/)).toBeVisible();
  await expect(d.getByRole('status').first()).toHaveText('DNI a la vista durante 2 minutos.');
  expect(pedidas.find((p) => p.ruta === 'dni/consulta')?.cuerpo).toEqual({
    salidaId: id(2),
    motivo: 'INSPECCION_SANITARIA',
    referencia: 'Oficio 1/2026',
    destinatario: 'Inspección de prueba',
    explicacion: null,
  });

  await page.clock.runFor(100_000);
  await expect(d).toContainText(PROPIETARIO);
  await page.clock.runFor(21_000);
  await expect(d.getByText('El DNI se ha vuelto a ocultar.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(PROPIETARIO);
  await expect(page.locator('body')).not.toContainText(RETIRA);
});

test('Escape borra el DNI y al volver a abrir hay que justificarlo otra vez', async ({ page }) => {
  await abrir(page, 'dev-admin');
  await accion(page).first().click();
  const d = dialogo(page);
  await justificar(d);
  await d.getByRole('button', { name: 'Ver DNI completo' }).click();
  await expect(d).toContainText(PROPIETARIO);
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(PROPIETARIO);
  await expect(accion(page).first()).toBeFocused();
  await accion(page).first().click();
  await expect(d.getByLabel('Referencia')).toHaveValue('');
});

test('el error sale junto a su campo y la explicación solo se pide si el motivo la exige', async ({
  page,
}) => {
  const pedidas = await abrir(page, 'dev-admin');
  await accion(page).first().click();
  const d = dialogo(page);
  await justificar(d);
  await expect(d.getByLabel('Explicación')).toHaveCount(0);
  await d.getByLabel('Referencia').fill(`Titular ${PROPIETARIO}`);
  await d.getByRole('button', { name: 'Ver DNI completo' }).click();
  await expect(d.getByLabel('Referencia')).toHaveAttribute('aria-invalid', 'true');
  await expect(d.getByText('No escribas un DNI o NIE')).toBeVisible();
  await expect(d.getByLabel('Referencia')).toBeFocused();

  await d.getByLabel('Referencia').fill('Oficio 1/2026');
  await d.getByLabel('Motivo legal').selectOption('OTRA_OBLIGACION');
  await d.getByLabel('Explicación').fill('Obligación de prueba');
  await d.getByRole('button', { name: 'Ver DNI completo' }).click();
  await expect(d).toContainText(PROPIETARIO);
  expect(pedidas.filter((p) => p.ruta === 'dni/consulta').at(-1)?.cuerpo).toMatchObject({
    motivo: 'OTRA_OBLIGACION',
    explicacion: 'Obligación de prueba',
  });
});

test('sin doble factor, la acción y la tarjeta solo enseñan el aviso', async ({ page }) => {
  await abrir(page, 'dev-admin', { dobleFactor: false });
  const aviso = 'Para ver el DNI completo tienes que entrar con doble factor.';
  await expect(tarjeta(page).getByText(aviso)).toBeVisible();
  await expect(tarjeta(page).getByRole('button', { name: 'Comprobar' })).toHaveCount(0);
  await accion(page).first().click();
  await expect(dialogo(page).getByText(aviso)).toBeVisible();
  await expect(dialogo(page).getByLabel('Motivo legal')).toHaveCount(0);
});

test('exportar: comprobar, cambiar un filtro obliga a repetir, descargar y cancelar', async ({ page }) => {
  const pedidas = await abrir(page, 'dev-admin');
  const t = tarjeta(page);
  const comprobar = t.getByRole('button', { name: 'Comprobar' });
  const excel = t.getByRole('button', { name: 'Descargar Excel' });
  await expect(excel).toHaveCount(0);
  // Contar no exige la justificación; descargar, sí.
  await comprobar.click();
  await expect(t.getByText('Se incluirán 4 salidas con 5 DNI')).toBeVisible();
  await excel.click();
  await expect(t.getByLabel('Motivo legal')).toBeFocused();
  expect(pedidas.some((p) => p.ruta === 'dni/exportacion')).toBe(false);
  await justificar(t);

  await t.getByLabel('Código nacional (opcional)').fill('570016');
  await expect(excel).toHaveCount(0);
  await comprobar.click();
  await expect(excel).toBeVisible();
  await page.getByLabel('Hasta').fill('2026-12-17');
  await expect(excel).toHaveCount(0);
  await comprobar.click();

  const descarga = page.waitForEvent('download');
  await excel.click();
  expect((await descarga).suggestedFilename()).toBe('salidas-dni-completo-2026-12-01_2026-12-17.xlsx');
  await expect(t.getByText(/^Fichero descargado/)).toBeVisible();
  expect(pedidas.find((p) => p.ruta === 'dni/exportacion')?.cuerpo).toEqual({
    desde: '2026-12-01',
    hasta: '2026-12-17',
    cn: '570016',
    lote: null,
    motivo: 'INSPECCION_SANITARIA',
    referencia: 'Oficio 1/2026',
    destinatario: 'Inspección de prueba',
    explicacion: null,
    formato: 'xlsx',
  });

  await justificar(t);
  await comprobar.click();
  await t.getByRole('button', { name: 'Cancelar' }).click();
  await expect(excel).toHaveCount(0);
  await expect(t.getByLabel('Referencia')).toHaveValue('');
  expect(pedidas.filter((p) => p.ruta === 'dni/exportacion')).toHaveLength(1);
});

test('la veterinaria responsable ve la lista, no la exportación ni la acción de fila', async ({ page }) => {
  const una = {
    ...APUNTE,
    tipo: 'consulta',
    alcance: { salidaId: id(7), desde: null, hasta: null, cn: null, lote: null, numSalidas: null },
  };
  await abrir(page, 'dev-veterinaria', { consultas: [APUNTE, una] });
  const t = tarjeta(page);
  for (const x of [
    '10/12/26, 10:30',
    'Administración de prueba',
    'Exportación concedida',
    'Requerimiento judicial o policial',
    'Diligencias 7/2026',
    'Juzgado de prueba',
    `Una salida (ID ${id(7)})`,
    'Del 01/12/2026 al 09/12/2026, código nacional 570016, 4 salidas',
  ])
    await expect(t).toContainText(x);
  await expect(t.getByRole('button', { name: 'Comprobar' })).toHaveCount(0);
  await expect(t).not.toContainText(APUNTE.actor);
  await expect(accion(page)).toHaveCount(0);
});

test('lista vacía con su mensaje; el empleado no ve la tarjeta ni la acción', async ({ page, browser }) => {
  await abrir(page, 'dev-veterinaria');
  await expect(tarjeta(page).getByText('No hay consultas en este periodo.')).toBeVisible();
  const otra = await browser.newPage();
  const pedidas = await abrir(otra, 'dev-empleado');
  await expect(tarjeta(otra)).toHaveCount(0);
  await expect(accion(otra)).toHaveCount(0);
  expect(pedidas.some((p) => p.ruta.startsWith('dni/'))).toBe(false);
  await otra.close();
});

test('con la API de verdad: venta con DNI, consulta, exportación y rastro', async ({ page, request }) => {
  const venta = await request.post('/api/dispensaciones', {
    headers: { 'x-dev-user': 'dev-empleado' },
    data: {
      conReceta: false,
      canal: 'online',
      cn: '570025',
      envases: [
        {
          lote: 'ADQ-2703',
          caducidad: '2067-03-31',
          unidades: 1,
          metodoCaptura: 'manual',
          cnEscaneado: '570025',
        },
      ],
      propietario: {
        nombre: 'Cliente de prueba',
        movil: '600000000',
        dni: PROPIETARIO,
        direccion: 'Calle de prueba 1',
      },
    },
  });
  expect(venta.status(), await venta.text()).toBe(201);
  await page.addInitScript(() => {
    localStorage.setItem('mmx.devUser', 'dev-admin');
    localStorage.setItem('mmx.devMfa', '1');
  });
  await page.goto('/registros');
  await page.getByLabel(/^Incluir datos del propietario/).check();
  await page.getByRole('button', { name: 'Todas las salidas', exact: true }).click();
  await page.getByLabel('Filtrar por LOTE').fill('ADQ-2703');
  await expect(page.locator('table').first()).toContainText('678Z');
  await expect(page.locator('body')).not.toContainText(PROPIETARIO);
  await accion(page).first().click();
  const d = dialogo(page);
  await d.getByLabel('Motivo legal').selectOption('JUDICIAL_POLICIAL');
  await d.getByLabel('Referencia').fill('Diligencias 9/2026');
  await d.getByLabel('Organismo o destinatario').fill('Juzgado de prueba');
  await d.getByRole('button', { name: 'Ver DNI completo' }).click();
  await expect(d).toContainText(PROPIETARIO);
  await page.keyboard.press('Escape');

  const t = tarjeta(page);
  await expect(t.locator('tbody tr').first()).toContainText('Consulta concedida');
  await t.getByLabel('Lote (opcional)').fill('adq-2703');
  await justificar(t);
  await t.getByRole('button', { name: 'Comprobar' }).click();
  const descarga = page.waitForEvent('download');
  await t.getByRole('button', { name: 'Descargar CSV' }).click();
  const csv = await readFile(await (await descarga).path(), 'utf8');
  expect(csv).toContain(PROPIETARIO);
  await expect(t.locator('tbody tr').first()).toContainText('Exportación concedida');
  await expect(t).not.toContainText(PROPIETARIO);
});
