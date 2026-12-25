import { expect, test, type Page } from '@playwright/test';
import type { Actividad, Localidades, MovimientosAnalisis } from '@mmx/shared';
import { compositeColor, contrastRatio, parseColor, relativeLuminance } from './helpers';

/** Panel de análisis (specs/026). Respuestas simuladas e inventadas, salvo en la última prueba. */
const VET = 'a1b2c3d4e5f60718';
const CENTRO = 'b1b2c3d4e5f60718';
const PERRO = 'c1b2c3d4e5f60718';
const generadoAt = '2026-10-14T10:05:00Z';

const medicamentos = Array.from({ length: 12 }, (_x, i) => ({
  clave: String(570001 + i),
  cn: String(570001 + i),
  nombre: `Medicamento ${i + 1}`,
  valor: 24 - 2 * i,
}));
const total = medicamentos.reduce((s, m) => s + m.valor, 0);
let suma = 0;
const filasMed = medicamentos.map((m) => {
  suma += m.valor;
  const pct = (n: number) => Math.round((n / total) * 1000) / 10;
  return { ...m, porcentaje: pct(m.valor), acumulado: pct(suma) };
});

const ACTIVIDAD: Actividad = {
  generadoAt,
  meses: null,
  cifras: {
    recetas: { actual: 112, anterior: 100 },
    envasesDispensados: { actual: 95, anterior: 100 },
    fracciones: 3,
    sinEnvases: { actual: 2, anterior: 4 },
  },
  granularidad: 'mes',
  evolucion: [
    { tramo: '2026-08-01', recetas: 40, envases: 30 },
    { tramo: '2026-09-01', recetas: 42, envases: 35 },
    { tramo: '2026-10-01', recetas: 30, envases: 30 },
  ],
  masRecetados: { filas: filasMed, sinIdentificar: null, agrupadas: null, cobertura: null },
  masDispensados: {
    filas: [
      { clave: VET, cn: null, nombre: 'Fórmula sin código', valor: 5, porcentaje: 100, acumulado: 100 },
    ],
    sinIdentificar: null,
    agrupadas: null,
    cobertura: null,
  },
  especies: {
    filas: [{ clave: PERRO, nombre: 'Perro', valor: 112, porcentaje: 100 }],
    sinIdentificar: null,
    agrupadas: null,
    cobertura: 100,
  },
  sustituciones: { si: 11, total: 110, sinClasificar: 2 },
  antibioticos: { si: 28, total: 112, sinClasificar: 0 },
  opciones: {
    medicamentos: medicamentos.map(({ clave, nombre }) => ({ clave, nombre })),
    especies: [{ clave: PERRO, nombre: 'Perro' }],
  },
};
const vacia = { filas: [], sinIdentificar: null, agrupadas: null, cobertura: null };
const ACTIVIDAD_VACIA: Actividad = {
  ...ACTIVIDAD,
  cifras: {
    recetas: { actual: 0, anterior: null },
    envasesDispensados: { actual: 0, anterior: null },
    fracciones: 0,
    sinEnvases: { actual: 0, anterior: 0 },
  },
  evolucion: ACTIVIDAD.evolucion.map((t) => ({ ...t, recetas: 0, envases: 0 })),
  masRecetados: vacia,
  masDispensados: vacia,
  especies: vacia,
  sustituciones: { si: 0, total: 0, sinClasificar: 0 },
  antibioticos: { si: 0, total: 0, sinClasificar: 0 },
  opciones: { medicamentos: [], especies: [] },
};
const MOVIMIENTOS: MovimientosAnalisis = {
  generadoAt,
  cifras: {
    envasesRecibidos: { actual: 200, anterior: null },
    envasesRetirados: { actual: 6, anterior: null },
  },
  granularidad: 'mes',
  evolucion: ACTIVIDAD.evolucion.map(({ tramo }) => ({ tramo, recibidos: 50, retirados: 2 })),
  porMedicamento: [
    {
      clave: '570001',
      cn: '570001',
      nombre: 'Medicamento 1',
      recibidos: 150,
      dispensados: 95,
      retirados: 6,
    },
  ],
  sinEnvases: 2,
  proveedores: { ...vacia, filas: [{ clave: VET, nombre: 'Distribuidora', valor: 200, porcentaje: 100 }] },
  motivos: { ...vacia, filas: [{ clave: VET, nombre: 'Caducado', valor: 6, porcentaje: 100 }] },
};
const LOCALIDADES: Localidades = {
  generadoAt,
  meses: { desde: '2026-08-01', hasta: '2026-09-30' },
  clientes: {
    filas: [{ nombre: 'Getafe', valor: 40, porcentaje: 100 }],
    otras: null,
    ocultas: true,
    cobertura: null,
  },
  centros: {
    filas: [{ nombre: 'Madrid', valor: 30, porcentaje: 100 }],
    otras: null,
    ocultas: false,
    cobertura: 90,
  },
  opciones: {
    clientes: [{ clave: VET, nombre: 'Getafe' }],
    centros: [{ clave: CENTRO, nombre: 'Madrid' }],
  },
};

