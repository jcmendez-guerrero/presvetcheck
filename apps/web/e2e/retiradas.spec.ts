import { expect, test, type Page } from '@playwright/test';
import { esperarFilaResaltada, fondoDe } from './helpers';

/** Retirada de medicamentos con albarán (specs/018): alta, albarán original sin «Copia» y reaperturas con «Copia». */
test('la empleada registra una retirada de un caducado y obtiene su albarán', async ({ page }) => {
  await page.goto('/retiradas/nueva');
  await expect(page.getByRole('heading', { name: 'Nueva retirada de medicamentos' })).toBeVisible();

  await page.getByLabel(/^Código nacional/).fill('570016');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page.getByText(/CLAVUBAY/i).first()).toBeVisible();
  await page.getByLabel(/^Lote/).fill('CLV-2611');
  await page.getByLabel(/^Caducidad/).fill('2026-11');
  await page.getByLabel(/^Unidades/).fill('1');
  await page.getByLabel(/^Motivo/).selectOption('CADUCADO');
  await page.getByLabel('Actualizar stock en Siweb360').uncheck();
  await page.getByRole('button', { name: 'Confirmar retirada' }).click();

  await expect(page.getByRole('heading', { name: 'Retirada registrada' })).toBeVisible();
  await expect(page.getByText(/Albarán RET-\d{4}-\d{4} registrado/)).toBeVisible();
  // Línea sin marcar: recordatorio para darla de baja a mano.
  await expect(page.getByText('Da de baja a mano en Siweb360')).toBeVisible();

  await page.getByRole('button', { name: 'Ver e imprimir el albarán' }).click();
  await expect(page.getByRole('heading', { name: 'Albarán de retirada de medicamentos' })).toBeVisible();
  await expect(page.getByText('CLV-2611')).toBeVisible();
  await expect(page.getByText('COPIA', { exact: true })).toHaveCount(0);

  // Cualquier otra apertura del mismo albarán es una copia, también recargar.
  await expect(page).not.toHaveURL(/original/);
  await page.reload();
  await expect(page.getByText('COPIA', { exact: true })).toBeVisible();
});

test('rellena caducidad y proveedor del lote, también al escanear, y no arrastra los de otro lote', async ({
  page,
}) => {
  const lote = (l: string, caducidad: string, nombre: string) => ({
    lote: l,
    caducidad,
    proveedores: [{ id: null, nombre }],
  });
  await page.route('**/api/retiradas/lotes?*', (r) =>
    r.fulfill({
      json: {
        cn: '570016',
        nombre: 'CLAVUBAY',
        psicotropo: false,
        stock: [],
        lotes: [lote('A1', '2027-01-31', 'Proveedor Uno'), lote('A123', '2028-03-31', 'Proveedor Dos')],
      },
    }),
  );
  await page.route('**/api/scan/parse', (r) =>
    r.fulfill({ json: { ok: true, cn: '570016', lote: 'A1', caducidad: '2027-01-31' } }),
  );
  await page.goto('/retiradas/nueva');
  await page.getByTestId('campo-escaneo').fill('lectura');
  await page.getByTestId('campo-escaneo').press('Enter');
  const caducidad = page.getByLabel(/^Caducidad/);
  const proveedor = page.getByLabel(/^Proveedor/);
  await expect(proveedor).toHaveValue('t:Proveedor Uno');
  await expect(caducidad).toHaveValue('2027-01-31');

  await page.getByLabel(/^Lote/).fill('A12');
  await expect(proveedor).toHaveValue('');
  await expect(caducidad).toHaveValue('');
  await page.getByLabel(/^Lote/).fill('A123');
  await expect(proveedor).toHaveValue('t:Proveedor Dos');
  await expect(caducidad).toHaveValue('2028-03-31');

  // Lo que elige la persona no se cambia al corregir el lote.
  await caducidad.fill('2030-05');
  await page.getByLabel(/^Lote/).fill('A1');
  await expect(caducidad).toHaveValue('2030-05');
  await expect(proveedor).toHaveValue('t:Proveedor Uno');
});

test('«Lo devolvió un cliente» se envía solo si se marca, y sin una devolución registrada se rechaza', async ({
  page,
}) => {
  await page.goto('/retiradas/nueva');
  await page.getByLabel(/^Código nacional/).fill('570016');
  await page.getByLabel(/^Lote/).fill('SIN-DEVOLUCION');
  await page.getByLabel(/^Caducidad/).fill('2027-11');
  await page.getByLabel('Actualizar stock en Siweb360').uncheck();
  const casilla = page.getByRole('checkbox', { name: /Lo devolvió un cliente/ });
  await expect(casilla).not.toBeChecked();
  await casilla.check();
  const peticion = page.waitForRequest((r) => r.url().endsWith('/api/retiradas') && r.method() === 'POST');
  await page.getByRole('button', { name: 'Confirmar retirada' }).click();
  expect((await peticion).postDataJSON().lineas[0].devueltoPorCliente).toBe(true);
  await expect(page.getByRole('alert').filter({ hasText: /devolución de cliente/ })).toBeVisible();
});

