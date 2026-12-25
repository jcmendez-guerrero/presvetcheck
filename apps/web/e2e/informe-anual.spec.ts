import { expect, test, type Page } from '@playwright/test';

/** Informe anual de existencias (specs/030), de los datos al documento definitivo. */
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
  // Administración también puede confirmarlo desde el informe.
  await entrar(page, 'dev-admin');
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

test('explica el ajuste, los movimientos sin confirmar de un lote y lo que se deja fuera', async ({
  page,
}) => {
  const linea = {
    id: '00000000-0000-4000-8000-000000000001',
    origen: 'siweb',
    cn: '570016',
    nombre: 'MEDICAMENTO A',
    loteSiweb: 'L-1',
    caducidadSiweb: '2027-01-31',
    unidadesSiweb: 8,
    aviso: null,
    saldoRegistro: 8,
    saldoIncompleto: true,
    ajusteLista: 2,
    lote: null,
    caducidad: null,
    unidades: null,
    noEsMedicamento: false,
    ajuste: null,
    unidadesCierre: null,
    motivo: null,
    nota: null,
    confirmadaPor: null,
    confirmadaAt: null,
    estado: 'sin_confirmar',
  };
  await page.route('**/api/informe-anual/2025', async (r) => {
    const res = await r.fetch();
    const json = await res.json();
    Object.assign(json.confirmacion, {
      listaEstado: 'completa',
      listaAt: '2026-01-03T10:00:00Z',
      listaOmitidos: 12,
      total: 1,
    });
    json.calculo.avisos = [{ codigo: 'MOVIMIENTOS_SIN_CONFIRMAR', cantidad: 1 }];
    json.movimientosSinConfirmar = [
      { id: 9, fecha: '2025-10-03', nombre: 'MEDICAMENTO A', cn: '570016', lote: 'l-1', unidades: -1 },
    ];
    await r.fulfill({ response: res, json });
  });
  await page.route('**/api/informe-anual/2025/lineas', (r) =>
    r.fulfill({
      json: {
        lineas: [
          linea,
          {
            ...linea,
            id: '00000000-0000-4000-8000-000000000002',
            nombre: 'MEDICAMENTO B',
            loteSiweb: 'L-2',
            unidadesSiweb: 3,
            ajusteLista: -5,
          },
        ],
      },
    }),
  );
  await entrar(page, 'dev-veterinaria');
  await page.goto('/informe-anual?anio=2025');
  const fila = page.getByRole('row', { name: /MEDICAMENTO A/ });
  await expect(fila).toContainText(
    'Hoy hay 8. Como desde el 1 de enero de 2026 han salido 2, a 31 de diciembre había 10.',
  );
  await expect(fila).not.toContainText('Sale una cantidad negativa');
  await expect(page.getByRole('row', { name: /MEDICAMENTO B/ })).toContainText(
    'a 31 de diciembre había -2. Sale una cantidad negativa: puede faltar por registrar una salida de 2026',
  );
  await expect(fila).toContainText('Registros incompletos');
  await expect(fila.getByRole('link', { name: 'Salida de 1 el 03/10/2025 sin confirmar' })).toBeVisible();
  await expect(page.getByText('12 productos con stock ilimitado no están relacionados')).toBeVisible();
  await page.getByRole('link', { name: 'Ver los movimientos' }).click();
  await expect(page).toHaveURL(/#movimientos-sin-confirmar$/);
});

test('confirma los lotes, los da por definitivos y corrige con motivo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await entrar(page, 'dev-veterinaria');
  await page.goto('/informe-anual?anio=2025');
  const doc = page.getByRole('article');
  await expect(page.getByText('Cuenta solo cajas enteras. No cuentes las cajas empezadas')).toBeVisible();
  await page.getByRole('button', { name: /^(Traer|Actualizar) la lista/ }).click();
  await expect(page.getByText(/^Lista de Siweb360 del/)).toBeVisible();

  await page.getByRole('button', { name: /^Todas/ }).click();
  const fila = (lote: string) =>
    page.getByRole('row').filter({ has: page.getByRole('cell', { name: lote, exact: true }) });
  await fila('CLV-2705').getByRole('button', { name: 'Coincide' }).click();
  await expect(fila('CLV-2705')).toContainText('Confirmado');
  await expect(fila('CLV-2705')).toContainText('Por dev-veterinaria, ');

  // Otra cantidad: sin motivo no se guarda.
  await fila('AER-2712').getByRole('button', { name: 'Hay otra cantidad' }).click();
  const dialogo = page.getByRole('dialog');
  await dialogo.getByLabel('Unidades que hay').fill('99');
  await dialogo.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialogo.getByRole('alert')).toContainText('Elige el motivo de la diferencia');
  await dialogo.getByLabel('Motivo, si no coincide con Siweb360').selectOption('CADUCADO');
  await expect(dialogo.getByText('Esto no cuenta como no conforme hasta que se registre.')).toBeVisible();
  await dialogo.getByLabel('Motivo, si no coincide con Siweb360').selectOption('REVISION_INVENTARIO');
  await dialogo.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialogo).toBeHidden();

  await page.getByRole('button', { name: 'Añadir un lote que falta' }).click();
  await dialogo.getByLabel('Código nacional').fill('570016');
  await dialogo.getByLabel('Lote', { exact: true }).fill('E2E-MANUAL');
  await dialogo.getByLabel('Caducidad', { exact: true }).fill('2030-01-31');
  await dialogo.getByLabel('Unidades que hay').fill('2');
  await dialogo.getByLabel('Motivo').selectOption('REVISION_LOTE');
  await dialogo.getByRole('button', { name: 'Guardar' }).click();
  await expect(dialogo).toBeHidden();

  // Salir y volver no pierde nada.
  await page.goto('/');
  await page.goto('/informe-anual?anio=2025');
  await page.getByRole('button', { name: /^Con diferencias/ }).click();
  await expect(fila('AER-2712')).toContainText('Revisión de inventario');
  await expect(fila('E2E-MANUAL')).toContainText('Confirmado');
  await expect(page.getByRole('button', { name: /^Para terminar falta/ })).toBeVisible();

  // El resto, uno a uno por la API: en la pantalla no hay forma de confirmarlos todos.
  const headers = { 'x-dev-user': 'dev-veterinaria' };
  const { lineas } = await (await page.request.get('/api/informe-anual/2025/lineas', { headers })).json();
  for (const l of lineas)
    if (l.estado !== 'confirmada') {
      const r = await page.request.post(`/api/informe-anual/2025/lineas/${l.id}/confirmar`, {
        headers,
        data: {
          lote: l.loteSiweb ?? l.lote,
          caducidad: l.caducidadSiweb ?? l.caducidad ?? '2030-01-31',
          unidades: Math.max(0, l.unidadesSiweb),
          motivo: 'REVISION_INVENTARIO',
        },
      });
      expect(r.ok(), await r.text()).toBe(true);
    }
  await page.reload();
  await page.getByRole('button', { name: 'Terminar la confirmación' }).click();
  await expect(doc.getByText('EXISTEN DIFERENCIAS', { exact: true })).toBeVisible();
  const explicacion = page.getByLabel('Explicación de las diferencias');
  await expect(explicacion).toHaveValue(/^Sobran \d+ unidades\.[^]*AER-2712/);
  await page.getByRole('button', { name: 'Guardar la explicación' }).click();
  await expect(page.getByText('Explicación guardada.')).toBeVisible();

  await page.getByRole('button', { name: 'Dar por definitivo' }).click();
  await expect(dialogo).toContainText('Después no se puede cambiar. Para corregirlo se crea otra versión.');
  await dialogo.getByRole('button', { name: 'Dar por definitivo' }).click();
  await expect(page).toHaveURL(/version=1/);
  await expect(doc).toContainText('Versión 1, definitiva desde el');
  await expect(doc.getByText('BORRADOR')).toHaveCount(0);

  // Con las existencias iniciales que faltaban no hay diferencias: es una corrección, con su motivo.
  await page.getByRole('link', { name: 'Volver al informe de 2025' }).click();
  const n = Number(/sobran (\d+)/.exec(await page.getByText(/^Existen diferencias/).innerText())![1]);
  const actual = Number(await page.getByLabel('Existencias iniciales (unidades)').inputValue());
  // Con otra diferencia hay que revisar la explicación guardada, que no se pierde.
  await page.getByLabel('Existencias iniciales (unidades)').fill(String(actual + n - 1));
  await page.getByLabel(/^Motivo del cambio/).fill('Recuento de enero');
  await page.getByRole('button', { name: 'Cambiar las existencias iniciales' }).click();
  await expect(page.getByText('La diferencia ha cambiado desde que se guardó')).toBeVisible();
  await expect(explicacion).toHaveValue(new RegExp(`^Sobran ${n} `));
  await expect(doc).toContainText('Explicación: Sin rellenar');
  await expect(page.getByRole('button', { name: 'Corregir el informe definitivo' })).toBeDisabled();
  await page.getByRole('button', { name: 'Usar la propuesta nueva' }).click();
  await expect(explicacion).toHaveValue(/^Sobra 1 unidad\./);
  await page.getByLabel('Existencias iniciales (unidades)').fill(String(actual + n));
  await page.getByLabel(/^Motivo del cambio/).fill('Recuento de enero');
  await page.getByRole('button', { name: 'Cambiar las existencias iniciales' }).click();
  await expect(doc.getByText('NO EXISTEN DIFERENCIAS', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Cifras que han cambiado' })).toContainText(
    'Existencias a 1 de enero',
  );
  await page.getByRole('button', { name: 'Corregir el informe definitivo' }).click();
  await dialogo.getByLabel('Motivo de la corrección').fill('Faltaban las existencias iniciales');
  await dialogo.getByRole('button', { name: 'Guardar la versión 2' }).click();
  await expect(doc).toContainText('Sustituye a la versión 1');
  await expect(doc).toContainText('NO EXISTEN DIFERENCIAS');

  await page.getByRole('link', { name: 'Volver al informe de 2025' }).click();
  await page.getByRole('link', { name: 'Versión 1', exact: true }).click();
  await expect(doc.getByText('EXISTEN DIFERENCIAS', { exact: true })).toBeVisible();
  await expect(doc).toContainText('Versión 1, definitiva desde el');

  // El año siguiente propone lo confirmado, y vuelve a esa cifra al quitar un cambio.
  await page.goto('/informe-anual?anio=2026');
  const iniciales = page.getByLabel('Existencias iniciales (unidades)');
  await expect(iniciales).toHaveValue(/^[1-9]\d*$/);
  const propuestas = await iniciales.inputValue();
  await iniciales.fill('1');
  await page.getByLabel(/^Motivo del cambio/).fill('Recuento de enero');
  await page.getByRole('button', { name: 'Cambiar las existencias iniciales' }).click();
  await expect(page.getByText('Escritas a mano.')).toBeVisible();
  await page.getByRole('button', { name: 'Quitar el cambio' }).click();
  await expect(page.getByText('Son las existencias confirmadas del año anterior.')).toBeVisible();
  await expect(iniciales).toHaveValue(propuestas);
});
