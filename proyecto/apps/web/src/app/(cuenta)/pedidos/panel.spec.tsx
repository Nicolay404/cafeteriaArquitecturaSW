// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../../test/api-mock.ts';
import { PanelPedidos } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PanelPedidos', () => {
  it('explica el estado vacío cuando no hay pedidos', async () => {
    mockApi({ '/api/clientes/yo/pedidos': { body: { pedidos: [] } } });
    render(<PanelPedidos />);
    expect(await screen.findByText('Todavía no tienes pedidos')).toBeTruthy();
  });

  it('muestra los pedidos con total formateado y estado legible', async () => {
    mockApi({
      '/api/clientes/yo/pedidos': {
        body: {
          pedidos: [
            {
              id: 'p1',
              fecha: '2026-11-28T15:30:00.000Z',
              totalCentavos: 1250,
              estado: 'entregado',
            },
            {
              id: 'p2',
              fecha: '2026-11-27T10:00:00.000Z',
              totalCentavos: 475,
              estado: 'en_preparacion',
            },
          ],
        },
      },
    });
    render(<PanelPedidos />);
    expect(await screen.findByText(/12[.,]50/)).toBeTruthy();
    expect(screen.getByText('Entregado')).toBeTruthy();
    expect(screen.getByText('En preparación')).toBeTruthy();
  });

  it('maneja 403 rol_no_permitido y 401 no_autenticado', async () => {
    mockApi({
      '/api/clientes/yo/pedidos': {
        status: 403,
        body: { codigo: 'rol_no_permitido', mensaje: 'Solo clientes.' },
      },
    });
    render(<PanelPedidos />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Acceso no permitido' }),
    ).toBeTruthy();

    cleanup();
    mockApi({
      '/api/clientes/yo/pedidos': {
        status: 401,
        body: { codigo: 'no_autenticado', mensaje: 'Sin sesión.' },
      },
    });
    render(<PanelPedidos />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Inicia sesión para ver tus pedidos' }),
    ).toBeTruthy();
  });

  it('T035: muestra estado del pago y enlace Pagar para pedidos pendientes sin pago aprobado', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/clientes/yo/pedidos')) {
          return Response.json({
            pedidos: [
              {
                id: 'ped-pend',
                fecha: '2026-12-01T10:00:00.000Z',
                totalCentavos: 950,
                estado: 'pendiente',
              },
              {
                id: 'ped-ok',
                fecha: '2026-12-01T11:00:00.000Z',
                totalCentavos: 1200,
                estado: 'entregado',
              },
            ],
          });
        }
        if (url.endsWith('/api/payments/order/ped-pend')) {
          return Response.json({ status: 'pending', method: 'transfer' });
        }
        if (url.endsWith('/api/payments/order/ped-ok')) {
          return Response.json({ status: 'approved', method: 'card' });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<PanelPedidos />);
    const pagarLink = await screen.findByRole('link', { name: 'Pagar' });
    expect(pagarLink.getAttribute('href')).toBe('/pago?orderId=ped-pend&amountCents=950');
    expect(await screen.findByText('Aprobado')).toBeTruthy();
  });
});