type Respuestas = { actividad: object; movimientos: object; localidades: object };
/** Simula las tres consultas; cada una se puede cambiar o hacer fallar (`null`). Devuelve lo pedido. */
async function simular(page: Page, cambios: { [K in keyof Respuestas]?: object | null } = {}) {
  const r = { actividad: ACTIVIDAD, movimientos: MOVIMIENTOS, localidades: LOCALIDADES, ...cambios };
  const pedidas: string[] = [];
  await page.route(/\/api\/analisis\//, (route) => {
    const url = new URL(route.request().url());
    pedidas.push(url.pathname.split('/').pop()! + url.search);
    const cuerpo = r[url.pathname.split('/').pop() as keyof Respuestas];
    return cuerpo
      ? route.fulfill({ json: cuerpo })
      : route.fulfill({
          status: 500,
          json: { error: { code: 'ERROR_INTERNO', mensaje: 'Error interno', detalles: null } },
        });
  });
  return { pedidas, r };
}
const entrar = (page: Page, usuario = 'dev-veterinaria') =>
  page.addInitScript((u) => localStorage.setItem('mmx.devUser', u), usuario);
const bloque = (page: Page, titulo: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) });

test.beforeEach(({ page }) => entrar(page));

test('cifras, variación, avisos y diez primeros con «Otros» (US1)', async ({ page }) => {
  await simular(page);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Análisis' }).first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  const buscador = page.getByRole('dialog', { name: 'Ir a una pantalla' });
  await buscador.getByLabel('Buscar pantalla').fill('análisis');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Análisis', level: 1 })).toBeVisible();
  await expect(page.getByText('+12 %')).toBeVisible();
  await expect(page.getByText('−5 %')).toBeVisible();
  await expect(page.getByText('Sin datos anteriores')).toHaveCount(2);
  await expect(page.getByText('3 entregas sueltas no suman envases.')).toBeVisible();
  await expect(
    page.getByText('El periodo anterior tiene 4; la variación puede no ser exacta.'),
  ).toBeVisible();
  await expect(page.getByText('Datos del 14/10/2026 a las 12:05')).toBeVisible();
  await expect(page.getByText('Periodo en curso')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Últimos 3 meses' })).toHaveAttribute('aria-pressed', 'true');

  const recetados = bloque(page, 'Más recetados');
  await expect(recetados.getByText('Lo que indicó el veterinario, contado por recetas.')).toBeVisible();
  // Cabecera, diez filas y «Otros».
  await expect(recetados.getByRole('row')).toHaveCount(12);
  await expect(recetados.getByRole('row', { name: /Otros \(2\)/ })).toContainText('6');
  await recetados.getByRole('button', { name: /Ver todos/ }).click();
  await expect(recetados.getByRole('row')).toHaveCount(13);
  await expect(bloque(page, 'Más dispensados').getByText('Sin código nacional')).toBeVisible();
  await expect(bloque(page, 'Sustituciones y antibióticos')).toContainText('10 %');
  await expect(bloque(page, 'Sustituciones y antibióticos')).toContainText('25 %');
  await bloque(page, 'Evolución de las salidas').getByText('Ver las cifras en una tabla').click();
  await expect(bloque(page, 'Evolución de las salidas').getByRole('row')).toHaveCount(4);
});

test('cambiar el periodo y filtrar por medicamento, y quitarlo', async ({ page }) => {
  const { pedidas } = await simular(page);
  await page.goto('/analisis');
  await page.getByRole('button', { name: 'Mes anterior' }).click();
  await expect(page).toHaveURL(/desde=\d{4}-\d{2}-01/);
  await expect(page.getByText('Periodo en curso')).toHaveCount(0);

  await bloque(page, 'Más recetados')
    .getByRole('button', { name: /Medicamento 2/ })
    .click();
  await expect(page).toHaveURL(/medicamento=.*570002/);
  const activos = page.getByRole('list', { name: 'Filtros activos' });
  await expect(activos).toContainText('Medicamento 2');
  await expect.poll(() => pedidas.some((p) => /^actividad.*medicamento=570002/.test(p))).toBe(true);
  expect(pedidas.some((p) => /^movimientos.*medicamento=570002/.test(p))).toBe(true);
  // Localidades no admite filtros: no se le envía y se avisa.
  expect(pedidas.filter((p) => p.startsWith('localidades') && p.includes('medicamento'))).toEqual([]);
  await expect(bloque(page, 'Localidades de los clientes')).toContainText(
    'El filtro de medicamento no se aplica aquí',
  );
  await activos.getByRole('button', { name: 'Quitar el filtro de medicamento' }).click();
  await expect(page).not.toHaveURL(/medicamento/);

  await page.getByLabel('Desde').fill('2026-02-01');
  await page.getByLabel('Hasta').fill('2026-01-01');
  await page.getByRole('button', { name: 'Aplicar fechas' }).click();
  await expect(page.getByText('La fecha final no puede ser anterior a la inicial')).toBeVisible();
});

test('especie: el filtro viaja como clave, nunca como nombre (US3)', async ({ page }) => {
  const { pedidas } = await simular(page);
  await page.goto('/analisis');
  await bloque(page, 'Especies').getByRole('button', { name: /Perro/ }).click();
  await expect(page).toHaveURL(new RegExp(`especie=${PERRO}`));
  expect(decodeURIComponent(page.url())).not.toMatch(/Perro/);
  await expect(bloque(page, 'Proveedores')).toContainText('El filtro de especie no se aplica aquí');
  await bloque(page, 'Más recetados')
    .getByRole('button', { name: /Medicamento 2/ })
    .click();
  await expect.poll(() => pedidas.some((p) => p.includes('570002') && p.includes(PERRO))).toBe(true);
  expect(pedidas.filter((p) => !p.startsWith('actividad') && p.includes(PERRO))).toEqual([]);
  await page.getByRole('button', { name: 'Quitar todos' }).click();
  await expect(page.getByRole('list', { name: 'Filtros activos' })).toHaveCount(0);
});

test('localidad del cliente y del centro: van solas y protegen las cifras pequeñas (US2, US4)', async ({
  page,
}) => {
  const { pedidas, r } = await simular(page);
  await page.goto(`/analisis?especie=${PERRO}`);
  await expect(page.getByRole('heading', { name: /Profesionales|^Centros veterinarios/ })).toHaveCount(0);
  await expect(bloque(page, 'Localidades de los centros veterinarios')).toContainText('Madrid');
  r.actividad = {
    ...ACTIVIDAD,
    meses: LOCALIDADES.meses,
    cifras: {
      recetas: { actual: 30, anterior: null },
      envasesDispensados: { actual: 31, anterior: null },
      fracciones: null,
      sinEnvases: null,
    },
    evolucion: [],
    especies: { filas: [], sinIdentificar: null, agrupadas: { valor: 30, porcentaje: 100 }, cobertura: null },
    sustituciones: null,
  };
  await page.getByLabel('localidad del centro').selectOption({ label: 'Madrid' });
  await expect(page).toHaveURL(new RegExp(`localidadCentro=${CENTRO}`));
  await expect(page).not.toHaveURL(/especie/);
  await expect(page.getByRole('list', { name: 'Filtros activos' })).toContainText('Madrid');
  await expect(page.getByText(/solo cuentan las recetas de meses completos: del 01\/08\/2026/)).toBeVisible();
  await expect(page.getByText('Sin comparación con este filtro')).toHaveCount(2);
  const protegido = 'No hay datos suficientes para mostrarlo';
  await expect(bloque(page, 'Evolución de las salidas')).toContainText(protegido);
  await expect(bloque(page, 'Sustituciones y antibióticos')).toContainText(protegido);
  await expect(bloque(page, 'Especies')).toContainText('Agrupados por privacidad');
  expect(pedidas.filter((p) => !p.startsWith('actividad') && p.includes(CENTRO))).toEqual([]);

  await page.getByLabel('localidad del cliente').selectOption({ label: 'Getafe' });
  await expect(page).toHaveURL(new RegExp(`localidadCliente=${VET}`));
  await expect(page).not.toHaveURL(/localidadCentro/);
});

test('enlace con un filtro sin datos y periodo vacío', async ({ page }) => {
  await simular(page, { actividad: ACTIVIDAD_VACIA });
  await page.goto('/analisis?especie=ffffffffffffffff');
  const activos = page.getByRole('list', { name: 'Filtros activos' });
  await expect(activos).toContainText('Filtro sin datos en este periodo');
  await expect(bloque(page, 'Más recetados')).toContainText('No hay datos en este periodo');
  await activos.getByRole('button', { name: /Quitar/ }).click();
  await expect(activos).toHaveCount(0);
});

test('el fallo de un grupo no afecta a los demás, y se puede reintentar', async ({ page }) => {
  const { r } = await simular(page, { movimientos: null, localidades: null });
  await page.goto('/analisis');
  await expect(page.getByRole('alert')).toHaveCount(2);
  await expect(page.getByText('+12 %')).toBeVisible();
  await expect(bloque(page, 'Proveedores')).toContainText('No se ha podido cargar.');
  r.movimientos = MOVIMIENTOS;
  await page
    .getByRole('alert')
    .filter({ hasText: 'las entradas y retiradas' })
    .getByRole('button', { name: 'Reintentar' })
    .click();
  await expect(bloque(page, 'Proveedores')).toContainText('Distribuidora');
  await expect(bloque(page, 'Localidades de los clientes')).toContainText('No se ha podido cargar.');
});

test('si fallan las salidas, el filtro activo no se queda en «Cargando…»', async ({ page }) => {
  await simular(page, { actividad: null });
  await page.goto(`/analisis?especie=${PERRO}`);
  await expect(page.getByRole('list', { name: 'Filtros activos' })).toContainText('Nombre no disponible');
});

test('si falla al actualizar, avisa y deja las cifras anteriores', async ({ page }) => {
  await page.clock.install();
  const { r } = await simular(page);
  await page.goto('/analisis?especie=ffffffffffffffff');
  const activos = page.getByRole('list', { name: 'Filtros activos' });
  await expect(page.getByText('+12 %')).toBeVisible();
  Object.assign(r, { actividad: null });
  await page.clock.fastForward('16:00');
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await page.clock.runFor(5000);
  const aviso = page.getByRole('alert').filter({ hasText: 'No se han podido actualizar las salidas' });
  await expect(aviso).toContainText('Se muestran los datos anteriores.');
  await expect(activos).toContainText('Filtro sin datos en este periodo');
  await expect(page.getByText('+12 %')).toBeVisible();
  r.actividad = ACTIVIDAD;
  await aviso.getByRole('button', { name: 'Reintentar' }).click();
  await expect(aviso).toHaveCount(0);
});

test('entradas, salidas y retiradas (US5)', async ({ page }) => {
  await simular(page);
  await page.goto('/analisis');
  const b = bloque(page, 'Entradas, salidas y retiradas');
  await expect(b).toContainText('Esta diferencia no es el stock actual.');
  await expect(b).toContainText('2 salidas importadas sin envases contables.');
  await expect(b.getByRole('row', { name: /Medicamento 1/ })).toContainText(/150.*95.*6/);
  await expect(bloque(page, 'Motivos de retirada')).toContainText('Caducado');
});

test('localidades: ocultas, con cobertura y sin mes completo (US4)', async ({ page }) => {
  const { r } = await simular(page);
  await page.goto('/analisis');
  const b = bloque(page, 'Localidades de los clientes');
  await expect(b).toContainText('Getafe');
  await expect(b).toContainText('Solo meses completos: del 01/08/2026 al 30/09/2026');
  await expect(b).toContainText('Hay localidades que no se muestran para no identificar a nadie');
  await expect(b).not.toContainText('Localidad conocida');
  // Las localidades no filtran.
  await expect(b.getByRole('row').getByRole('button')).toHaveCount(0);

  r.localidades = {
    ...LOCALIDADES,
    clientes: {
      ...LOCALIDADES.clientes,
      otras: { valor: 10, porcentaje: 20 },
      ocultas: false,
      cobertura: 83.3,
    },
  };
  await page.reload();
  await expect(b).toContainText('Otras localidades');
  await expect(b).toContainText('Localidad conocida en el 83,3 % de las entregas');

  // Ninguna dirección reconocida: se dice, no se confunde con un periodo vacío.
  r.localidades = {
    ...LOCALIDADES,
    clientes: { filas: [], otras: null, ocultas: false, cobertura: 0 },
  };
  await page.reload();
  await expect(b).toContainText('Localidad conocida en el 0 % de las entregas');
  await expect(b).toContainText('Solo meses completos');

  r.localidades = { ...LOCALIDADES, meses: null };
  await page.reload();
  await expect(b).toContainText('Elige al menos un mes completo para ver las localidades');
});

test('el empleado no ve el menú ni la página', async ({ page }) => {
  await entrar(page, 'dev-empleado');
  const { pedidas } = await simular(page);
  await page.goto('/analisis');
  await expect(page.getByText('Esta página no está disponible para tu usuario.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Trazabilidad' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Análisis' })).toHaveCount(0);
  expect(pedidas).toEqual([]);
});

test('con el panel desactivado no aparece en el menú', async ({ page }) => {
  await page.route('**/api/config/publica', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ json: { ...(await res.json()), analisisHabilitado: false } });
  });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Trazabilidad' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Análisis' })).toHaveCount(0);
  // Tampoco en «Ir a una pantalla».
  await page.keyboard.press('ControlOrMeta+k');
  const buscador = page.getByRole('dialog', { name: 'Ir a una pantalla' });
  await expect(buscador.getByText('Trazabilidad')).toBeVisible();
  await expect(buscador.getByText('Análisis')).toHaveCount(0);
});

