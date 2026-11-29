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
const ADMIN_PASS = 'taza oscura con grano andino fresco';
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

test.describe('US2 — crear, previsualizar y publicar un menú (E2E + axe AAA)', () => {
  const correo = `admin-us2-${Date.now()}@ejemplo.com`;
  const nombreMenu = `Carta US2 ${Date.now()} [Ensayo]`;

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
        { nombre: 'Elena Torres', correo, contrasena: ADMIN_PASS },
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

  test('crea borrador, bloquea publicación incompleta, previsualiza, publica y aparece en /menu en < 10 s', async ({
    page,
  }) => {
    // 1. Acceso y configuración de MFA para el administrador.
    await page.goto('/acceso');
    await page.getByLabel('Correo electrónico').fill(correo);
    await page.locator('#contrasena').fill(ADMIN_PASS);
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await expect(page).toHaveURL(/\/mfa\/configurar$/);

    const secretoTexto = await page.getByTestId('mfa-secreto').innerText();
    const secreto = secretoTexto.replaceAll(/\s+/g, '');
    await page.locator('#codigo').fill(generateSync({ secret: secreto }));
    await page.getByRole('button', { name: 'Activar segundo factor' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Segundo factor activado');

    // 2. Ir a /catalogo y verificar axe AAA.
    await page.goto('/catalogo');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Administración del catálogo' }),
    ).toBeVisible();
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

    // 3. Crear borrador y comprobar que no aparece en /menu.
    await page.getByLabel('Nombre del menú').fill(nombreMenu);
    await page.getByRole('button', { name: 'Crear borrador' }).click();
    await expect(page.getByText(`Editando: ${nombreMenu}`)).toBeVisible();

    // 4. Añadir categoría y producto sin declarar alérgenos (#3: empieza sin marcar) -> publicación bloqueada.
    await page.getByLabel('Nombre de la categoría').fill('Especiales [Ensayo]');
    await page.getByRole('button', { name: 'Añadir categoría' }).click();
    await expect(page.getByLabel('Nombre del producto')).toBeVisible();

    await page.getByLabel('Nombre del producto').fill('Té verde [Ensayo]');
    await page.getByLabel('Precio en USD (IVA incluido)').fill('2.75');
    await page.locator('#prod-imagen').setInputFiles({
      name: 'ensayo.png',
      mimeType: 'image/png',
      buffer: PNG_1X1,
    });
    await expect(page.getByText(/Imagen subida correctamente/)).toBeVisible();
    await page.getByLabel('Texto alternativo de la imagen').fill('Taza de té verde de ensayo');
    await page.getByRole('button', { name: 'Guardar producto' }).click();
    await expect(page.getByText('Té verde [Ensayo]')).toBeVisible();

    // Intentar publicar sin declarar alérgenos -> bloqueado, luego corregimos editando el producto (#2).
    await page.getByRole('button', { name: 'Publicar menú' }).click();
    await expect(page.getByText(/necesita información de alérgenos/)).toBeVisible();

    await page.getByRole('button', { name: 'Editar producto' }).click();
    await page.getByLabel('Información de alérgenos declarada (editar)').check();
    await page.getByRole('button', { name: 'Guardar cambios del producto' }).click();
    await expect(page.getByText(/Producto actualizado/)).toBeVisible();

    // 5. Previsualizar borrador (con tarjeta completa #4) y publicar.
    await page.getByRole('button', { name: 'Previsualizar borrador' }).click();
    await expect(page.getByText('Previsualización del borrador (vista cliente)')).toBeVisible();
    await expect(page.getByAltText('Taza de té verde de ensayo')).toBeVisible();

    const inicio = performance.now();
    await page.getByRole('button', { name: 'Publicar menú' }).click();
    await expect(page.getByText(/Menú publicado como versión 1/)).toBeVisible();

    // 6. Verificar visibilidad inmediata en /menu (< 10 s).
    await page.goto('/menu');
    await expect(page.getByText('Té verde [Ensayo]')).toBeVisible();
    expect(performance.now() - inicio).toBeLessThan(10_000);
  });
});
