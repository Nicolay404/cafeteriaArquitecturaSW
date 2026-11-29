import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { generateSync } from 'otplib';
import { createClient } from 'redis';

// T030 — US2 en el navegador real, contra la API, Postgres, Redis y Mailpit locales: primer
// administrador, segundo factor, invitación de personal, verificación, restablecimiento con
// reautenticación y desactivación. El TOTP se calcula en la prueba a partir del secreto visible.
// axe sin violaciones NO demuestra WCAG AAA: falta la prueba manual con lector de pantalla.
const mailpit = `http://127.0.0.1:${process.env['MAILPIT_UI_PORT'] ?? '8025'}`;
const redisUrl = process.env['REDIS_URL'] ?? 'redis://127.0.0.1:6379';
const ADMIN_PASSWORD = 'la cafetera hierve muy temprano';
const STAFF_PASSWORD = 'el molino descansa los domingos';
const unique = (prefix: string) =>
  `${prefix}${Date.now()}${Math.floor(Math.random() * 1000)}@ejemplo.com`;

async function clearLimits() {
  const redis = createClient({ url: redisUrl });
  await redis.connect();
  try {
    const keys = await redis.keys('cafeteria:local:limite:*');
    if (keys.length > 0) await redis.del(keys);
  } finally {
    redis.destroy();
  }
}

function seedAdmin(correo: string) {
  execFileSync(
    process.execPath,
    [
      'node_modules/tsx/dist/cli.mjs',
      'scripts/identity/seed-admin.ts',
      '--env-file',
      process.env['E2E_ENV_FILE'] ?? '.env',
    ],
    {
      env: {
        ...process.env,
        SEED_ADMIN_NAME: 'Administración de ensayo',
        SEED_ADMIN_EMAIL: correo,
        SEED_ADMIN_PASSWORD: ADMIN_PASSWORD,
      },
      stdio: 'pipe',
    },
  );
}

