import { expect, test, type Locator, type Page } from '@playwright/test';
import { auditarPantalla, recetaHastaResultado } from './helpers';

test.describe('Navegación por Teclado y Foco Visible (AC 2.3)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');
    // La cabecera y el menú solo aparecen con la sesión activa.
    await expect(page.getByRole('heading', { name: /Hola, Empleada/ })).toBeVisible();
  });

  test('el anillo :focus-visible es visible en elementos interactivos', async ({ page }) => {
    // Pulsar Tab sucesivamente para enfocar elementos interactivos
    let elementosComprobados = 0;

    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');

      const infoFoco = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body || el === document.documentElement) {
          return null;
        }

        const cs = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();

        // Verificar si tiene outline activo o box-shadow de anillo
        const outlineWidth = parseFloat(cs.outlineWidth);
        const tieneOutline = outlineWidth >= 1 && cs.outlineStyle !== 'none';
        const tieneRingShadow =
          cs.boxShadow && cs.boxShadow !== 'none' && !cs.boxShadow.includes('rgba(0, 0, 0, 0)');
        const tieneRingClass = Array.from(el.classList).some(
          (c) => c.includes('focus-visible:ring') || c.includes('ring-'),
        );

        return {
          tagName: el.tagName,
          visible: rect.width > 0 && rect.height > 0,
          outlineWidth,
          tieneOutline,
          tieneRingShadow,
          tieneRingClass,
          rect: {
            top: rect.top,
            bottom: rect.bottom,
            height: rect.height,
          },
        };
      });

      if (infoFoco && infoFoco.visible) {
        elementosComprobados++;
        const focoVisible = infoFoco.tieneOutline || infoFoco.tieneRingShadow || infoFoco.tieneRingClass;
        expect(
          focoVisible,
          `El elemento enfocado (${infoFoco.tagName}) en la pulsación ${i + 1} debe presentar anillo :focus-visible`,
        ).toBe(true);
      }
    }

    expect(elementosComprobados, 'Debe haber interactivos enfocados por teclado').toBeGreaterThanOrEqual(2);
  });

  test('ningún elemento interactivo enfocado queda oculto bajo la cabecera fija', async ({ page }) => {
    // Obtener la posición de la cabecera fija
    const headerBottom = await page.evaluate(() => {
      const header = document.querySelector('header.sticky, header.fixed, header');
      if (header) {
        const r = header.getBoundingClientRect();
        return r.bottom;
      }
      return 0;
    });

    // Navegar con Tab a través de varios elementos
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');

      const elementoEnfocado = await page.evaluate((limiteCabecera) => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body || el === document.documentElement) {
          return null;
        }

        const rect = el.getBoundingClientRect();
        // Si el elemento está dentro del header mismo, no se considera ocluido
        const estaEnHeader = !!el.closest('header');

        return {
          estaEnHeader,
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
          limiteCabecera,
        };
      }, headerBottom);

      if (elementoEnfocado && !elementoEnfocado.estaEnHeader && elementoEnfocado.height > 0) {
        // El elemento no debe quedar solapado detrás de la cabecera
        expect(
          elementoEnfocado.top >= elementoEnfocado.limiteCabecera - 2,
          `El elemento enfocado (top: ${elementoEnfocado.top}) quedó oculto tras la cabecera (bottom: ${elementoEnfocado.limiteCabecera})`,
        ).toBe(true);
      }
    }
  });

  test('en Trazabilidad, del campo de búsqueda a las fechas, con el foco visible', async ({ page }) => {
    await page.goto('/trazabilidad');
    await page.getByTestId('campo-escaneo').focus();
    const conAnillo = () =>
      page.evaluate(() => {
        const cs = getComputedStyle(document.activeElement!);
        return (parseFloat(cs.outlineWidth) >= 1 && cs.outlineStyle !== 'none') || cs.boxShadow !== 'none';
      });
    const desde = page.getByLabel('Desde');
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await conAnillo(), `pulsación ${i + 1}`).toBe(true);
      if (await desde.evaluate((el) => el === document.activeElement)) return;
    }
    throw new Error('No se llega a «Desde» con el teclado');
  });
});

