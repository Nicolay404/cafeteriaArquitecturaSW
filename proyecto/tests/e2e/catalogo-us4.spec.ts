import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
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
const STAFF_PASS = 'jornada de barra con cafe molido';
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

test.describe('US4 — disponibilidad del día por personal (E2E + axe AAA)', () => {
  const correoPersonal = `personal-us4-${Date.now()}@ejemplo.com`;
  const menuId = randomUUID();
  const prodId = randomUUID();
  const nombreProd = `Capuchino US4 ${Date.now()} [Ensayo]`;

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
        { nombre: 'Sofía Mora', correo: correoPersonal, contrasena: STAFF_PASS },
      );
      await pool.query(`UPDATE identity.cuenta SET rol = 'personal' WHERE indice_correo = $1`, [
        cipher.blindIndex(correoPersonal),
      ]);

      // Sembrar un producto publicado para que el personal cambie su disponibilidad.
      const actor = randomUUID();
      const catId = randomUUID();
      const imgNombre = `${randomUUID()}.png`;
      const sha = createHash('sha256').update(PNG_1X1).digest('hex');
      const { rows: imgRows } = await pool.query<{ id: string }>(
        `INSERT INTO catalog.imagen (nombre_archivo, tipo_mime, tamano_bytes, sha256, contenido, subida_por)
         VALUES ($1, 'image/png', $2, $3, $4, $5) RETURNING id`,
        [imgNombre, PNG_1X1.length, sha, PNG_1X1, actor],
      );
      await pool.query(
        `INSERT INTO catalog.menu (id, nombre, estado, creado_por) VALUES ($1, 'Carta US4 [Ensayo]', 'publicado', $2)`,
        [menuId, actor],
      );
      await pool.query(
        `INSERT INTO catalog.categoria (id, menu_id, nombre, orden) VALUES ($1, $2, 'Bebidas US4 [Ensayo]', 0)`,
        [catId, menuId],
      );
      await pool.query(
        `INSERT INTO catalog.producto
           (id, menu_id, categoria_id, nombre, descripcion, precio_centavos, imagen_id, texto_alternativo, alergenos, disponibilidad, orden)
         VALUES ($1, $2, $3, $4, 'Ensayo US4', 320, $5, 'Taza de capuchino de ensayo', '{leche}', 'disponible', 0)`,
        [prodId, menuId, catId, nombreProd, imgRows[0]!.id],
      );
      const inst = {
        menuId,
        nombre: 'Carta US4 [Ensayo]',
        descripcion: '',
        horarios: [],
        categorias: [
          {
            id: catId,
            nombre: 'Bebidas US4 [Ensayo]',
            orden: 0,
            productos: [
              {
                id: prodId,
                nombre: nombreProd,
                descripcion: 'Ensayo US4',
                precioCentavos: 320,
                imagenNombre: imgNombre,
                textoAlternativo: 'Taza de capuchino de ensayo',
                alergenos: ['leche'],
                orden: 0,
              },
            ],
          },
        ],
      };
      const { rows: vRows } = await pool.query<{ id: string }>(
        `INSERT INTO catalog.menu_version (menu_id, numero, instantanea, resumen_cambios, publicada_por)
         VALUES ($1, 1, $2::jsonb, '{"tipo":"publicacion_inicial","restauradaDesdeVersion":null,"cambios":[]}'::jsonb, $3) RETURNING id`,
        [menuId, JSON.stringify(inst), actor],
      );
      await pool.query(
        `INSERT INTO catalog.producto_operativo
           (producto_id, menu_id, menu_nombre, categoria_nombre, nombre, disponibilidad, existencias)
         VALUES ($1, $2, 'Carta US4 [Ensayo]', 'Bebidas US4 [Ensayo]', $3, 'disponible', NULL)`,
        [prodId, menuId, nombreProd],
      );
      await pool.query(`UPDATE catalog.menu SET version_actual_id = $1 WHERE id = $2`, [
        vRows[0]!.id,
        menuId,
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

  test.afterAll(async () => {
    const pool = new Pool({ connectionString: dbUrl });
    try {
      await pool.query(`UPDATE catalog.menu SET estado = 'retirado' WHERE id = $1`, [menuId]);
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

  test('el personal marca un producto como agotado, se refleja en /menu y no accede a /catalogo admin', async ({
    page,
  }) => {
    await page.goto('/acceso');
    await page.getByLabel('Correo electrónico').fill(correoPersonal);
    await page.locator('#contrasena').fill(STAFF_PASS);
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await expect(page).toHaveURL(/\/mfa\/configurar$/);

    const secreto = (await page.getByTestId('mfa-secreto').innerText()).replaceAll(/\s+/g, '');
    await page.locator('#codigo').fill(generateSync({ secret: secreto }));
    await page.getByRole('button', { name: 'Activar segundo factor' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Segundo factor activado');

    // 1. Personal abre /disponibilidad y verifica axe AAA.
    await page.goto('/disponibilidad');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Disponibilidad del día' }),
    ).toBeVisible();
    await expect(page.getByText(nombreProd, { exact: true })).toBeVisible();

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

    // 2. Marca agotado y comprueba en /menu en segundos.
    const inicio = performance.now();
    await page
      .getByRole('article')
      .filter({ hasText: nombreProd })
      .getByRole('button', { name: 'Marcar agotado' })
      .click();
    await expect(page.getByText(/actualizado a agotado/)).toBeVisible();

    await page.goto('/menu');
    await expect(page.getByText(nombreProd, { exact: true })).toBeVisible();
    await expect(page.getByText('Agotado — no disponible').first()).toBeVisible();
    expect(performance.now() - inicio).toBeLessThan(10_000);

    // 3. Personal no puede usar la administración de precios (/catalogo).
    await page.goto('/catalogo');
    await expect(page.getByText(/Necesitas iniciar sesión como administrador/)).toBeVisible();
  });
});
