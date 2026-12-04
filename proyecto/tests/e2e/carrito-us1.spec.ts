import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { Client, Pool } from 'pg';
import { createClient } from 'redis';
// composicion.ts y no index.ts: el índice arrastra el controlador Nest con decoradores.
import { crearPromociones } from '../../apps/api/src/modules/promociones/composicion.ts';
import { loadEnvironment } from '../../packages/config/src/env.ts';
import { setFlag } from '../../scripts/flags-set.ts';
import { accessible, clearLimits, fitsSmallScreen, newCustomer } from './cliente.ts';

// T024 (Spec #4, SC-005): menú → agregar → /carrito → cambiar cantidad, deshacer y cupón →
// «Continuar al pago», todo con el teclado y con axe sin violaciones. El menú de ensayo se
// siembra como en las E2E de Catálogo; la promoción con cupón, con la interfaz pública de
// Promociones (`crearPromociones`).

const env = loadEnvironment();
const dbUrl =
  env['DATABASE_URL'] ??
  'postgresql://cafeteria_local:solo_pruebas_locales@127.0.0.1:5432/cafeteria_local';
const redisUrl = env['REDIS_URL'] ?? 'redis://127.0.0.1:6379';
const flagsPrefix = env['FEATURE_FLAGS_PREFIX'] ?? 'cafeteria:local:flags';
const prefijo = flagsPrefix.replace(/:flags$/, '');

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

const CAFE = 'Café de olla [Ensayo carrito]';
const PAN = 'Pan de queso [Ensayo carrito]';