test.describe('accesibilidad (FR-027, FR-028, SC-007)', () => {
  for (const [ancho, alto] of [
    [375, 667],
    [768, 1024],
    [1024, 768],
    [1440, 900],
  ] as const)
    test(`sin desplazamiento horizontal a ${ancho} px`, async ({ page }) => {
      await simular(page, {
        actividad: {
          ...ACTIVIDAD,
          especies: {
            ...ACTIVIDAD.especies,
            filas: [
              {
                ...ACTIVIDAD.especies.filas[0]!,
                nombre: 'HospitalVeterinarioInventadoConUnNombreLarguísimo',
              },
            ],
          },
        },
      });
      await page.setViewportSize({ width: ancho, height: alto });
      await page.goto('/analisis');
      await expect(page.getByText('Caducado')).toBeVisible();
      // El contenedor recorta lo que sobra: se mide cada bloque, no solo la página.
      const fuera = await page.evaluate(() =>
        [...document.querySelectorAll('main section, main table, main select, main form')]
          .filter(
            (e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1,
          )
          .map((e) => `${e.tagName}: ${e.textContent?.slice(0, 40)}`),
      );
      expect(fuera).toEqual([]);
    });

  test('teclado: todo se alcanza, con foco visible, nombre y 44 px', async ({ page }) => {
    await simular(page);
    await page.goto('/analisis');
    await expect(page.getByText('Caducado')).toBeVisible();
    const pequenos = await page
      .locator('main')
      .evaluate((m) =>
        [...m.querySelectorAll('button, select, summary, input')]
          .filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 43.5)
          .map((e) => `${e.textContent} ${e.getBoundingClientRect().height}`),
      );
    expect(pequenos).toEqual([]);
    const sinNombre = await page
      .locator('main button, main select, main summary')
      .evaluateAll((xs) =>
        xs.filter((e) => !(e.textContent?.trim() || e.getAttribute('aria-label'))).map((e) => e.outerHTML),
      );
    expect(sinNombre).toEqual([]);

    const fila = bloque(page, 'Más recetados').getByRole('button', { name: /Medicamento 3/ });
    await page.getByRole('button', { name: 'Mes actual' }).focus();
    for (let i = 0; i < 60 && !(await fila.evaluate((e) => e === document.activeElement)); i++)
      await page.keyboard.press('Tab');
    await expect(fila).toBeFocused();
    const foco = await fila.evaluate((e) => {
      const s = getComputedStyle(e);
      return { contorno: s.outlineStyle, sombra: s.boxShadow };
    });
    expect(foco.contorno !== 'none' || foco.sombra !== 'none').toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/570003/);
    await expect(page.locator('[aria-live="polite"]').first()).toContainText('Datos actualizados');
  });

  for (const tema of ['claro', 'oscuro'])
    test(`contraste AA en modo ${tema}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('mmx-tema-ui', t), tema);
      await simular(page);
      await page.goto(`/analisis?especie=${PERRO}`);
      await expect(page.getByText('Caducado')).toBeVisible();
      const pares = await page.evaluate(() => {
        // Un lienzo de 1 px traduce cualquier formato de color (oklab, color-mix…) a rgba.
        const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const rgba = (color: string) => {
          c.clearRect(0, 0, 1, 1);
          c.fillStyle = color;
          c.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
          return `rgba(${r}, ${g}, ${b}, ${a! / 255})`;
        };
        const fondos = (e: Element | null): string[] => {
          const xs: string[] = [];
          for (let n = e; n; n = n.parentElement) {
            const f = rgba(getComputedStyle(n).backgroundColor);
            if (!f.endsWith(', 0)')) xs.push(f);
            if (f.endsWith(', 1)')) break;
          }
          return xs;
        };
        const textos = [...document.querySelectorAll('main *')].filter(
          (e) =>
            e.getClientRects().length &&
            !e.closest('.sr-only, option, [data-testid="asistente-abrir"]') &&
            [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()),
        );
        const linea = [...document.querySelectorAll('main polyline')];
        return [
          ...textos.map((e) => {
            const s = getComputedStyle(e);
            const svg = e.namespaceURI?.endsWith('svg');
            return {
              texto: e.textContent!.slice(0, 30),
              color: rgba(svg ? s.fill : s.color),
              fondos: fondos(e),
              min: 4.5,
            };
          }),
          ...linea.map((e) => ({
            texto: 'línea del gráfico',
            color: rgba(getComputedStyle(e).stroke),
            fondos: fondos(e),
            min: 3,
          })),
        ];
      });
      expect(pares.length).toBeGreaterThan(50);
      const sobre = (color: string, fondo: { r: number; g: number; b: number }) =>
        compositeColor(parseColor(color), { ...fondo, a: 1 });
      const luz = (c: { r: number; g: number; b: number }) => relativeLuminance(c.r, c.g, c.b);
      const fallos = pares.flatMap((p) => {
        const fondo = p.fondos.reduceRight((abajo, f) => sobre(f, abajo), { r: 255, g: 255, b: 255 });
        const r = contrastRatio(luz(sobre(p.color, fondo)), luz(fondo));
        // Con `!(r >= …)` un cálculo imposible también falla.
        return !(r >= p.min) ? [`${p.texto}: ${r.toFixed(2)}`] : [];
      });
      expect(fallos).toEqual([]);
    });
});

test('con la API de verdad: carga y descarga una tabla', async ({ page }) => {
  await page.goto('/analisis');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText(/Datos del \d{2}\/\d{2}\/\d{4} a las/)).toBeVisible();
  const [descarga] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Descargar salidas: cifras principales' }).click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(
    /^analisis-resumen-actividad-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.xlsx$/,
  );
});

test('registra y retira la oposición de un cliente (FR-033)', async ({ page }) => {
  const { pedidas } = await simular(page);
  const enviados: unknown[] = [];
  let entregas = 0;
  await page.route('**/api/analisis/oposiciones**', (route) => {
    enviados.push([new URL(route.request().url()).pathname.split('/').pop(), route.request().postDataJSON()]);
    return route.request().url().endsWith('/retirar')
      ? route.fulfill({ status: 204 })
      : route.fulfill({ json: { entregas } });
  });
  await page.goto('/analisis');
  await expect(page.getByText('Caducado')).toBeVisible();
  const caja = bloque(page, 'Clientes que no quieren estar en las estadísticas');
  const nombre = caja.getByLabel('Nombre y apellidos del cliente');
  await nombre.fill('Cliente Inventado');
  await caja.getByLabel('Teléfono del cliente').fill('600000000');
  // Sin entregas se avisa y se dejan los datos para corregirlos.
  await caja.getByRole('button', { name: 'Registrar oposición' }).click();
  await expect(caja.getByText(/no hay ninguna entrega con esos datos/)).toBeVisible();
  await expect(nombre).toHaveValue('Cliente Inventado');
  entregas = 3;
  const antes = pedidas.length;
  await caja.getByRole('button', { name: 'Registrar oposición' }).click();
  await expect(caja.getByText('Entregas que dejan de contar: 3.')).toBeVisible();
  await expect(nombre).toHaveValue('');
  // Las cifras se piden de nuevo.
  await expect.poll(() => pedidas.length).toBeGreaterThan(antes);
  await nombre.fill('Cliente Inventado');
  await caja.getByLabel('Teléfono del cliente').fill('600000000');
  await caja.getByRole('button', { name: 'Retirar oposición' }).click();
  await expect(caja.getByText('Oposición retirada.')).toBeVisible();
  const datos = { nombre: 'Cliente Inventado', telefono: '600000000', dni: null };
  expect(enviados).toEqual([
    ['oposiciones', datos],
    ['oposiciones', datos],
    ['retirar', datos],
  ]);
});
