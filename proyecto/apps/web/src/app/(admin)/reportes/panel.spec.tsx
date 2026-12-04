// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelReportes } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SESION_ADMIN = {
  rol: 'admin',
  nombre: 'Sofía',
  mfaConfigurado: true,
  mfaVerificado: true,
  csrf: 'csrf-admin',
};

function stubFetchReportes() {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/api/auth/sesion')) {
        return Response.json(SESION_ADMIN);
      }
      if (url.includes('/api/admin/overview')) {
        return Response.json({
          todaySalesCents: 18500,
          todayOrdersDelivered: 12,
          ordersInProgress: 3,
          pendingTransferVerifications: 1,
        });
      }
      if (url.includes('/api/admin/reports/sales')) {
        return Response.json({
          from: '2026-11-01',
          to: '2026-11-07',
          totalSalesCents: 64000,
          totalOrders: 32,
          averageTicketCents: 2000,
          salesByDay: [
            { date: '2026-11-01', totalCents: 64000, totalOrders: 32, averageTicketCents: 2000 },
          ],
          salesByPaymentMethod: [
            { method: 'card', totalCents: 40000, totalOrders: 20, percentage: 62.5 },
            { method: 'cash', totalCents: 24000, totalOrders: 12, percentage: 37.5 },
          ],
        });
      }
      if (url.includes('/api/admin/reports/top-products')) {
        return Response.json({
          from: '2026-11-01',
          to: '2026-11-07',
          products: [
            {
              productId: 'p1',
              productName: 'Café Latte',
              unitsSold: 42,
              totalCents: 16800,
              rankingByUnits: 1,
              rankingByRevenue: 1,
            },
          ],
        });
      }
      if (url.includes('/api/admin/reports/promotions')) {
        return Response.json({
          from: '2026-11-01',
          to: '2026-11-07',
          promotions: [
            {
              promotionId: 'promo-nav',
              promotionName: 'Especial Navidad',
              holidayName: 'Navidad',
              timesUsed: 8,
              totalDiscountCents: 1600,
              associatedSalesCents: 12000,
            },
          ],
        });
      }
      if (url.includes('/api/admin/reports/export')) {
        return new Response('Fecha,Pedidos,Total\n2026-11-01,32,640.00\n', {
          status: 200,
          headers: { 'content-type': 'text/csv; charset=utf-8' },
        });
      }
      return new Response('{}', { status: 404 });
    }),
  );
  return calls;
}

describe('PanelReportes (T028)', () => {
  it('muestra resumen diario, ventas por día, método de pago, productos top y promociones', async () => {
    stubFetchReportes();
    render(<PanelReportes />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Reportes y ventas' }),
    ).toBeTruthy();
    expect(screen.getByText('$185.00')).toBeTruthy();
    expect(screen.getAllByText('$640.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('$20.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Café Latte')).toBeTruthy();
    expect(screen.getByText('Especial Navidad')).toBeTruthy();
    expect(screen.getByText('62.5%')).toBeTruthy();
  });

  it('aplica filtros y descarga CSV desde el proxy /api/admin/reports/export', async () => {
    const calls = stubFetchReportes();
    const createUrl = vi.fn(() => 'blob:reporte-csv');
    const revokeUrl = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }),
    );
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const user = userEvent.setup();
    render(<PanelReportes />);
    await screen.findByRole('heading', { level: 1, name: 'Reportes y ventas' });

    await user.selectOptions(screen.getByLabelText('Forma de pago'), 'card');
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    await waitFor(() =>
      expect(
        calls.some(
          (u) => u.includes('/api/admin/reports/sales') && u.includes('paymentMethod=card'),
        ),
      ).toBe(true),
    );

    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    await waitFor(() =>
      expect(
        calls.some((u) => u.includes('/api/admin/reports/export') && u.includes('format=csv')),
      ).toBe(true),
    );
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();
  });

  it('bloquea acceso a personal (403) y guía a MFA cuando falta segundo factor', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return Response.json({ ...SESION_ADMIN, mfaVerificado: false });
        }
        return Response.json(
          { codigo: 'mfa_requerido', mensaje: 'Verifica tu segundo factor.' },
          { status: 403 },
        );
      }),
    );
    render(<PanelReportes />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Acceso no permitido' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Verificar segundo factor' }).getAttribute('href'),
    ).toBe('/mfa/verificar');
  });

  it('valida rango invertido, maneja fallo de exportación CSV y tablas vacías', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) return Response.json(SESION_ADMIN);
        if (url.includes('/api/admin/overview')) {
          return Response.json({
            todaySalesCents: 0,
            todayOrdersDelivered: 0,
            ordersInProgress: 0,
            pendingTransferVerifications: 0,
          });
        }
        if (url.includes('/api/admin/reports/sales')) {
          return Response.json({
            from: '2026-11-01',
            to: '2026-11-07',
            totalSalesCents: 0,
            totalOrders: 0,
            averageTicketCents: 0,
            salesByDay: [],
            salesByPaymentMethod: [],
          });
        }
        if (url.includes('/api/admin/reports/top-products')) {
          return Response.json({ from: '2026-11-01', to: '2026-11-07', products: [] });
        }
        if (url.includes('/api/admin/reports/promotions')) {
          return Response.json({ from: '2026-11-01', to: '2026-11-07', promotions: [] });
        }
        if (url.includes('/api/admin/reports/export')) {
          return new Response('error', { status: 500 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const user = userEvent.setup();
    render(<PanelReportes />);
    await screen.findByText(/No hay ventas entregadas/i);
    expect(screen.getByText(/Sin movimientos por método de pago/i)).toBeTruthy();
    expect(screen.getByText(/Todavía no hay productos vendidos/i)).toBeTruthy();
    expect(screen.getByText(/No se aplicaron promociones/i)).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Datos a exportar (CSV)'), 'promotions');
    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(await screen.findByText(/No pudimos generar el archivo CSV/i)).toBeTruthy();

    const desde = screen.getByLabelText('Fecha desde');
    const hasta = screen.getByLabelText('Fecha hasta');
    await user.clear(desde);
    await user.type(desde, '2026-11-10');
    await user.clear(hasta);
    await user.type(hasta, '2026-11-01');
    await user.click(screen.getByRole('button', { name: 'Aplicar filtros' }));
    expect(await screen.findByText(/no puede ser posterior/i)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(await screen.findByText(/Corrige el rango de fechas/i)).toBeTruthy();
  });

  it('muestra error genérico cuando el servidor devuelve 500', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        if (String(input).endsWith('/api/auth/sesion')) return Response.json(SESION_ADMIN);
        return Response.json({ codigo: 'error', mensaje: 'Fallo temporal.' }, { status: 500 });
      }),
    );
    render(<PanelReportes />);
    expect(await screen.findByText('Fallo temporal.')).toBeTruthy();
  });
});
