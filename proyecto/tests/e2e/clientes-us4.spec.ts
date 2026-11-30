import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  accessible,
  clearLimits,
  fitsSmallScreen,
  heading,
  linkFor,
  login,
  newCustomer,
} from './cliente.js';

// T040 — US4 en el navegador real: inventario, consentimientos, descarga y eliminación. La
// anonimización de pedidos no es evaluable hasta el Spec #6.

test.beforeEach(clearLimits);

test.describe('US4 — mis datos', () => {
  test('consultar, retirar un consentimiento, descargar la copia y eliminar la cuenta', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const correo = await newCustomer(page, 'Bruno de Ensayo');
    await page.goto('/privacidad');
    await expect(heading(page)).toHaveText('Privacidad y mis datos');
    await expect(page.getByRole('rowheader', { name: 'Teléfono (opcional)' })).toBeVisible();
    await accessible(page, '/privacidad');
    await fitsSmallScreen(page, '/privacidad');

    const marketing = page.getByRole('row').filter({ hasText: 'Comunicaciones de marketing' });
    await marketing.getByRole('button', { name: /^Otorgar/ }).click();
    await expect(marketing).toContainText('Otorgado');
    await marketing.getByRole('button', { name: /^Retirar/ }).click();
    await expect(marketing).toContainText('Retirado');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar mis datos (.json)' }).click();
    const file = await (await download).path();
    const copy = JSON.parse(readFileSync(file, 'utf8')) as {
      formato: string;
      perfil: { correo: string };
      consentimientos: { finalidad: string }[];
    };
    expect(copy.formato).toBe('cafeteria-export/1');
    expect(copy.perfil.correo).toBe(correo);
    expect(copy.consentimientos.filter((item) => item.finalidad === 'marketing')).toHaveLength(2);

    await page.locator('#confirmacion').fill('borrar');
    await page.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' }).click();
    await expect(page.locator('#confirmacion-error')).toContainText('ELIMINAR');
    await accessible(page, '/privacidad con error');
    await page.locator('#confirmacion').fill('ELIMINAR');
    await page.getByRole('button', { name: 'Eliminar mi cuenta definitivamente' }).click();
    await expect(heading(page)).toHaveText('Tu cuenta fue eliminada');
    await accessible(page, 'cuenta eliminada');
    await linkFor(correo, 'Eliminamos tu cuenta').catch(() => undefined);

    await login(page, correo);
    await expect(page.locator('.estado-error')).toContainText('no son correctos');
    await page.goto('/privacidad');
    await expect(heading(page)).toHaveText('Tu sesión terminó');
  });

  test('pasados cinco minutos pide la contraseña antes de descargar', async ({ page }) => {
    await newCustomer(page, 'Carla de Ensayo');
    await page.goto('/privacidad');
    // La API real decide cuándo reautenticar; aquí solo se simula su respuesta la primera vez.
    let asked = false;
    await page.route('**/api/clientes/yo/exportacion', async (route) => {
      if (asked) return route.continue();
      asked = true;
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ codigo: 'reautenticacion_requerida', mensaje: 'Confirma.' }),
      });
    });
    await page.getByRole('button', { name: 'Descargar mis datos (.json)' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await accessible(page, 'diálogo de contraseña');
    await dialog.locator('#reauth-contrasena').fill('esta no es la contraseña');
    await dialog.getByRole('button', { name: 'Confirmar y continuar' }).click();
    await expect(dialog.getByRole('alert')).toContainText('no es correcta');
    const download = page.waitForEvent('download');
    await dialog.locator('#reauth-contrasena').fill('la jarra de leche siempre llena');
    await dialog.getByRole('button', { name: 'Confirmar y continuar' }).click();
    await download;
    await expect(dialog).toBeHidden();
  });
});