async function invitationLink(to: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = (await (await fetch(`${mailpit}/api/v1/messages`)).json()) as {
      messages: { ID: string; To: { Address: string }[] }[];
    };
    const message = list.messages.find((item) => item.To[0]?.Address === to);
    if (message) {
      const { Text } = (await (await fetch(`${mailpit}/api/v1/message/${message.ID}`)).json()) as {
        Text: string;
      };
      const match = /https?:\/\/[^\s]+invitacion[^\s]+/.exec(Text);
      if (match) return new URL(match[0]).pathname + new URL(match[0]).search;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No llegó la invitación a ${to}`);
}

async function accessible(page: Page, name: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'wcag2aaa', 'best-practice'])
    .exclude('nextjs-portal')
    .analyze();
  expect(results.violations.map((item) => `${name}: ${item.id} (${item.nodes.length})`)).toEqual(
    [],
  );
}

/** A 320 px no hay desplazamiento horizontal y todo botón o campo visible mide al menos 44 px. */
async function fitsSmallScreen(page: Page, name: string) {
  const original = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  const overflow = (await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )) as number;
  expect(overflow, `${name}: desbordamiento a 320 px`).toBeLessThanOrEqual(0);
  for (const target of await page.locator('main input, main button, main a.boton').all()) {
    if (!(await target.isVisible())) continue;
    const box = await target.boundingBox();
    expect(box?.height ?? 0, `${name}: objetivo pequeño`).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize(original);
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

async function login(page: Page, correo: string, contrasena: string) {
  await page.goto('/acceso');
  await page.getByLabel('Correo electrónico').fill(correo);
  await page.locator('#contrasena').fill(contrasena);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
}

/** Configura el segundo factor desde la pantalla y devuelve los códigos de recuperación. */
async function setUpSecondFactor(page: Page): Promise<string[]> {
  await expect(page).toHaveURL(/\/mfa\/configurar$/);
  await expect(page.getByRole('img', { name: /Código QR/ })).toBeVisible();
  await accessible(page, '/mfa/configurar');
  await fitsSmallScreen(page, '/mfa/configurar');
  const secret = (await page.getByTestId('mfa-secreto').innerText()).replace(/\s/g, '');
  await page.locator('#codigo').fill(generateSync({ secret }));
  await page.getByRole('button', { name: 'Activar segundo factor' }).click();
  await expect(heading(page)).toHaveText('Segundo factor activado');
  const items = page.getByRole('list', { name: 'Códigos de recuperación' }).getByRole('listitem');
  await expect(items).toHaveCount(10);
  return items.allInnerTexts();
}

async function newPage(browser: Browser) {
  return (await browser.newContext()).newPage();
}

test.beforeEach(clearLimits);

test.describe('US2 — segundo factor y personal', () => {
  test('del primer administrador a la desactivación de una cuenta del personal', async ({
    page: admin,
    browser,
  }) => {
    test.setTimeout(90_000);
    const adminEmail = unique('admin');
    const staffEmail = unique('personal');
    seedAdmin(adminEmail);

    // 1. Primer acceso del administrador: el segundo factor es obligatorio.
    await login(admin, adminEmail, ADMIN_PASSWORD);
    await setUpSecondFactor(admin);
    await accessible(admin, 'códigos de recuperación');
    await fitsSmallScreen(admin, 'códigos de recuperación');
    const download = admin.waitForEvent('download');
    await admin.getByRole('button', { name: 'Descargar códigos (.txt)' }).click();
    expect((await download).suggestedFilename()).toBe('codigos-recuperacion-cafeteria.txt');
    const stored = await admin.evaluate(
      'JSON.stringify([Object.keys(localStorage), Object.keys(sessionStorage)])',
    );
    expect(stored).toBe('[[],[]]');

    // 2. Invita a una persona del personal.
    await admin.goto('/personal');
    await expect(heading(admin)).toHaveText('Administración de personal');
    await admin.getByRole('button', { name: 'Invitar personal' }).click();
    await admin.locator('#invite-nombre').fill('Persona de ensayo');
    await admin.locator('#invite-correo').fill(staffEmail);
    await accessible(admin, '/personal con el formulario');
    await admin.getByRole('button', { name: 'Enviar invitación' }).click();
    await expect(admin.getByRole('status').first()).toContainText(staffEmail);
    const row = admin.getByRole('row').filter({ hasText: staffEmail });
    await expect(row).toContainText('Pendiente');

    // 3. La persona acepta la invitación y configura su segundo factor.
    const staff = await newPage(browser);
    const link = await invitationLink(staffEmail);
    await staff.goto(link);
    await accessible(staff, '/invitacion');
    await fitsSmallScreen(staff, '/invitacion');
    await staff.locator('#contrasena').fill(STAFF_PASSWORD);
    await staff.getByRole('button', { name: 'Activar mi cuenta' }).click();
    await expect(heading(staff)).toHaveText('Cuenta activada');
    await login(staff, staffEmail, STAFF_PASSWORD);
    const codes = await setUpSecondFactor(staff);

    // 4. En el siguiente acceso verifica; un código erróneo se explica y uno de recuperación sirve.
    await staff.goto('/cuenta');
    await staff.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(heading(staff)).toHaveText('Iniciar sesión');
    await login(staff, staffEmail, STAFF_PASSWORD);
    await expect(staff).toHaveURL(/\/mfa\/verificar$/);
    await accessible(staff, '/mfa/verificar');
    await fitsSmallScreen(staff, '/mfa/verificar');
    await staff.getByRole('button', { name: 'Usar un código de recuperación' }).click();
    await staff.locator('#codigoRecuperacion').fill('aaaaa-aaaaa');
    await staff.getByRole('button', { name: 'Verificar y entrar' }).click();
    await expect(staff.getByRole('alert').first()).toBeVisible();
    await staff.locator('#codigoRecuperacion').fill(codes[0]!);
    await staff.getByRole('button', { name: 'Verificar y entrar' }).click();
    await expect(staff).toHaveURL(/\/cuenta$/);

    // 5. El personal no puede administrar al personal.
    await staff.goto('/personal');
    await expect(heading(staff)).toHaveText('Acceso no permitido');
    await accessible(staff, '/personal sin permiso');

    // 6. Restablecer su segundo factor exige la contraseña del administrador.
    await admin.reload();
    await expect(row).toContainText('Activa');
    await accessible(admin, '/personal');
    await fitsSmallScreen(admin, '/personal');
    // Apilada en pantalla pequeña, el título visible de la tabla ocupa todo su ancho.
    const wide = admin.viewportSize()!;
    await admin.setViewportSize({ width: 320, height: 800 });
    const table = await admin.getByRole('table').boundingBox();
    const caption = await admin.locator('.tabla-personal caption').boundingBox();
    expect(caption!.width).toBeGreaterThanOrEqual(table!.width - 2);
    await admin.setViewportSize(wide);
    await row.getByRole('button', { name: 'Restablecer 2FA' }).click();
    const dialog = admin.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await accessible(admin, 'diálogo de restablecimiento');
    await admin.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await row.getByRole('button', { name: 'Restablecer 2FA' }).click();
    await dialog.locator('#admin-contrasena').fill('esta no es la contraseña');
    await dialog.getByRole('button', { name: 'Confirmar y restablecer 2FA' }).click();
    await expect(dialog.getByRole('alert')).toContainText('contraseña');
    await dialog.locator('#admin-contrasena').fill(ADMIN_PASSWORD);
    await dialog.getByRole('button', { name: 'Confirmar y restablecer 2FA' }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toContainText('Sin configurar');

    // 7. Desactivar corta sus sesiones al instante; reactivar la devuelve.
    await row.getByRole('button', { name: 'Desactivar' }).click();
    await expect(row).toContainText('Desactivada');
    await staff.goto('/cuenta');
    await expect(heading(staff)).toHaveText('Tu sesión terminó');
    await row.getByRole('button', { name: 'Reactivar' }).click();
    await expect(row).toContainText('Activa');
    await login(staff, staffEmail, STAFF_PASSWORD);
    await expect(staff).toHaveURL(/\/mfa\/configurar$/);
    await staff.context().close();
  });
});