test.describe('Diálogos: el foco no sale y vuelve a quien los abrió (specs/023, FR-019)', () => {
  /** Recorre el diálogo con el tabulador en los dos sentidos y comprueba Escape y la vuelta del foco. */
  async function comprobar(
    page: Page,
    nombre: string,
    abrir: Locator,
    cerrar: string,
    escapeCierra: boolean,
  ) {
    await abrir.focus();
    await page.keyboard.press('Enter');
    const dialogo = page.getByRole('dialog', { name: nombre });
    await expect(dialogo).toBeVisible();
    const dentro = () => dialogo.evaluate((el) => el.contains(document.activeElement));
    await expect.poll(dentro).toBe(true);
    for (const tecla of [...Array(8).fill('Tab'), ...Array(8).fill('Shift+Tab')] as string[]) {
      await page.keyboard.press(tecla);
      expect(await dentro(), `${tecla} saca el foco de «${nombre}»`).toBe(true);
    }
    expect.soft(await auditarPantalla(page), nombre).toEqual([]);
    await page.keyboard.press('Escape');
    if (!escapeCierra) {
      await expect(dialogo).toBeVisible();
      await dialogo.getByRole('button', { name: cerrar }).click();
    }
    await expect(dialogo).toBeHidden();
    await expect(abrir).toBeFocused();
  }

  test('forzado y sustitución manual: Escape no los cierra', async ({ page }) => {
    await recetaHastaResultado(page, { firma: false });
    const forzar = page.getByRole('button', { name: 'Dispensar igualmente' });
    await comprobar(page, 'Dispensar igualmente', forzar, 'Cancelar y no dispensar', false);

    await page.getByTestId('btn-buscar-sustituto-1').click();
    await page.getByTestId('input-busqueda-sust-1').fill('clavubay');
    await page.locator('[data-testid^="btn-seleccionar-"]').first().click();
    const sustituir = page.getByTestId('btn-sustituir-motivo-1');
    await comprobar(page, 'Confirmar sustitución por falta de existencias', sustituir, 'Cancelar', false);
  });

  test('ticket con varias recetas: Escape no lo cierra', async ({ page }) => {
    const salida = { id: 's1', cn: '570016', nombre: 'Medicamento', lote: 'L-1', unidades: 1 };
    await page.route('**/api/pendientes', async (r) => {
      const respuesta = await r.fetch();
      const sinConciliar = {
        configurado: true,
        salidas: [{ ...salida, fecha: '2026-01-10', recetaId: null, fraccion: false }],
      };
      await r.fulfill({ response: respuesta, json: { ...(await respuesta.json()), sinConciliar } });
    });
    const ticket = { id: 7, numero: 'T-0007', fecha: '2026-01-10', estado: 'pagado', total: 10 };
    await page.route('**/api/conciliacion/tickets?*', (r) => r.fulfill({ json: { tickets: [ticket] } }));
    await page.route('**/api/conciliacion/tickets/7', (r) =>
      r.fulfill({
        json: {
          ticketId: '7',
          ticketNumero: 'T-0007',
          estado: 'pendiente',
          puedeConfirmar: true,
          recetas: [{ recetaId: 'r1', numeroReceta: 'R-1', fecha: '2026-01-10' }],
          conciliacionLineas: [
            {
              cn: '570016',
              nombre: 'Medicamento',
              unidadesTicket: 1,
              unidadesDispensadasTotal: 1,
              estadoLinea: 'COINCIDE',
            },
          ],
          bloqueos: [],
        },
      }),
    );
    await page.goto('/pendientes');
    await page.getByRole('button', { name: 'Indicar ticket' }).click();
    await page.getByPlaceholder(/Buscar por nº de ticket/).fill('T-0007');
    await page.keyboard.press('Enter');
    const abrir = page.getByRole('button', { name: 'Ver conciliación multi-receta' });
    await comprobar(page, 'Conciliación consolidada de ticket', abrir, 'Cerrar', false);
  });

  test('cámara: Escape la cierra', async ({ page }) => {
    await page.goto('/retiradas/nueva');
    const abrir = page.getByRole('button', { name: 'Cámara' });
    await comprobar(page, 'Escanear con la cámara', abrir, 'Cerrar', true);
  });

  test('Informe anual: Escape cierra el lote que se añade (specs/030)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('mmx.devUser', 'dev-veterinaria'));
    await page.goto('/informe-anual?anio=2022');
    const abrir = page.getByRole('button', { name: 'Añadir un lote que falta' });
    await comprobar(page, 'Añadir un lote que falta', abrir, 'Cancelar', true);
  });
});
