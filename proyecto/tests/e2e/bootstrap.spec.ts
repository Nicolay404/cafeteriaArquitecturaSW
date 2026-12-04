import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// T018 — inicio básico (T013) y su conexión con la API a través del proxy (T014).
// No exige diseño final ni material aprobado; axe sin violaciones NO demuestra WCAG AAA
// (faltan lector de pantalla, ampliación de texto y revisión humana: T040/T083).
const apiOrigin = 'http://127.0.0.1:3001';

test.describe('inicio básico', () => {
  test('tiene idioma, título, un h1 y landmark principal con texto veraz', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page).toHaveTitle('Café de tus ojos');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Café de tus ojos');
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByText('todavía no están disponibles')).toBeVisible();
  });

  test('solo enlaza a la cuenta y carga sus fotografías sin recursos externos', async ({
    page,
  }) => {
    const origins = new Set<string>();
    page.on('request', (request) => origins.add(new URL(request.url()).origin));
    await page.goto('/', { waitUntil: 'load' });
    await expect(
      page.locator('main :is(form, button, input, select, textarea, video)'),
    ).toHaveCount(0);
    const links = await Promise.all(
      (await page.locator('a').all()).map((link) => link.getAttribute('href')),
    );
    expect([...new Set(links)].sort()).toEqual([
      '#contenido',
      '/',
      '/acceso',
      '/menu',
      '/registro',
    ]);
    for (const photo of await page.locator('img:visible').all()) {
      await photo.scrollIntoViewIfNeeded();
      await expect(photo).toHaveJSProperty('complete', true);
      await expect(photo).not.toHaveJSProperty('naturalWidth', 0);
    }
    expect([...origins]).toEqual([new URL(page.url()).origin]);
  });

  test('la animación del inicio es finita y termina antes de cinco segundos', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    // Las animaciones ligadas al scroll no duran tiempo (avanzan solo al desplazarse): se excluyen.
    const ends = (await page.evaluate(
      'document.getAnimations().filter((a) => a.timeline === document.timeline).map((a) => a.effect.getComputedTiming().endTime)',
    )) as number[];
    expect(ends.length).toBeGreaterThan(0);
    expect(Math.max(...ends)).toBeLessThanOrEqual(5000);
  });

  test('las esquinas del hero empiezan rectas y se redondean al desplazarse', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const hero = page.locator('.portada-hero');
    await expect(hero).toHaveCSS('border-bottom-left-radius', '0px');
    await page.evaluate('window.scrollTo({ top: 600, behavior: "instant" })');
    await expect(hero).not.toHaveCSS('border-bottom-left-radius', '0px');
  });

  test('el primer Tab muestra el enlace de salto y Enter lleva el foco al contenido', async ({
    page,
  }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Saltar al contenido' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport({ ratio: 1 });
    const box = await skip.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await expect(skip).toHaveCSS('outline-style', 'solid');
    await expect(skip).not.toHaveCSS('outline-width', '0px');

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#contenido$/);
    await expect(page.locator('#contenido')).toBeFocused();
  });

  test('con movimiento reducido no se anima nada y el contenido está visible', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();
    expect(await page.evaluate('document.getAnimations().length')).toBe(0);
  });

  test('axe no encuentra violaciones (WCAG A/AA 2.2, mejores prácticas y AAA automatizable)', async ({
    page,
  }) => {
    await page.goto('/');
    const results = await new AxeBuilder({ page })
      .withTags([
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa',
        'wcag22aa',
        'wcag2aaa',
        'best-practice',
      ])
      .analyze();
    // Garantiza que axe evaluó reglas de verdad y no devolvió un informe vacío.
    expect(results.passes.length).toBeGreaterThan(10);
    expect(results.violations.map((item) => ({ id: item.id, nodes: item.nodes.length }))).toEqual(
      [],
    );
  });

  test('reflow en 320 px sin desplazamiento horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/');
    const overflow = (await page.evaluate(
      'document.documentElement.scrollWidth - document.documentElement.clientWidth',
    )) as number;
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('enlaces independientes miden al menos 44x44 px (portada, acceso y catálogo)', async ({
    page,
  }) => {
    await page.goto('/');
    for (const link of await page.locator('.portada-tarjeta a').all()) {
      const box = await link.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    await page.goto('/acceso');
    const olvido = page.getByRole('link', { name: 'Olvidé mi contraseña' });
    await expect(olvido).toBeVisible();
    const olvidoBox = await olvido.boundingBox();
    expect(olvidoBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(olvidoBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await page.goto('/catalogo');
    const irAcceso = page.getByRole('link', { name: 'Ir a iniciar sesión' });
    await expect(irAcceso).toBeVisible();
    const irAccesoBox = await irAcceso.boundingBox();
    expect(irAccesoBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(irAccesoBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  });
});

test.describe('conexión web → API', () => {
  test('el proxy web devuelve la misma versión y estado que la API, sin caché', async ({
    request,
  }) => {
    const viaWeb = await request.get('/api/health');
    const direct = await request.get(`${apiOrigin}/health`);
    expect(direct.status()).toBe(200);
    expect(viaWeb.status()).toBe(200);
    expect(viaWeb.headers()['cache-control']).toContain('no-store');
    const body = await viaWeb.json();
    expect(body).toEqual(await direct.json());
    expect(body).toEqual({ status: 'ok', version: expect.any(String) });
  });

  test('la API sigue viva (liveness) y la web no expone detalles de infraestructura', async ({
    request,
  }) => {
    const live = await request.get(`${apiOrigin}/health/live`);
    expect(live.status()).toBe(200);
    const text = await (await request.get('/api/health')).text();
    expect(text).not.toMatch(/postgres|redis|rabbit|password|solo_pruebas|amqp:|@127\.0\.0\.1/i);
  });
});
