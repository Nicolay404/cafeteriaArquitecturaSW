// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColaPersonalVista } from './cola-vista.tsx';

const PEDIDO_1 = '11111111-1111-4111-8111-111111111111';
const PEDIDO_2 = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ColaPersonalVista (T019)', () => {
  it('restringe acceso a clientes y permite al personal avanzar y verificar entrega con código', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ rol: 'cliente', mfaVerificado: false }), { status: 200 }),
      ),
    );
    render(<ColaPersonalVista />);
    await waitFor(() => {
      expect(screen.getByText(/Acceso restringido al personal/)).toBeTruthy();
    });
    cleanup();

    let cola = [
      {
        id: PEDIDO_1,
        numero: 'P-000001',
        estado: 'pagado',
        estadoTexto: 'Pagado',
        version: 1,
        pagadoEn: '2026-12-02T12:00:00.000Z',
        lineas: [{ nombre: 'Espresso', cantidad: 1 }],
      },
      {
        id: PEDIDO_2,
        numero: 'P-000002',
        estado: 'listo',
        estadoTexto: 'Listo para retirar',
        version: 3,
        pagadoEn: '2026-12-02T12:01:00.000Z',
        lineas: [{ nombre: 'Latte', cantidad: 2 }],
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return new Response(
            JSON.stringify({ rol: 'personal', mfaVerificado: true, csrf: 'csrf-p' }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/personal/pedidos')) {
          return new Response(JSON.stringify({ pedidos: cola }), { status: 200 });
        }
        if (url.endsWith(`/api/personal/pedidos/${PEDIDO_1}/estado`) && init?.method === 'POST') {
          cola = cola.map((p) =>
            p.id === PEDIDO_1
              ? { ...p, estado: 'en_preparacion', estadoTexto: 'En preparación', version: 2 }
              : p,
          );
          return new Response(JSON.stringify(cola[0]), { status: 200 });
        }
        if (url.endsWith(`/api/personal/pedidos/${PEDIDO_2}/entregar`) && init?.method === 'POST') {
          cola = cola.filter((p) => p.id !== PEDIDO_2);
          return new Response(
            JSON.stringify({
              id: PEDIDO_2,
              numero: 'P-000002',
              estado: 'entregado',
              estadoTexto: 'Entregado',
              version: 4,
              pagadoEn: '2026-12-02T12:01:00.000Z',
              lineas: [{ nombre: 'Latte', cantidad: 2 }],
            }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<ColaPersonalVista />);
    await waitFor(() => {
      expect(screen.getByText(/Pedido P-000001/)).toBeTruthy();
      expect(screen.getByText(/Pedido P-000002/)).toBeTruthy();
    });

    // Avanzar P-000001 con una sola acción.
    fireEvent.click(
      screen.getByRole('button', { name: /Iniciar preparación del pedido P-000001/ }),
    );
    await waitFor(() => {
      expect(
        screen.getAllByText(/Pedido P-000001 actualizado a En preparación/).length,
      ).toBeGreaterThan(0);
    });

    // Verificar código de retiro para P-000002 en diálogo nativo.
    fireEvent.click(
      screen.getByRole('button', { name: /Verificar retiro y entregar pedido P-000002/ }),
    );
    const inputCodigo = screen.getByLabelText(/Código de retiro/);
    fireEvent.change(inputCodigo, { target: { value: 'ACDE34' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar entrega' }));

    await waitFor(() => {
      expect(screen.getByText(/Pedido P-000002 verificado y marcado como entregado/)).toBeTruthy();
    });
  });
});
