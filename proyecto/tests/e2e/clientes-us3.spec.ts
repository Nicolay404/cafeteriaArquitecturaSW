import { expect, test } from '@playwright/test';
import {
  PASSWORD,
  accessible,
  clearLimits,
  fitsSmallScreen,
  heading,
  linkFor,
  login,
  newCustomer,
  unique,
} from './cliente.js';

// T035 — US3 en el navegador real: perfil, cambio de correo y de contraseña e historial. El
// historial con pedidos no es evaluable hasta el Spec #6: aquí solo se ve el estado vacío.
const NEW_PASSWORD = 'otra jarra distinta para el turno';

test.beforeEach(clearLimits);

test.describe('US3 — perfil e historial', () => {
  test('editar el perfil, cambiar el correo y la contraseña y ver el historial', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const correo = await newCustomer(page, 'Ana de Ensayo');
    await accessible(page, '/cuenta');

    await page.goto('/perfil');
    await expect(heading(page)).toHaveText('Mi perfil');
    await accessible(page, '/perfil');
    await fitsSmallScreen(page, '/perfil');
    await page.locator('#telefono').fill('0991234567');
    await page.getByRole('button', { name: 'Guardar datos' }).click();
    await expect(page.locator('#telefono-error')).toContainText('+593');
    await accessible(page, '/perfil con error');
    await page.locator('#nombre').fill('Ana Cambiada');
    await page.locator('#telefono').fill('+593991234567');
    await page.getByRole('button', { name: 'Guardar datos' }).click();
    await expect(page.getByRole('status').first()).toContainText('Guardamos');
    await page.reload();
    await expect(page.locator('#nombre')).toHaveValue('Ana Cambiada');
    await expect(page.locator('#telefono')).toHaveValue('+593991234567');

    const nuevo = unique('nuevo');
    await page.locator('#correoNuevo').fill(nuevo);
    await page.getByRole('button', { name: 'Solicitar cambio de correo' }).click();
    await expect(page.getByText('cambio de correo pendiente')).toBeVisible();
    await linkFor(correo, 'Se pidió cambiar el correo de tu cuenta').catch(() => undefined);
    await page.goto(await linkFor(nuevo, 'Confirma tu nuevo correo'));
    await accessible(page, '/perfil/confirmar-correo');
    await page.getByRole('button', { name: 'Confirmar correo nuevo' }).click();
    await expect(heading(page)).toHaveText('Correo actualizado');

    await page.goto('/perfil');
    await page.locator('#actual').fill('esta no es la actual');
    await page.locator('#nueva').fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
    await expect(page.locator('#actual-error')).toContainText('no es correcta');
    await expect(heading(page)).toHaveText('Mi perfil');
    await page.locator('#actual').fill(PASSWORD);
    await page.getByRole('button', { name: 'Cambiar contraseña' }).click();
    await expect(page.getByText('Tu contraseña cambió')).toBeVisible();

    await page.goto('/pedidos');
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('Todavía no tienes pedidos');
    await accessible(page, '/pedidos');
    await fitsSmallScreen(page, '/pedidos');

    await page.goto('/cuenta');
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(heading(page)).toHaveText('Iniciar sesión');
    await login(page, nuevo, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/cuenta$/);
  });
});
