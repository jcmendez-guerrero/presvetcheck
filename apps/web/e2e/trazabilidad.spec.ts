import { expect, test, type Page } from '@playwright/test';

/** Trazabilidad por lote (specs/022). Datos inventados. */

async function retirar(page: Page, lote: string) {
  await page.goto('/retiradas/nueva');
  await page.getByLabel(/^Código nacional/).fill('570016');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page.getByText(/CLAVUBAY/i).first()).toBeVisible();
  await page.getByLabel(/^Lote/).fill(lote);
  await page.getByLabel(/^Caducidad/).fill('2026-11');
  await page.getByLabel(/^Unidades/).fill('2');
  await page.getByLabel(/^Motivo/).selectOption('CADUCADO');
  await page.getByLabel('Actualizar stock en Siweb360').uncheck();
  await page.getByRole('button', { name: 'Confirmar retirada' }).click();
  await expect(page.getByRole('heading', { name: 'Retirada registrada' })).toBeVisible();
}

async function buscar(page: Page, texto: string) {
  await page.goto('/trazabilidad');
  await page.getByTestId('campo-escaneo').fill(texto);
  await page.getByTestId('campo-escaneo').press('Enter');
}

const movimiento = (o: object) => ({
  fecha: '2026-02-01',
  unidades: 1,
  unidadesTexto: null,
  lote: 'TRZ-1',
  referencia: null,
  importado: false,
  anulado: false,
  proveedor: null,
  motivo: null,
  empleado: 'Empleada de prueba',
  fechaAnulacion: null,
  altaManual: false,
  prescrito: null,
  documento: null,
  entradaId: null,
  ...o,
});
const RECORRIDO = {
  cn: '570016',
  lote: 'TRZ-1',
  nombre: 'Medicamento de prueba',
  escrituras: ['TRZ-1', 'trz-1'],
  caducidades: ['2027-06-30'],
  origenes: [
    {
      id: 'entrada-1',
      proveedor: 'Distribuidora Prueba',
      albaran: 'ALB-9',
      fecha: '2026-01-10',
      unidades: 10,
    },
  ],
  destinos: [
    { grupo: 'con_receta', unidades: 2, movimientos: 1, conFracciones: false },
    { grupo: 'sin_receta_presencial', unidades: 1, movimientos: 2, conFracciones: false },
    { grupo: 'retirada', unidades: 3, movimientos: 1, conFracciones: false },
  ],
  totales: { entradas: 10, salidas: 3, bajas: 3, altas: 0, conFracciones: false },
  saldo: 4,
  lotes: [],
  avisos: [],
  movimientos: [
    movimiento({
      id: 'entrada-1',
      grupo: 'entrada',
      tipo: 'entrada',
      fecha: '2026-01-10',
      unidades: 10,
      proveedor: 'Distribuidora Prueba',
      referencia: 'ALB-9',
      documento: { tipo: 'recepcion', id: 'r1' },
    }),
    movimiento({
      id: 's1',
      grupo: 'con_receta',
      tipo: 'salida_con_receta',
      unidades: 2,
      altaManual: true,
      referencia: 'REC-7',
      documento: { tipo: 'receta', id: 'x1' },
      entradaId: 'entrada-1',
    }),
    movimiento({ id: 's2', grupo: 'sin_receta_presencial', tipo: 'salida_presencial' }),
    movimiento({
      id: 's3',
      grupo: 'sin_receta_presencial',
      tipo: 'salida_presencial',
      unidades: 5,
      anulado: true,
      fechaAnulacion: '2026-02-03',
    }),
    movimiento({
      id: 'ajuste-1',
      grupo: 'retirada',
      tipo: 'baja',
      unidades: 3,
      motivo: 'Caducado',
      referencia: 'RET-2026-0001',
      documento: { tipo: 'retirada', id: 't1' },
    }),
  ],
  registrosDesde: '2021-03-01',
  generado: { at: '2026-03-10T09:30:00.000Z', por: 'Empleada de prueba' },
};
const simular = (page: Page, json: object = RECORRIDO) =>
  page.route('**/api/trazabilidad/recorrido?*', (r) =>
    r.request().url().includes('formato=xlsx')
      ? r.fulfill({ body: 'x', contentType: 'application/octet-stream' })
      : r.fulfill({ json }),
  );
const ABRIR = '/trazabilidad?cn=570016&lote=TRZ-1';

