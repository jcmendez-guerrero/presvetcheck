import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

/** Veterinarios y clínicas (specs/027): rellenar desde la ficha, dispensar y resolver un cambio de clínica. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);

/** Sube la receta de demostración con otro número y otra imagen: si no, contaría como repetida. */
async function nuevaReceta(page: Page, numero: string) {
  await page.goto('/recetas/nueva');
  await page.getByTestId('subir-receta').setInputFiles({
    name: 'receta.png',
    mimeType: 'image/png',
    buffer: Buffer.concat([PNG, randomBytes(8)]),
  });
  await page.getByTestId('enviar-receta').click();
  await expect(page.getByRole('heading', { name: 'Revisión de datos' })).toBeVisible();
  await page.getByLabel(/^Nº de receta|^Número de receta/).fill(numero);
}

/** Hasta la entrega: los datos del veterinario se transcriben después de dispensar. */
async function dispensar(page: Page) {
  await page.getByTestId('especie').selectOption('14');
  await page.getByTestId('firma').check();
  await page.getByTestId('comprobado').check();
  await page.getByTestId('evaluar').click();
  await expect(page.getByRole('heading', { name: 'Resultado' })).toBeVisible();
  await page.getByTestId('dispensar-1').click();
  await expect(page.getByTestId('lote-recomendado')).toHaveText('CLV-2611');
  await page.getByTestId('campo-escaneo').fill('01084700057001681766113010CLV-2611');
  await page.getByTestId('campo-escaneo').press('Enter');
  await page.getByTestId('confirmar-dispensacion').click();
  await expect(page.getByRole('heading', { name: 'Dispensación registrada' })).toBeVisible();
}

test('un veterinario conocido se rellena desde su ficha y su cambio de clínica se resuelve', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('mmx.devUser', 'dev-veterinaria'));

  // Primera receta: la app aprende el veterinario y su clínica.
  await nuevaReceta(page, 'E2E-CTO-1');
  await dispensar(page);
  await page.getByTestId('guardar-registro').click();
  await expect(page.getByText('Registro guardado.')).toBeVisible();

  // Segunda: no trae el correo y viene de otra clínica.
  await nuevaReceta(page, 'E2E-CTO-2');
  await dispensar(page);
  await page.getByLabel(/^Clínica/).fill('Clínica Beta de prueba');
  const correo = page.getByLabel(/^Correo del veterinario/);
  await correo.fill('');
  const inicio = Date.now();
  await page.getByRole('button', { name: 'Rellenar desde la ficha' }).click();
  await expect(correo).toHaveValue('demo@example.org');
  expect(Date.now() - inicio).toBeLessThan(10_000); // SC-004
  await expect(page.getByTestId('de-ficha-email')).toContainText('No consta en la receta');
  await expect(page.getByText('La receta no coincide con la ficha')).toBeVisible();
  await page.getByTestId('guardar-registro').click();
  await expect(page.getByText('Registro guardado.')).toBeVisible();
  await expect(page.getByText('Este veterinario figuraba en otra clínica.')).toBeVisible();

  await page.goto('/contactos');
  await page.getByRole('tab', { name: /^Diferencias/ }).click();
  const diferencia = page.getByTestId('diferencia').filter({ hasText: 'Clínica Beta de prueba' });
  await expect(diferencia).toContainText('Clínica de demostración');
  await diferencia.getByRole('button', { name: 'Es un error' }).click();
  await expect(page.getByText('Diferencia resuelta')).toBeVisible();
  await expect(diferencia).toHaveCount(0);
});

test('el autoguardado no confirma la receta: solo lo hace el botón', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mmx.devUser', 'dev-veterinaria'));
  await nuevaReceta(page, 'E2E-CTO-3');
  await page.getByTestId('especie').selectOption('14');
  await page.getByTestId('firma').check();
  const envio = () => page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/confirmacion'));
  const borrador = envio();
  await page.getByTestId('comprobado').check();
  expect((await borrador).postDataJSON()).toMatchObject({ comprobadoConOriginal: false });
  // Un cambio de última hora deja un autoguardado en espera, que no debe llegar después de confirmar.
  await page.getByLabel(/^Nº de receta|^Número de receta/).fill('E2E-CTO-3B');
  const enviados: boolean[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().endsWith('/confirmacion'))
      enviados.push(r.postDataJSON().comprobadoConOriginal);
  });
  await page.getByTestId('evaluar').click();
  await expect(page.getByRole('heading', { name: 'Resultado' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(enviados).toEqual([true]);
});
