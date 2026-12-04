import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// T033 (Spec #8) — Flujo E2E y accesibilidad WCAG 2.2 AAA en /reportes, /auditoria y /configuracion.
const ADMIN_SESSION = {
  rol: 'admin',
  nombre: 'Admin E2E',
  mfaConfigurado: true,
  mfaVerificado: true,
  csrf: 'csrf-e2e-admin',
};

const RUTAS_ADMIN = [
  { ruta: '/reportes', titulo: 'Reportes y ventas' },
  { ruta: '/auditoria', titulo: 'Registro de auditoría' },
  { ruta: '/configuracion', titulo: 'Configuración operativa' },
] as const;

test.describe('Paneles de administración Spec #8 (WCAG 2.2 AAA)', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/auth/sesion', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(ADMIN_SESSION),
      }),
    );
    await page.route('**/api/admin/overview', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          todaySalesCents: 12500,
          todayOrdersDelivered: 8,
          ordersInProgress: 2,
          pendingTransferVerifications: 1,
        }),
      }),
    );
    await page.route('**/api/admin/reports/sales**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          from: '2026-11-01',
          to: '2026-11-07',
          totalSalesCents: 45000,
          totalOrders: 18,
          averageTicketCents: 2500,
          salesByDay: [
            { date: '2026-11-01', totalCents: 45000, totalOrders: 18, averageTicketCents: 2500 },
          ],
          salesByPaymentMethod: [
            { method: 'card', totalCents: 30000, totalOrders: 12, percentage: 66.7 },
            { method: 'cash', totalCents: 15000, totalOrders: 6, percentage: 33.3 },
          ],
        }),
      }),
    );
    await page.route('**/api/admin/reports/top-products**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          from: '2026-11-01',
          to: '2026-11-07',
          products: [
            {
              productId: 'prod-1',
              productName: 'Café Americano',
              unitsSold: 25,
              totalCents: 7500,
              rankingByUnits: 1,
              rankingByRevenue: 1,
            },
          ],
        }),
      }),
    );
    await page.route('**/api/admin/reports/promotions**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          from: '2026-11-01',
          to: '2026-11-07',
          promotions: [],
        }),
      }),
    );
    await page.route('**/api/admin/audit**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          totalCount: 1,
          entries: [
            {
              id: 'aud-e2e-1',
              timestamp: '2026-11-05T12:00:00Z',
              actorId: 'admin-e2e',
              actorRole: 'admin',
              action: 'CONFIG_UPDATE',
              entityType: 'config',
              entityId: 'payments.cash.max_pending_orders',
              beforeState: { value: 2 },
              afterState: { value: 4 },
            },
          ],
        }),
      }),
    );
    await page.route('**/api/admin/config', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            configKey: 'payments.cash.max_pending_orders',
            configValue: 4,
            description: 'Límite de efectivo pendiente por cliente',
            updatedBy: 'admin-e2e',
            updatedAt: '2026-11-05T12:00:00Z',
          },
        ]),
      }),
    );
  });

  for (const { ruta, titulo } of RUTAS_ADMIN) {
    test(`${ruta} cumple WCAG 2.2 AAA sin violaciones y soporta navegación con teclado`, async ({
      page,
    }) => {
      await page.goto(ruta);
      await expect(page.getByRole('heading', { level: 1, name: titulo })).toBeVisible();

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(results.violations).toEqual([]);

      await page.keyboard.press('Tab');
      await expect(page.locator(':focus')).toHaveCount(1);
    });
  }
});
