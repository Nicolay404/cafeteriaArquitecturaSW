import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { generateSync } from 'otplib';
import { Pool } from 'pg';
import { createClient } from 'redis';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.ts';
import { PersonasRepository } from '../../apps/api/src/modules/clientes/personas.repository.ts';
import { PiiCipher } from '../../apps/api/src/modules/clientes/pii-cipher.ts';
import { PasswordPolicy } from '../../apps/api/src/modules/identidad/password-policy.ts';
import { loadEnvironment } from '../../packages/config/src/env.ts';
import { setFlag } from '../../scripts/flags-set.ts';
import { seedAdmin } from '../../scripts/identity/seed-admin.ts';

const env = loadEnvironment();
const dbUrl = env['DATABASE_URL']!;
const redisUrl = env['REDIS_URL'] ?? 'redis://127.0.0.1:6379';
const flagsPrefix = env['FEATURE_FLAGS_PREFIX'] ?? 'cafeteria:local:flags';
const ADMIN_PASS = 'grano tostado en altura ecuatoriana';
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

test.describe('US3 — versiones y restauración de un menú publicado (E2E + axe AAA)', () => {
  const correo = `admin-us3-${Date.now()}@ejemplo.com`;
  const nombreMenu = `Carta US3 ${Date.now()} [Ensayo]`;

  test.beforeAll(async () => {
    for (const key of ['identidad-habilitada', 'catalogo-habilitado'] as const) {
      await setFlag({ redisUrl, prefix: flagsPrefix, key, enabled: true });
    }
    const pool = new Pool({ connectionString: dbUrl });
    try {
      const db = new PgDatabase(pool);
      const cipher = new PiiCipher({
        keys: { 1: env['PII_KEY_1']! },
        indexKey: env['PII_INDEX_KEY']!,
      });
      await seedAdmin(
        { db, personas: new PersonasRepository(db, cipher), cipher, policy: new PasswordPolicy() },
        { nombre: 'Marco Vega', correo, contrasena: ADMIN_PASS },
      );
    } finally {
      await pool.end();
    }
  });

  test.afterAll(async () => {
    const pool = new Pool({ connectionString: dbUrl });
    try {
      await pool.query(`UPDATE catalog.menu SET estado = 'retirado' WHERE nombre = $1`, [
        nombreMenu,
      ]);
    } finally {
      await pool.end();
    }
    const redis = createClient({ url: redisUrl });
    await redis.connect();
    try {
      await redis.incr('cafeteria:local:catalogo:version');
    } finally {
      redis.destroy();
    }
  });

  test('cambia precio creando v2, restaura v1 creando v3 y refleja el precio original en /menu', async ({
    page,
  }) => {
    await page.goto('/acceso');
    await page.getByLabel('Correo electrónico').fill(correo);
    await page.locator('#contrasena').fill(ADMIN_PASS);
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await expect(page).toHaveURL(/\/mfa\/configurar$/);

    const secreto = (await page.getByTestId('mfa-secreto').innerText()).replaceAll(/\s+/g, '');
    await page.locator('#codigo').fill(generateSync({ secret: secreto }));
    await page.getByRole('button', { name: 'Activar segundo factor' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Segundo factor activado');

    await page.goto('/catalogo');
    await page.getByLabel('Nombre del menú').fill(nombreMenu);
    await page.getByRole('button', { name: 'Crear borrador' }).click();
    await page.getByLabel('Nombre de la categoría').fill('Bebidas US3 [Ensayo]');
    await page.getByRole('button', { name: 'Añadir categoría' }).click();

    await page.getByLabel('Nombre del producto').fill('Mocaccino [Ensayo]');
    await page.getByLabel('Precio en USD (IVA incluido)').fill('2.50');
    await page.locator('#prod-imagen').setInputFiles({
      name: 'us3.png',
      mimeType: 'image/png',
      buffer: PNG_1X1,
    });
    await expect(page.getByText(/Imagen subida correctamente/)).toBeVisible();
    await page.getByLabel('Texto alternativo de la imagen').fill('Taza de mocaccino de ensayo');
    await page.getByLabel('Información de alérgenos declarada').check();
    await page.getByRole('button', { name: 'Guardar producto' }).click();
    await expect(page.getByText('Mocaccino [Ensayo]')).toBeVisible();

    // Publicar v1 ($2.50).
    await page.getByRole('button', { name: 'Publicar menú' }).click();
    await expect(page.getByText(/Menú publicado como versión 1/)).toBeVisible();

    // Cambiar precio a $3.75 y publicar v2.
    await page.getByRole('button', { name: 'Editar producto' }).click();
    await page.getByLabel('Nuevo precio en USD').fill('3.75');
    await page.getByRole('button', { name: 'Guardar cambios del producto' }).click();
    await expect(page.getByText(/Producto actualizado/)).toBeVisible();

    await page.getByRole('button', { name: 'Publicar menú' }).click();
    await expect(page.getByText(/Menú publicado como versión 2/)).toBeVisible();

    // Restaurar versión 1 desde el historial.
    await page.getByRole('button', { name: 'Restaurar versión 1' }).click();
    await page.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText(/Versión 1 restaurada y publicada como versión 3/)).toBeVisible();

    const axe = await new AxeBuilder({ page })
      .withTags([
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa',
        'wcag22aa',
        'wcag2aaa',
        'best-practice',
      ])
      .exclude('nextjs-portal')
      .analyze();
    expect(axe.violations.map((v) => `${v.id} (${v.nodes.length})`)).toEqual([]);

    // Confirmar en /menu que vuelve al precio original (2,50).
    await page.goto('/menu');
    await expect(page.getByText('Mocaccino [Ensayo]')).toBeVisible();
    const tarjeta = page.getByRole('article').filter({ hasText: 'Mocaccino [Ensayo]' });
    await expect(tarjeta.getByText(/2[.,]50/)).toBeVisible();
  });
});
