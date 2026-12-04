import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { createClient } from 'redis';
import { loadEnvironment } from '../../packages/config/src/env.ts';

// Menú publicado de ensayo y utilidades de teclado, compartidos por las E2E de Carrito
// (Spec #4) y Promociones (Spec #5). El menú se siembra como en las E2E de Catálogo.

// El mismo archivo de entorno que usa el webServer de Playwright (E2E_ENV_FILE), o `.env`.
const archivoEntorno = process.env['E2E_ENV_FILE'];
const env = loadEnvironment(archivoEntorno ? { envFile: resolve(archivoEntorno) } : {});
export const dbUrl =
  env['DATABASE_URL'] ??
  'postgresql://cafeteria_local:solo_pruebas_locales@127.0.0.1:5432/cafeteria_local';
export const redisUrl = env['REDIS_URL'] ?? 'redis://127.0.0.1:6379';
export const flagsPrefix = env['FEATURE_FLAGS_PREFIX'] ?? 'cafeteria:local:flags';
export const prefijo = flagsPrefix.replace(/:flags$/, '');
export { env };

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

export interface ProductoEnsayo {
  readonly id: string;
  readonly nombre: string;
  readonly precioCentavos: number;
  readonly textoAlternativo: string;
}

export interface MenuEnsayo {
  readonly menuId: string;
  readonly nombre: string;
  readonly categoria: string;
  readonly productos: readonly ProductoEnsayo[];
}

/** Crea un menú publicado con una categoría y sus productos, todos disponibles. */
export async function sembrarMenu(
  nombre: string,
  categoria: string,
  productos: readonly Omit<ProductoEnsayo, 'id'>[],
): Promise<MenuEnsayo> {
  const actor = randomUUID();
  const menuId = randomUUID();
  const categoriaId = randomUUID();
  const imagen = `${randomUUID()}.png`;
  const conId = productos.map((p) => ({ ...p, id: randomUUID() }));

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
       VALUES ($1, $2, 'Menú de ensayo', 'publicado', $3)`,
      [menuId, nombre, actor],
    );
    await pg.query(
      `INSERT INTO catalog.categoria (id, menu_id, nombre, orden) VALUES ($1, $2, $3, 0)`,
      [categoriaId, menuId, categoria],
    );
    for (const [orden, p] of conId.entries()) {
      await pg.query(
        `INSERT INTO catalog.producto
           (id, menu_id, categoria_id, nombre, descripcion, precio_centavos, imagen_id, texto_alternativo, alergenos, disponibilidad, existencias, orden)
         VALUES ($1, $2, $3, $4, 'Ensayo', $5, $6, $7, '{}', 'disponible', NULL, $8)`,
        [
          p.id,
          menuId,
          categoriaId,
          p.nombre,
          p.precioCentavos,
          imagenId,
          p.textoAlternativo,
          orden,
        ],
      );
      await pg.query(
        `INSERT INTO catalog.producto_operativo
           (producto_id, menu_id, menu_nombre, categoria_nombre, nombre, disponibilidad, existencias)
         VALUES ($1, $2, $3, $4, $5, 'disponible', NULL)`,
        [p.id, menuId, nombre, categoria, p.nombre],
      );
    }
    const instantanea = {
      menuId,
      nombre,
      descripcion: 'Menú de ensayo',
      horarios: [],
      categorias: [
        {
          id: categoriaId,
          nombre: categoria,
          orden: 0,
          productos: conId.map((p, orden) => ({
            id: p.id,
            nombre: p.nombre,
            descripcion: 'Ensayo',
            precioCentavos: p.precioCentavos,
            imagenNombre: imagen,
            textoAlternativo: p.textoAlternativo,
            alergenos: [],
            orden,
          })),
        },
      ],
    };
    const { rows: version } = await pg.query<{ id: string }>(
      `INSERT INTO catalog.menu_version (menu_id, numero, instantanea, resumen_cambios, publicada_por)
       VALUES ($1, 1, $2::jsonb, '{"tipo":"publicacion_inicial","restauradaDesdeVersion":null,"cambios":[]}'::jsonb, $3)
       RETURNING id`,
      [menuId, JSON.stringify(instantanea), actor],
    );
    await pg.query(`UPDATE catalog.menu SET version_actual_id = $1 WHERE id = $2`, [
      version[0]!.id,
      menuId,
    ]);
  } finally {
    await pg.end();
  }
  await renovarCatalogo();
  return { menuId, nombre, categoria, productos: conId };
}

/** Retira el menú de ensayo para que no aparezca en otras pruebas. */
export async function retirarMenu(menu: MenuEnsayo): Promise<void> {
  const pg = new Client({ connectionString: dbUrl });
  await pg.connect();
  try {
    await pg.query(`UPDATE catalog.menu SET estado = 'retirado' WHERE id = $1`, [menu.menuId]);
  } finally {
    await pg.end();
  }
  await renovarCatalogo();
}

async function renovarCatalogo(): Promise<void> {
  const redis = createClient({ url: redisUrl });
  await redis.connect();
  try {
    await redis.incr(`${prefijo}:catalogo:version`);
  } finally {
    redis.destroy();
  }
}

/** Pulsa Tab hasta que el foco llega al elemento: demuestra que se alcanza con el teclado. */
export async function tabularHasta(page: Page, objetivo: Locator, maximo = 200) {
  for (let i = 0; i < maximo; i++) {
    if (await objetivo.evaluate((nodo) => nodo.matches(':focus'))) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('El elemento no se alcanza con Tab');
}

/** El foco es visible: el elemento enfocado dibuja un contorno. */
export async function focoVisible(objetivo: Locator) {
  const contorno = await objetivo.evaluate(
    (nodo) => nodo.ownerDocument.defaultView?.getComputedStyle(nodo).outlineStyle,
  );
  expect(contorno).not.toBe('none');
}

/**
 * A 320 px no hay desplazamiento horizontal y cada objetivo visible mide al menos 44 px de alto
 * (WCAG 2.5.5 AAA). Una casilla o una opción se pulsa en toda su etiqueta: se mide la etiqueta.
 */
export async function objetivosEn320(page: Page, nombre: string) {
  const original = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  const desborde = (await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )) as number;
  expect(desborde, `${nombre}: desbordamiento a 320 px`).toBeLessThanOrEqual(0);
  const controles = page.locator(
    'main button, main select, main a.boton, main input:not([type="checkbox"]):not([type="radio"])',
  );
  for (const objetivo of await controles.all()) {
    if (!(await objetivo.isVisible())) continue;
    const caja = await objetivo.boundingBox();
    expect(caja?.height ?? 0, `${nombre}: objetivo pequeño`).toBeGreaterThanOrEqual(44);
  }
  for (const opcion of await page
    .locator('main input[type="checkbox"], main input[type="radio"]')
    .all()) {
    if (!(await opcion.isVisible())) continue;
    const id = await opcion.getAttribute('id');
    const caja = await page.locator(`label[for="${id ?? ''}"]`).boundingBox();
    expect(
      caja?.height ?? 0,
      `${nombre}: etiqueta pequeña (${id ?? 'sin id'})`,
    ).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize(original);
}
