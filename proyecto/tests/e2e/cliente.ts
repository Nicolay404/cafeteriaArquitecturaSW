import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createClient } from 'redis';

// Pasos de un cliente en el navegador, compartidos por las pruebas de US3 y US4.
const mailpit = `http://127.0.0.1:${process.env['MAILPIT_UI_PORT'] ?? '8025'}`;
const redisUrl = process.env['REDIS_URL'] ?? 'redis://127.0.0.1:6379';
export const PASSWORD = 'la jarra de leche siempre llena';

export const unique = (prefix: string) =>
  `${prefix}${Date.now()}${Math.floor(Math.random() * 1000)}@ejemplo.com`;

export const heading = (page: Page) => page.getByRole('heading', { level: 1 });

/** Los límites por IP persisten entre ejecuciones: se limpian solo en local. */
export async function clearLimits() {
  const redis = createClient({ url: redisUrl });
  await redis.connect();
  try {
    const keys = await redis.keys('cafeteria:local:limite:*');
    if (keys.length > 0) await redis.del(keys);
  } finally {
    redis.destroy();
  }
}

export async function linkFor(to: string, subject: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = (await (await fetch(`${mailpit}/api/v1/messages`)).json()) as {
      messages: { ID: string; Subject: string; To: { Address: string }[] }[];
    };
    const message = list.messages.find(
      (item) => item.To[0]?.Address === to && item.Subject === subject,
    );
    if (message) {
      const { Text } = (await (await fetch(`${mailpit}/api/v1/message/${message.ID}`)).json()) as {
        Text: string;
      };
      const match = /https?:\/\/[^\s]+/.exec(Text);
      if (match) return new URL(match[0]).pathname + new URL(match[0]).search;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No llegó el correo «${subject}» a ${to}`);
}

/** axe sin violaciones NO demuestra WCAG AAA: falta la prueba manual con lector de pantalla. */
export async function accessible(page: Page, name: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'wcag2aaa', 'best-practice'])
    .exclude('nextjs-portal')
    .analyze();
  expect(results.violations.map((item) => `${name}: ${item.id} (${item.nodes.length})`)).toEqual(
    [],
  );
}

/** A 320 px no hay desplazamiento horizontal y todo botón o campo visible mide al menos 44 px. */
export async function fitsSmallScreen(page: Page, name: string) {
  const original = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  const overflow = (await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )) as number;
  expect(overflow, `${name}: desbordamiento a 320 px`).toBeLessThanOrEqual(0);
  // Una tabla apilada no debe esconder contenido dentro de su caja desplazable.
  const clipped = (await page.evaluate(
    "Array.from(document.querySelectorAll('.tabla-envoltura')).map((node) => node.scrollWidth - node.clientWidth)",
  )) as number[];
  for (const hidden of clipped) expect(hidden, `${name}: tabla recortada`).toBeLessThanOrEqual(1);
  for (const target of await page.locator('main input, main button, main a.boton').all()) {
    if (!(await target.isVisible())) continue;
    const size = await target.boundingBox();
    expect(size?.height ?? 0, `${name}: objetivo pequeño`).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize(original);
}

export async function login(page: Page, correo: string, contrasena = PASSWORD) {
  await page.goto('/acceso');
  await page.getByLabel('Correo electrónico').fill(correo);
  await page.locator('#contrasena').fill(contrasena);
  await page.getByRole('button', { name: 'Iniciar sesión' }).click();
}

/** Registra, confirma el correo y deja la sesión abierta en /cuenta. */
export async function newCustomer(page: Page, nombre: string): Promise<string> {
  const correo = unique('cliente');
  await page.goto('/registro');
  await page.getByLabel('Nombre', { exact: false }).first().fill(nombre);
  await page.getByLabel('Correo electrónico').fill(correo);
  await page.locator('#contrasena').fill(PASSWORD);
  await page.getByLabel(/Acepto la política/).check();
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(heading(page)).toHaveText('Revisa tu correo');
  await page.goto(await linkFor(correo, 'Confirma tu correo'));
  await page.getByRole('button', { name: 'Confirmar mi correo' }).click();
  await expect(heading(page)).toHaveText('Correo confirmado');
  await login(page, correo);
  await expect(page).toHaveURL(/\/cuenta$/);
  return correo;
}