test('una salida de retirada fallida se cierra como baja a mano, nunca como alta', async ({ page }) => {
  await page.route('**/api/outbox/revision', (r) =>
    r.fulfill({
      json: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          esRetirada: true,
          anulada: false,
          estado: 'failed',
          evidencia: 'SIWEB_STOCK_ILIMITADO',
          proximaComprobacion: null,
          cn: '570016',
          nombre: 'CLAVUBAY',
          lote: 'FALLA-1',
          unidades: 2,
          stockActual: null,
        },
      ],
    }),
  );
  await page.goto('/pendientes');
  await expect(page.getByText('Salida por retirada:')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lo he dado de baja a mano en Siweb360' })).toBeVisible();
  await expect(page.getByRole('button', { name: /dado de alta a mano/ })).toHaveCount(0);
});

test('dos lecturas seguidas crean dos líneas y un error tardío no borra el medicamento corregido', async ({
  page,
}) => {
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  let leidos = 0;
  await page.route('**/api/scan/parse', async (r) => {
    const n = ++leidos;
    await espera;
    await r.fulfill({ json: { ok: true, cn: '570016', lote: `SCAN-${n}`, caducidad: '2027-01-31' } });
  });
  let fallar = () => {};
  const tarde = new Promise<void>((r) => (fallar = r));
  await page.route('**/api/retiradas/lotes?*', async (r) => {
    if (r.request().url().includes('cn=111111')) {
      await tarde;
      return r.fulfill({ status: 404, json: { error: { code: 'NO_ENCONTRADO', message: 'No existe' } } });
    }
    return r.fulfill({
      json: { cn: '570016', nombre: 'CLAVUBAY', psicotropo: false, stock: [], lotes: [] },
    });
  });
  await page.goto('/retiradas/nueva');
  const campo = page.getByTestId('campo-escaneo');
  for (const lectura of ['uno', 'dos']) {
    await campo.fill(lectura);
    await campo.press('Enter');
  }
  await expect.poll(() => leidos).toBe(2);
  soltar();
  const lotes = page.getByLabel(/^Lote/);
  await expect(lotes).toHaveCount(2);
  expect((await lotes.evaluateAll((es) => es.map((e) => (e as HTMLInputElement).value))).sort()).toEqual([
    'SCAN-1',
    'SCAN-2',
  ]);

  const cn = page.getByLabel(/^Código nacional/).first();
  await cn.fill('111111');
  await cn.blur();
  await cn.fill('570016');
  await cn.blur();
  await expect(page.getByText('CLAVUBAY')).toHaveCount(2);
  const respuesta = page.waitForResponse('**/api/retiradas/lotes?cn=111111');
  fallar();
  await (await respuesta).finished();
  await page.evaluate(() => new Promise((r) => setTimeout(r, 100)));
  await expect(page.getByText('CLAVUBAY')).toHaveCount(2);
});

test('una salida en cola se puede sacar de ella para darla de baja a mano', async ({ page }) => {
  let cerrada: unknown = null;
  await page.route('**/api/pendientes', async (r) => {
    const res = await r.fetch();
    const linea = {
      envioEnCola: '00000000-0000-4000-8000-000000000002',
      cerradaAMano: false,
      lineaId: 'l1',
      retiradaId: 'r1',
      numero: 'RET-2026-0001',
      fecha: '2026-10-01',
      cn: '570016',
      nombre: 'CLAVUBAY',
      lote: 'COLA-1',
      unidades: 2,
    };
    await r.fulfill({
      response: res,
      json: { ...(await res.json()), retiradasSiweb: cerrada ? [] : [linea] },
    });
  });
  await page.route('**/api/outbox/*/cerrar', async (r) => {
    cerrada = r.request().postDataJSON();
    await r.fulfill({ json: { ok: true } });
  });
  await page.goto('/pendientes');
  const boton = page.getByRole('button', { name: /Sacar de la cola/ });
  await expect(boton).toBeDisabled();
  await page.getByLabel(/Por qué la das de baja a mano/).fill('Escritura apagada');
  await boton.click();
  await expect(page.getByText('No hay retiradas pendientes en Siweb360.')).toBeVisible();
  expect(cerrada).toEqual({ accion: 'resuelto_a_mano', nota: 'Escritura apagada' });
});