/** Pulsa Tab hasta que el foco llega al elemento: demuestra que se alcanza con el teclado. */
async function tabularHasta(page: Page, objetivo: Locator, maximo = 200) {
  for (let i = 0; i < maximo; i++) {
    if (await objetivo.evaluate((nodo) => nodo.matches(':focus'))) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('El elemento no se alcanza con Tab');
}

/** El foco es visible: el elemento enfocado dibuja un contorno. */
async function focoVisible(objetivo: Locator) {
  const contorno = await objetivo.evaluate(
    (nodo) => nodo.ownerDocument.defaultView?.getComputedStyle(nodo).outlineStyle,
  );
  expect(contorno).not.toBe('none');
}

test.describe('T024 — Carrito con teclado (E2E + axe)', () => {
  const actor = randomUUID();
  const menuId = randomUUID();
  const categoriaId = randomUUID();
  const cafeId = randomUUID();
  const panId = randomUUID();
  const imagen = `${randomUUID()}.png`;
  const cupon = `E2E${String(Date.now()).slice(-6)}`;

  test.beforeAll(async () => {
    for (const key of [
      'identidad-habilitada',
      'catalogo-habilitado',
      'carrito-habilitado',
      'promociones-habilitado',
    ] as const) {
      await setFlag({ redisUrl, prefix: flagsPrefix, key, enabled: true });
    }
    await clearLimits();

    const pg = new Client({ connectionString: dbUrl });
    await pg.connect();
    try {
      const sha = createHash('sha256').update(PNG_1X1).digest('hex');
      const { rows } = await pg.query<{ id: string }>(
        `INSERT INTO catalog.imagen (nombre_archivo, tipo_mime, tamano_bytes, sha256, contenido, subida_por)
         VALUES ($1, 'image/png', $2, $3, $4, $5) RETURNING id`,
        [imagen, PNG_1X1.length, sha, PNG_1X1, actor],
      );
      const imagenId = rows[0]!.id;
      await pg.query(
        `INSERT INTO catalog.menu (id, nombre, descripcion, estado, creado_por)
         VALUES ($1, 'Carta [Ensayo carrito]', 'Menú de prueba del carrito', 'publicado', $2)`,
        [menuId, actor],
      );
      await pg.query(
        `INSERT INTO catalog.categoria (id, menu_id, nombre, orden)
         VALUES ($1, $2, 'Bebidas [Ensayo carrito]', 0)`,
        [categoriaId, menuId],
      );
      await pg.query(
        `INSERT INTO catalog.producto
           (id, menu_id, categoria_id, nombre, descripcion, precio_centavos, imagen_id, texto_alternativo, alergenos, disponibilidad, existencias, orden)
         VALUES
           ($1, $3, $4, $5, 'Taza de ensayo', 300, $7, 'Taza de café de ensayo', '{}', 'disponible', NULL, 0),
           ($2, $3, $4, $6, 'Horneado de ensayo', 150, $7, 'Pan de queso de ensayo', '{}', 'disponible', NULL, 1)`,
        [cafeId, panId, menuId, categoriaId, CAFE, PAN, imagenId],
      );
      const producto = (
        id: string,
        nombre: string,
        precio: number,
        alt: string,
        orden: number,
      ) => ({
        id,
        nombre,
        descripcion: 'Ensayo',
        precioCentavos: precio,
        imagenNombre: imagen,
        textoAlternativo: alt,
        alergenos: [],
        orden,
      });
      const instantanea = {
        menuId,
        nombre: 'Carta [Ensayo carrito]',
        descripcion: 'Menú de prueba del carrito',
        horarios: [],
        categorias: [
          {
            id: categoriaId,
            nombre: 'Bebidas [Ensayo carrito]',
            orden: 0,
            productos: [
              producto(cafeId, CAFE, 300, 'Taza de café de ensayo', 0),
              producto(panId, PAN, 150, 'Pan de queso de ensayo', 1),
            ],
          },
        ],
      };
      const { rows: version } = await pg.query<{ id: string }>(
        `INSERT INTO catalog.menu_version (menu_id, numero, instantanea, resumen_cambios, publicada_por)
         VALUES ($1, 1, $2::jsonb, '{"tipo":"publicacion_inicial","restauradaDesdeVersion":null,"cambios":[]}'::jsonb, $3)
         RETURNING id`,
        [menuId, JSON.stringify(instantanea), actor],
      );
      await pg.query(
        `INSERT INTO catalog.producto_operativo
           (producto_id, menu_id, menu_nombre, categoria_nombre, nombre, disponibilidad, existencias)
         VALUES
           ($1, $3, 'Carta [Ensayo carrito]', 'Bebidas [Ensayo carrito]', $4, 'disponible', NULL),
           ($2, $3, 'Carta [Ensayo carrito]', 'Bebidas [Ensayo carrito]', $5, 'disponible', NULL)`,
        [cafeId, panId, menuId, CAFE, PAN],
      );
      await pg.query(`UPDATE catalog.menu SET version_actual_id = $1 WHERE id = $2`, [
        version[0]!.id,
        menuId,
      ]);
    } finally {
      await pg.end();
    }

    const redis: ReturnType<typeof createClient> = createClient({ url: redisUrl });
    await redis.connect();
    const pool = new Pool({ connectionString: dbUrl, max: 2 });
    try {
      await redis.incr(`${prefijo}:catalogo:version`);
      // Cupón del 20 % sobre el café, vigente desde ayer hasta mañana.
      const ahora = Date.now();
      await crearPromociones({ pool, redis, prefijo }).administrar.crear(
        {
          nombre: 'Ensayo E2E carrito',
          valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
          alcance: { productoIds: [cafeId], categoriaIds: [], menuIds: [] },
          inicio: new Date(ahora - 86_400_000),
          fin: new Date(ahora + 86_400_000),
          prioridad: 0,
          acumulable: false,
          cupon: { codigo: cupon, limiteUsos: 100 },
        },
        actor,
      );
    } finally {
      redis.destroy();
      await pool.end();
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
      await redis.incr(`${prefijo}:catalogo:version`);
    } finally {
      redis.destroy();
    }
  });

  test('menú → agregar → carrito → cantidad, deshacer y cupón → pago, solo con teclado', async ({
    page,
  }) => {
    await newCustomer(page, 'Ana Carrito');

    // Menú: «Agregar» se alcanza con Tab y anuncia el cambio sin mover el foco.
    await page.goto('/menu');
    await expect(page.getByText(CAFE)).toBeVisible();
    const agregarCafe = page.getByRole('button', { name: `Agregar ${CAFE} al carrito` });
    await tabularHasta(page, agregarCafe);
    await focoVisible(agregarCafe);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'Añadido.' }).first()).toHaveText(
      /Tienes 1 producto en el carrito/,
    );
    await expect(agregarCafe).toBeFocused();

    const agregarPan = page.getByRole('button', { name: `Agregar ${PAN} al carrito` });
    await tabularHasta(page, agregarPan);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: 'Carrito, 2 productos' })).toBeVisible();
    await accessible(page, 'menú con productos añadidos');

    // Cabecera → /carrito con el teclado.
    const enlaceCarrito = page.getByRole('link', { name: 'Carrito, 2 productos' });
    await tabularHasta(page, enlaceCarrito);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/carrito$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Tu carrito' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: CAFE })).toBeVisible();

    // Cambiar cantidad: dos cafés.
    const masCafe = page.getByRole('button', { name: `Añadir una unidad de ${CAFE}` });
    await tabularHasta(page, masCafe);
    await focoVisible(masCafe);
    await page.keyboard.press('Enter');
    const cantidadCafe = page
      .getByRole('group', { name: `Cantidad de ${CAFE}` })
      .locator('.carrito-cantidad-valor');
    await expect(cantidadCafe).toHaveText('2');

    // Quitar el pan y deshacerlo.
    const quitarPan = page.getByRole('button', { name: `Quitar ${PAN} del carrito` });
    await tabularHasta(page, quitarPan);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 3, name: PAN })).toHaveCount(0);
    const deshacer = page.getByRole('button', { name: 'Deshacer la última eliminación' });
    await tabularHasta(page, deshacer);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 3, name: PAN })).toBeVisible();

    // Cupón: escribir y aplicar con Enter. 2 × 3,00 + 1,50 = 7,50; 20 % de 6,00 = 1,20.
    const campoCupon = page.getByLabel('Código de cupón');
    await tabularHasta(page, campoCupon);
    await page.keyboard.type(cupon.toLowerCase());
    await page.keyboard.press('Enter');
    await expect(page.locator('#estado-cupon')).toContainText('Cupón aplicado.');
    const resumen = page.getByRole('complementary', { name: 'Resumen' });
    await expect(resumen.getByText(/^−\$\s?1[.,]20$/)).toBeVisible();
    await expect(resumen.getByText(/^\$\s?6[.,]30$/)).toBeVisible();

    await accessible(page, 'carrito con cupón');
    await fitsSmallScreen(page, 'carrito');

    // «Continuar al pago» con el teclado.
    const pagar = page.getByRole('link', { name: 'Continuar al pago' });
    await tabularHasta(page, pagar);
    await focoVisible(pagar);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/pedido$/);
  });
});
