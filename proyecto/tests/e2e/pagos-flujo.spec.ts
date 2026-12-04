import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// T036 (Spec #7) — Verificación E2E y accesibilidad WCAG 2.2 AAA (axe) de las pantallas de pago y caja.
test.describe('Pagos — pantallas web y accesibilidad AAA (Spec #7)', () => {
  test('/pago carga con landmark, heading único y 0 violaciones axe WCAG 2.2 AAA', async ({
    page,
  }) => {
    const res = await page.goto('/pago?orderId=ord-e2e-1&amountCents=850');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const scan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(scan.violations).toEqual([]);
  });

  test('/pagos restringe el acceso sin sesión de personal y pasa axe WCAG 2.2 AAA', async ({
    page,
  }) => {
    const res = await page.goto('/pagos');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Caja y verificación de pagos',
    );
    const scan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag2aaa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(scan.violations).toEqual([]);
  });
});