test('busca un lote, abre su recorrido, la retirada enlazada y recarga la dirección', async ({ page }) => {
  await retirar(page, 'TRZ-E2E-1');
  await buscar(page, 'trz-e2e-1');
  // El texto buscado no queda en la dirección (FR-023).
  await expect(page.getByText('1 resultado', { exact: true })).toBeVisible();
  expect(page.url()).not.toContain('trz');

  await page.getByRole('link', { name: /Lote TRZ-E2E-1/ }).click();
  await expect(page.getByRole('heading', { name: 'Trazabilidad del lote TRZ-E2E-1' })).toBeVisible();
  // No hay entrada de ese lote: se dice y no se supone un proveedor.
  await expect(page.getByText('No consta la entrada', { exact: true })).toBeVisible();
  await expect(page.getByText(/Han salido 2 envases más/)).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Trazabilidad del lote TRZ-E2E-1' })).toBeVisible();
  await page.getByRole('link', { name: /^RET-\d{4}-\d{4}$/ }).click();
  await expect(page.getByRole('heading', { name: 'Albarán de retirada de medicamentos' })).toBeVisible();
  await expect(page.getByText('TRZ-E2E-1')).toBeVisible();
});

test('un lote solo de cifras se abre igual', async ({ page }) => {
  await retirar(page, '0012345');
  await buscar(page, '0012345');
  await page.getByRole('link', { name: /Lote 0012345/ }).click();
  await expect(page.getByRole('heading', { name: 'Trazabilidad del lote 0012345' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Trazabilidad del lote 0012345' })).toBeVisible();
});

test('sin resultados lo dice, y un texto corto pide más', async ({ page }) => {
  await buscar(page, 'no-existe-este-lote');
  await expect(page.getByText(/No consta en los registros conservados/)).toBeVisible();
  await buscar(page, 'x');
  await expect(page.getByText(/escribe al menos 2 letras o números/)).toBeVisible();
});

test('al escanear un envase con lote abre directamente el recorrido', async ({ page }) => {
  await simular(page);
  await page.route('**/api/scan/parse', (r) =>
    r.fulfill({ json: { ok: true, cn: '570016', lote: 'TRZ-1', caducidad: '2027-06-30' } }),
  );
  await buscar(page, 'lectura');
  await expect(page.getByRole('heading', { name: 'Trazabilidad del lote TRZ-1' })).toBeVisible();
});

test('un envase sin lote leído con el lector abre el medicamento; tecleado, se busca tal cual', async ({
  page,
}) => {
  await retirar(page, 'TRZ-E2E-3');
  const SIN_LOTE = '010847000570016817261130';
  await page.goto('/trazabilidad');
  // El lector escribe como un teclado muy rápido; `fill` no pulsa teclas y cuenta como escrito a mano.
  await page.getByTestId('campo-escaneo').pressSequentially(SIN_LOTE);
  await page.getByTestId('campo-escaneo').press('Enter');
  await expect(page.getByRole('heading', { name: 'Trazabilidad del medicamento' })).toBeVisible();
  expect(new URL(page.url()).search).not.toContain('lote');

  const busqueda = page.waitForRequest('**/api/trazabilidad/buscar');
  await buscar(page, SIN_LOTE);
  expect((await busqueda).postDataJSON()).toEqual({ q: SIN_LOTE });
  await expect(page.getByText(/No consta en los registros conservados/)).toBeVisible();
});

test('recorrido: proveedor, destinos, saldo, anulada y enlaces de la empleada', async ({ page }) => {
  await simular(page);
  await page.goto(ABRIR);
  await expect(
    page.getByText(/Distribuidora Prueba: 10 envases el 10\/01\/2026, albarán ALB-9/),
  ).toBeVisible();
  await expect(page.getByText('Con receta: 2 envases')).toBeVisible();
  await expect(page.getByText('Saldo según los registros: 4')).toBeVisible();
  await expect(page.getByText(/no es el stock actual/)).toBeVisible();
  await expect(page.getByText(/Anulada el 03\/02\/2026: no cuenta/)).toBeVisible();
  await expect(page.getByText('Salida con receta · registrada después de la entrega')).toBeVisible();
  await expect(page.getByText(/Entró con el albarán ALB-9 de Distribuidora Prueba/)).toBeVisible();
  for (const nombre of ['ALB-9', 'REC-7', 'RET-2026-0001'])
    await expect(page.getByRole('link', { name: nombre })).toBeVisible();
});

test('administración ve el enlace a la retirada, pero no a recetas ni recepciones (FR-013)', async ({
  page,
}) => {
  await simular(page);
  await page.addInitScript(() => {
    localStorage.setItem('mmx.devUser', 'dev-admin');
    localStorage.setItem('mmx.devMfa', '1');
  });
  await page.goto(ABRIR);
  await expect(page.getByRole('link', { name: 'RET-2026-0001' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'REC-7' })).toBeVisible();
  for (const nombre of ['ALB-9', 'REC-7'])
    await expect(page.getByRole('link', { name: nombre })).toHaveCount(0);
});

test('descarga el Excel y al imprimir no salen el menú ni los botones', async ({ page }) => {
  await simular(page);
  await page.goto(ABRIR);
  await expect(page.getByTestId('asistente-abrir')).toBeVisible();
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar Excel' }).click();
  expect((await descarga).suggestedFilename()).toBe('trazabilidad-570016-TRZ-1.xlsx');

  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Imprimir' })).toBeHidden();
  await expect(page.getByTestId('asistente-abrir')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Otra búsqueda' })).toBeHidden();
  await expect(page.getByRole('navigation').first()).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Trazabilidad del lote TRZ-1' })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(RECORRIDO.movimientos.length + 1);
});

/** Un medicamento con un lote conocido, uno sin entrada y movimientos sin lote (FR-007b). */
const MEDICAMENTO = {
  ...RECORRIDO,
  lote: null,
  escrituras: [],
  lotes: [
    { lote: 'TRZ-1', caducidades: ['2027-06-30'], totales: RECORRIDO.totales, saldo: 4 },
    {
      lote: 'TRZ-2',
      caducidades: [],
      totales: { entradas: 0, salidas: 1, bajas: 0, altas: 0, conFracciones: false },
      saldo: -1,
    },
    {
      lote: null,
      caducidades: [],
      totales: { entradas: 5, salidas: 0, bajas: 0, altas: 0, conFracciones: false },
      saldo: 5,
    },
  ],
  movimientos: [
    ...RECORRIDO.movimientos,
    movimiento({
      id: 'entrada-2',
      grupo: 'entrada',
      tipo: 'entrada',
      unidades: 5,
      lote: null,
      importado: true,
    }),
  ],
};
const simularMedicamento = (page: Page) =>
  page.route('**/api/trazabilidad/recorrido?*', (r) =>
    r.fulfill({ json: new URL(r.request().url()).searchParams.has('lote') ? RECORRIDO : MEDICAMENTO }),
  );

test('sin saber el lote: del buscador al medicamento completo y de ahí a un lote', async ({ page }) => {
  await retirar(page, 'TRZ-E2E-2');
  await buscar(page, '570016');
  await page.getByRole('link', { name: 'Ver el medicamento completo' }).click();
  await expect(page.getByRole('heading', { name: 'Trazabilidad del medicamento' })).toBeVisible();
  const lotes = page.getByRole('region', { name: 'Lotes' });
  await lotes.getByRole('link', { name: 'TRZ-E2E-2' }).click();
  await expect(page.getByRole('heading', { name: 'Trazabilidad del lote TRZ-E2E-2' })).toBeVisible();
  await page.getByRole('link', { name: 'Ver el medicamento completo' }).click();
  await expect(page.getByRole('heading', { name: 'Trazabilidad del medicamento' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Trazabilidad del medicamento' })).toBeVisible();
});

test('el medicamento completo enseña lo que no tiene lote y los lotes sin entrada', async ({ page }) => {
  await simularMedicamento(page);
  await page.goto('/trazabilidad?cn=570016');
  const lotes = page.getByRole('region', { name: 'Lotes' });
  await expect(lotes.getByRole('row')).toHaveCount(4);
  await expect(lotes.getByRole('row', { name: /^Sin lote/ })).toContainText('5');
  await expect(lotes.getByRole('row', { name: /TRZ-2/ })).toContainText('No consta la entrada');
  const movimientos = page.getByRole('region', { name: 'Movimientos' });
  await expect(movimientos.getByRole('columnheader', { name: 'Lote' })).toBeVisible();
  await expect(movimientos.getByRole('cell', { name: 'Sin lote' })).toBeVisible();
});

test('un medicamento con 6.000 movimientos se muestra completo en menos de 3 s (SC-003) @rendimiento', async ({
  page,
}) => {
  const venta = MEDICAMENTO.movimientos[1]!;
  const movimientos = [
    MEDICAMENTO.movimientos[0]!,
    ...Array.from({ length: 5999 }, (_, i) => ({ ...venta, id: `v${i}`, lote: `TRZ-${i % 100}` })),
  ];
  const lotes = Array.from({ length: 100 }, (_, i) => ({ ...MEDICAMENTO.lotes[0]!, lote: `TRZ-${i}` }));
  const origenes = Array.from({ length: 500 }, (_, i) => ({
    ...RECORRIDO.origenes[0]!,
    id: `entrada-${i + 1}`,
  }));
  await simular(page, { ...MEDICAMENTO, movimientos, lotes, origenes });
  await page.goto('/trazabilidad');
  await expect(page.getByTestId('campo-escaneo')).toBeVisible();
  const t0 = Date.now();
  await page.goto('/trazabilidad?cn=570016');
  const filas = page.getByRole('region', { name: 'Movimientos' }).locator('tbody tr');
  await expect(filas).toHaveCount(6000);
  await expect(filas.first()).toBeVisible();
  const ms = Date.now() - t0;
  console.warn(`página con 6.000 movimientos: ${ms} ms`);
  expect(ms).toBeLessThan(3000);
});
