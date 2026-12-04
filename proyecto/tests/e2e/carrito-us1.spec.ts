import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createClient } from 'redis';
// composicion.ts y no index.ts: el índice arrastra el controlador Nest con decoradores.
import { crearPromociones } from '../../apps/api/src/modules/promociones/composicion.ts';
import { setFlag } from '../../scripts/flags-set.ts';
import { accessible, clearLimits, fitsSmallScreen, newCustomer } from './cliente.ts';
import {
  dbUrl,
  flagsPrefix,
  focoVisible,
  prefijo,
  redisUrl,
  retirarMenu,
  sembrarMenu,
  tabularHasta,
} from './menu-ensayo.ts';
import type { MenuEnsayo } from './menu-ensayo.ts';

// T024 (Spec #4, SC-005): menú → agregar → /carrito → cambiar cantidad, deshacer y cupón →
// «Continuar al pago», todo con el teclado y con axe sin violaciones. La promoción con cupón se
// crea con la interfaz pública de Promociones (`crearPromociones`).

const CAFE = 'Café de olla [Ensayo carrito]';
const PAN = 'Pan de queso [Ensayo carrito]';

test.describe('T024 — Carrito con teclado (E2E + axe)', () => {
  const cupon = `E2E${String(Date.now()).slice(-6)}`;
  let menu: MenuEnsayo;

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
    menu = await sembrarMenu('Carta [Ensayo carrito]', 'Bebidas [Ensayo carrito]', [
      { nombre: CAFE, precioCentavos: 300, textoAlternativo: 'Taza de café de ensayo' },
      { nombre: PAN, precioCentavos: 150, textoAlternativo: 'Pan de queso de ensayo' },
    ]);

    const redis: ReturnType<typeof createClient> = createClient({ url: redisUrl });
    await redis.connect();
    const pool = new Pool({ connectionString: dbUrl, max: 2 });
    try {
      // Cupón del 20 % sobre el café, vigente desde ayer hasta mañana.
      const ahora = Date.now();
      await crearPromociones({ pool, redis, prefijo }).administrar.crear(
        {
          nombre: 'Ensayo E2E carrito',
          valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
          alcance: { productoIds: [menu.productos[0]!.id], categoriaIds: [], menuIds: [] },
          inicio: new Date(ahora - 86_400_000),
          fin: new Date(ahora + 86_400_000),
          prioridad: 0,
          acumulable: false,
          cupon: { codigo: cupon, limiteUsos: 100 },
        },
        randomUUID(),
      );
    } finally {
      redis.destroy();
      await pool.end();
    }
  });

  test.afterAll(async () => {
    await retirarMenu(menu);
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
