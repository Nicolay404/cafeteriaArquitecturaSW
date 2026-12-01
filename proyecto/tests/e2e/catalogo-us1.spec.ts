import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createClient } from 'redis';
import { loadEnvironment } from '../../packages/config/src/env.ts';
import { setFlag } from '../../scripts/flags-set.ts';

const env = loadEnvironment();
const dbUrl =
  env['DATABASE_URL'] ??
  'postgresql://cafeteria_local:solo_pruebas_locales@127.0.0.1:5432/cafeteria_local';
const redisUrl = env['REDIS_URL'] ?? 'redis://127.0.0.1:6379';
const flagsPrefix = env['FEATURE_FLAGS_PREFIX'] ?? 'cafeteria:local:flags';

// PNG 1x1 válido (base64 decodificado) para ensayos sin imágenes generadas con IA.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

test.describe('US1 — consulta pública del menú (E2E + axe AAA)', () => {
  const actor = randomUUID();
  const menuId = randomUUID();
  const catBebidasId = randomUUID();
  const catPanId = randomUUID();
  const prodCafeId = randomUUID();
  const prodLatteId = randomUUID();
  const prodPanId = randomUUID();
  const imgNombre = `${randomUUID()}.png`;

  test.beforeAll(async () => {
    await setFlag({
      redisUrl,
      prefix: flagsPrefix,
      key: 'catalogo-habilitado',
      enabled: true,
    });

    const pg = new Client({ connectionString: dbUrl });
    await pg.connect();
    try {
      const sha = createHash('sha256').update(PNG_1X1).digest('hex');
      const { rows: imgRows } = await pg.query<{ id: string }>(
        `INSERT INTO catalog.imagen (nombre_archivo, tipo_mime, tamano_bytes, sha256, contenido, subida_por)
         VALUES ($1, 'image/png', $2, $3, $4, $5) RETURNING id`,
        [imgNombre, PNG_1X1.length, sha, PNG_1X1, actor],
      );
      const imgId = imgRows[0]!.id;

      await pg.query(
        `INSERT INTO catalog.menu (id, nombre, descripcion, estado, creado_por)
         VALUES ($1, 'Carta [Ensayo] E2E', 'Menú de prueba E2E', 'publicado', $2)`,
        [menuId, actor],
      );
      await pg.query(
        `INSERT INTO catalog.categoria (id, menu_id, nombre, orden)
         VALUES ($1, $3, 'Bebidas [Ensayo]', 0), ($2, $3, 'Panadería [Ensayo]', 1)`,
        [catBebidasId, catPanId, menuId],
      );
      await pg.query(
        `INSERT INTO catalog.producto
           (id, menu_id, categoria_id, nombre, descripcion, precio_centavos, imagen_id, texto_alternativo, alergenos, disponibilidad, existencias, orden)
         VALUES
           ($1, $4, $5, 'Café negro [Ensayo]', 'Taza de ensayo', 250, $7, 'Taza de café negro de ensayo', '{}', 'disponible', NULL, 0),
           ($2, $4, $5, 'Latte cremoso [Ensayo]', 'Con leche de ensayo', 350, $7, 'Vaso de latte de ensayo', '{leche}', 'disponible', 5, 1),
           ($3, $4, $6, 'Pan de yuca [Ensayo]', 'Horneado de ensayo', 180, $7, 'Pan de yuca de ensayo', '{leche}', 'agotado', 0, 0)`,
        [prodCafeId, prodLatteId, prodPanId, menuId, catBebidasId, catPanId, imgId],
      );

      const instantanea = {
        menuId,
        nombre: 'Carta [Ensayo] E2E',
        descripcion: 'Menú de prueba E2E',
        horarios: [],
        categorias: [
          {
            id: catBebidasId,
            nombre: 'Bebidas [Ensayo]',
            orden: 0,
            productos: [
              {
                id: prodCafeId,
                nombre: 'Café negro [Ensayo]',
                descripcion: 'Taza de ensayo',
                precioCentavos: 250,
                imagenNombre: imgNombre,
                textoAlternativo: 'Taza de café negro de ensayo',
                alergenos: [],
                orden: 0,
              },
              {
                id: prodLatteId,
                nombre: 'Latte cremoso [Ensayo]',
                descripcion: 'Con leche de ensayo',
                precioCentavos: 350,
                imagenNombre: imgNombre,
                textoAlternativo: 'Vaso de latte de ensayo',
                alergenos: ['leche'],
                orden: 1,
              },
            ],
          },
          {
            id: catPanId,
            nombre: 'Panadería [Ensayo]',
            orden: 1,
            productos: [
              {
                id: prodPanId,
                nombre: 'Pan de yuca [Ensayo]',
                descripcion: 'Horneado de ensayo',
                precioCentavos: 180,
                imagenNombre: imgNombre,
                textoAlternativo: 'Pan de yuca de ensayo',
                alergenos: ['leche'],
                orden: 0,
              },
            ],
          },
        ],
      };

      const { rows: vRows } = await pg.query<{ id: string }>(
        `INSERT INTO catalog.menu_version (menu_id, numero, instantanea, resumen_cambios, publicada_por)
         VALUES ($1, 1, $2::jsonb, '{"tipo":"publicacion_inicial","restauradaDesdeVersion":null,"cambios":[]}'::jsonb, $3)
         RETURNING id`,
        [menuId, JSON.stringify(instantanea), actor],
      );
      await pg.query(
        `INSERT INTO catalog.producto_operativo
           (producto_id, menu_id, menu_nombre, categoria_nombre, nombre, disponibilidad, existencias)
         VALUES
           ($1, $4, 'Carta [Ensayo] E2E', 'Bebidas [Ensayo]', 'Café negro [Ensayo]', 'disponible', NULL),
           ($2, $4, 'Carta [Ensayo] E2E', 'Bebidas [Ensayo]', 'Latte cremoso [Ensayo]', 'disponible', 5),
           ($3, $4, 'Carta [Ensayo] E2E', 'Panadería [Ensayo]', 'Pan de yuca [Ensayo]', 'agotado', 0)`,
        [prodCafeId, prodLatteId, prodPanId, menuId],
      );
      await pg.query(`UPDATE catalog.menu SET version_actual_id = $1 WHERE id = $2`, [
        vRows[0]!.id,
        menuId,
      ]);
    } finally {
      await pg.end();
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
    const pg = new Client({ connectionString: dbUrl });
    await pg.connect();
    try {
      await pg.query(`UPDATE catalog.menu SET estado = 'retirado' WHERE id = $1`, [menuId]);
    } finally {
      await pg.end();
    }
    const redis = createClient({ url: redisUrl });
    await redis.connect();
    try {
      await redis.incr('cafeteria:local:catalogo:version');
    } finally {
      redis.destroy();
    }
  });

  test('navega el menú, filtra por categoría y excluye alérgenos, sin violaciones axe AAA ni desborde a 320 px', async ({
    page,
  }) => {
    await page.goto('/menu');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Menú de la cafetería' }),
    ).toBeVisible();
    await expect(page.getByText('Café negro [Ensayo]')).toBeVisible();
    await expect(page.getByAltText('Taza de café negro de ensayo')).toBeVisible();
    await expect(
      page
        .getByRole('article')
        .filter({ hasText: 'Pan de yuca [Ensayo]' })
        .getByText('Agotado — no disponible'),
    ).toBeVisible();

    // Auditoría axe WCAG 2.2 AAA en escritorio.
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

    // Filtrar por categoría con teclado (Tab/Enter sobre el botón).
    const btnPan = page.getByRole('button', { name: 'Panadería [Ensayo]' });
    await btnPan.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Pan de yuca [Ensayo]')).toBeVisible();
    await expect(page.getByText('Café negro [Ensayo]')).toBeHidden();

    // Volver a Todas y excluir leche.
    await page.getByRole('button', { name: 'Todas' }).click();
    await page.getByLabel('Sin leche y lácteos').check();
    await expect(page.getByText('Café negro [Ensayo]')).toBeVisible();
    await expect(page.getByText('Latte cremoso [Ensayo]')).toBeHidden();
    await expect(page.getByText('Pan de yuca [Ensayo]')).toBeHidden();

    // Sin desborde horizontal a 320 px.
    await page.setViewportSize({ width: 320, height: 640 });
    const overflow = await page.evaluate(
      'document.documentElement.scrollWidth > document.documentElement.clientWidth',
    );
    expect(overflow).toBe(false);
  });
});