test('una salida de Siweb360 se vincula a las dos retiradas que cubre', async ({ page }) => {
  let guardada: unknown = null;
  const lineas = ['00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004'];
  await page.route('**/api/movimientos-siweb', (r) =>
    r.fulfill({
      json: {
        corte: '2026-10-01',
        movimientos: guardada
          ? []
          : [
              {
                id: 7,
                fecha: '2026-10-03T10:00:00Z',
                cn: '570016',
                nombre: 'CLAVUBAY',
                lote: null,
                caducidad: null,
                unidades: -5,
                motivoSiweb: 'expiry',
                referencia: null,
              },
            ],
      },
    }),
  );
  await page.route('**/api/movimientos-siweb/7/candidatos', (r) =>
    r.fulfill({
      json: {
        candidatos: lineas.map((id, i) => ({
          tipo: 'VINCULO_RETIRADA',
          id,
          fecha: '2026-10-02',
          nombre: `RET-2026-000${i + 1} · CLAVUBAY`,
          lote: `L-${i + 1}`,
          unidades: 3 - i,
        })),
      },
    }),
  );
  await page.route('**/api/movimientos-siweb/7/justificar', async (r) => {
    guardada = r.request().postDataJSON();
    await r.fulfill({ json: {} });
  });
  await page.goto('/pendientes');
  await page.getByLabel('Motivo').selectOption('VINCULO');
  await page.getByLabel(/RET-2026-0001/).check();
  await page.getByLabel(/RET-2026-0002/).check();
  await page.getByLabel('Nota').fill('Dadas de baja juntas');
  await page.getByRole('button', { name: 'Guardar justificación' }).click();
  await expect(page.getByText('No hay movimientos por justificar.')).toBeVisible();
  expect(guardada).toEqual({
    tipo: 'VINCULO_RETIRADA',
    retiradaLineaIds: lineas,
    nota: 'Dadas de baja juntas',
  });
});

test.describe('lista de retiradas (specs/025, historia 4)', () => {
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const retirada = (n: number, o: object = {}) => ({
    id: uuid(n),
    numero: `RET-2026-${String(n).padStart(4, '0')}`,
    fecha: '2026-12-01',
    estado: 'vigente',
    pendienteSiweb: false,
    importada: false,
    lineas: 1,
    motivos: ['CADUCADO'],
    proveedores: ['Proveedor de prueba'],
    ...o,
  });
  const TRES = [
    retirada(3, { fecha: '2027-01-02', lineas: 10 }),
    retirada(2, { fecha: '2026-12-15', lineas: 2, estado: 'anulada' }),
    retirada(1, { fecha: '2026-02-20', lineas: 3, importada: true }),
  ];
  const filas = (page: Page) => page.locator('tbody tr');
  const estado = (page: Page) => page.getByRole('status').filter({ hasText: /\d+ retiradas?/ });
  const numeros = (page: Page) => filas(page).getByRole('link').allTextContents();
  /** Simula la lista: con el lote «uno» hay una, con «nada» ninguna; `espera` retrasa las respuestas con filtros. */
  const abrir = async (page: Page, lista: object[] = TRES) => {
    const control = { espera: Promise.resolve() };
    await page.route('**/api/retiradas**', async (route) => {
      const lote = new URL(route.request().url()).searchParams.get('lote');
      if (lote) await control.espera;
      await route.fulfill({ json: lote === 'nada' ? [] : lote === 'uno' ? lista.slice(0, 1) : lista });
    });
    await page.goto('/retiradas');
    await expect(estado(page)).toHaveText(`${lista.length} retiradas`);
    return control;
  };

  test('ordena fechas, líneas y estado en ambos sentidos, y cada fila abre la suya', async ({ page }) => {
    await abrir(page);
    const [r1, r2, r3] = ['RET-2026-0001', 'RET-2026-0002', 'RET-2026-0003'];
    expect(await numeros(page)).toEqual([r3, r2, r1]);
    for (const [columna, asc] of [
      ['Fecha', [r1, r2, r3]],
      ['Líneas', [r2, r1, r3]],
      ['Estado', [r2, r1, r3]],
      ['Albarán', [r1, r2, r3]],
    ] as const) {
      const cabecera = page.getByRole('columnheader', { name: columna });
      await expect(cabecera).toHaveAttribute('aria-sort', 'none');
      await cabecera.getByRole('button').click();
      await expect(cabecera).toHaveAttribute('aria-sort', 'ascending');
      await expect(estado(page)).toHaveText(`3 retiradas · Orden: ${columna}, ascendente`);
      expect(await numeros(page)).toEqual(asc);
      await cabecera.getByRole('button').click();
      await expect(cabecera).toHaveAttribute('aria-sort', 'descending');
      await expect(estado(page)).toHaveText(`3 retiradas · Orden: ${columna}, descendente`);
      expect(await numeros(page)).toEqual([...asc].reverse());
    }
    await expect(filas(page).first().getByRole('link')).toHaveAttribute('href', `/retiradas/${uuid(3)}`);
  });

  test('recuento, «Quitar filtros» y la tabla sigue a la vista mientras carga', async ({ page }) => {
    const control = await abrir(page);
    const quitar = page.getByRole('button', { name: 'Quitar filtros' });
    await expect(quitar).toHaveCount(0);
    await page.getByRole('button', { name: 'Fecha' }).click();

    let soltar = () => {};
    control.espera = new Promise((r) => (soltar = r));
    await page.getByLabel('Lote').fill('uno');
    await expect(quitar).toBeVisible();
    await expect(filas(page)).toHaveCount(3);
    // Las filas son las de antes: se dice y se atenúan hasta que llega la respuesta.
    await expect(estado(page)).toHaveText('3 retiradas · Orden: Fecha, ascendente · Actualizando…');
    // Se ve, pero no se anuncia con cada tecla.
    await expect(estado(page).locator('[aria-hidden="true"]')).toHaveText('· Actualizando…');
    const ocupada = page.locator('[aria-busy="true"]').filter({ has: page.locator('table') });
    await expect(ocupada).toHaveCSS('opacity', '0.5');
    soltar();
    await expect(estado(page)).toHaveText('1 retirada · Orden: Fecha, ascendente');
    await expect(ocupada).toHaveCount(0);
    await expect(filas(page)).toHaveCount(1);

    await page.getByLabel('Lote').fill('nada');
    await expect(page.getByText('No hay retiradas con estos filtros.')).toBeVisible();
    await expect(estado(page)).toHaveText('0 retiradas · Orden: Fecha, ascendente');
    await page.getByLabel('Motivo').selectOption('CADUCADO');
    await quitar.click();
    await expect(filas(page)).toHaveCount(3);
    await expect(page.getByLabel('Lote')).toHaveValue('');
    await expect(page.getByLabel('Motivo')).toHaveValue('');
    await expect(estado(page)).toBeFocused();
    await expect(estado(page)).toHaveText('3 retiradas · Orden: Fecha, ascendente');
    await expect(quitar).toHaveCount(0);
  });

  test('sin retiradas ni filtros no habla de filtros', async ({ page }) => {
    await abrir(page, []);
    await expect(page.getByText('Todavía no hay retiradas.')).toBeVisible();
    await page.getByLabel('Lote').fill('nada');
    await expect(page.getByText('No hay retiradas con estos filtros.')).toBeVisible();
    await expect(page.getByText('Todavía no hay retiradas.')).toHaveCount(0);
  });

  for (const n of [499, 500])
    test(`con ${n} retiradas ${n === 500 ? '' : 'no '}avisa del límite`, async ({ page }) => {
      await abrir(
        page,
        Array.from({ length: n }, (_, i) => retirada(i + 1)),
      );
      await expect(
        page.getByText('Se muestran las 500 más recientes. Usa los filtros para ver las anteriores.'),
      ).toHaveCount(n === 500 ? 1 : 0);
    });

  test('Retiradas y Recepciones resaltan la fila como Registros', async ({ page }) => {
    await page.route('**/api/recepciones?**', (route) =>
      route.fulfill({
        json: {
          filas: [1, 2].map((n) => ({
            id: uuid(n),
            albaran: `ALB-${n}`,
            proveedor: 'Proveedor de prueba',
            fechaRecepcion: '2026-12-02',
            fechaCompra: '2026-12-01',
            registradaAt: '2026-12-02T09:00:00.000Z',
            estado: 'FINALIZADA',
          })),
          total: 2,
          pagina: 1,
          porPagina: 25,
          proveedores: [],
        },
      }),
    );
    const comprobar = async () => {
      for (const oscuro of [false, true]) {
        await page.evaluate((o) => document.documentElement.classList.toggle('dark', o), oscuro);
        await page.mouse.move(0, 0);
        const [una, otra] = [filas(page).nth(0), filas(page).nth(1)];
        const fondo = await fondoDe(una);
        expect(await fondoDe(otra)).not.toBe(fondo);
        await una.locator('td').nth(1).hover();
        await esperarFilaResaltada(una, fondo);
        await page.mouse.move(0, 0);
        await una.getByRole('link').focus();
        await esperarFilaResaltada(una, fondo);
        await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      }
    };
    await abrir(page);
    await comprobar();
    await page.goto('/recepciones');
    await expect(filas(page)).toHaveCount(2);
    await comprobar();
    await filas(page).nth(1).locator('td').nth(1).click();
    await expect(page).toHaveURL(new RegExp(`/recepciones/${uuid(2)}`));
  });
});
