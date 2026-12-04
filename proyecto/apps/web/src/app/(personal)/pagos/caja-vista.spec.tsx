// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CajaPagosVista } from './caja-vista.tsx';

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

describe('CajaPagosVista — vista operativa de caja (Spec #7 T034)', () => {
  it('restringe acceso a clientes y permite al personal cobrar en efectivo y verificar transferencias', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ rol: 'cliente', mfaVerificado: false }), { status: 200 }),
      ),
    );
    render(<CajaPagosVista />);
    expect(await screen.findByText(/Acceso restringido al personal/)).toBeTruthy();
    cleanup();

    let pendientes = [
      {
        id: 'pay-cash-1',
        orderId: 'ord-cash-1',
        customerId: 'cli-1',
        method: 'cash',
        status: 'pending',
        amountCents: 750,
        currency: 'USD',
        externalReference: null,
        failureReason: null,
        createdAt: '2026-12-04T09:00:00.000Z',
        receipt: null,
      },
      {
        id: 'pay-tr-1',
        orderId: 'ord-tr-1',
        customerId: 'cli-2',
        method: 'transfer',
        status: 'pending',
        amountCents: 1200,
        currency: 'USD',
        externalReference: null,
        failureReason: null,
        createdAt: '2026-12-04T09:01:00.000Z',
        receipt: {
          id: 'rec-1',
          paymentId: 'pay-tr-1',
          fileName: 'rec.pdf',
          originalName: 'transferencia.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 12345,
          status: 'pending_verification',
          retentionUntil: '2027-03-04T09:00:00.000Z',
        },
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
        if (url.endsWith('/api/payments/pending')) {
          return new Response(JSON.stringify({ payments: pendientes }), { status: 200 });
        }
        if (url.endsWith('/api/payments/pay-cash-1/collect-cash') && init?.method === 'POST') {
          pendientes = pendientes.filter((p) => p.id !== 'pay-cash-1');
          return new Response(JSON.stringify({ changeCents: 250 }), { status: 200 });
        }
        if (url.endsWith('/api/payments/pay-tr-1/verify-transfer') && init?.method === 'POST') {
          pendientes = pendientes.filter((p) => p.id !== 'pay-tr-1');
          return new Response(JSON.stringify({ paymentStatus: 'rejected' }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<CajaPagosVista />);
    const inputEfectivo = await screen.findByLabelText(
      /Monto recibido en USD para pedido ord-cash-1/,
    );
    fireEvent.change(inputEfectivo, { target: { value: '10.00' } });
    expect(screen.getByText(/Cambio calculado:/)).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: /Registrar cobro en efectivo del pedido ord-cash-1/ }),
    );
    await waitFor(() => {
      expect(screen.getAllByText(/Cobro en efectivo registrado/).length).toBeGreaterThan(0);
    });

    // Rechazar transferencia en diálogo nativo con motivo obligatorio
    fireEvent.click(
      screen.getByRole('button', { name: /Rechazar transferencia del pedido ord-tr-1/ }),
    );
    const inputMotivo = screen.getByLabelText(/Motivo del rechazo/);
    fireEvent.change(inputMotivo, { target: { value: 'Comprobante borroso' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar rechazo' }));

    await waitFor(() => {
      expect(
        screen.getAllByText(/Transferencia rechazada para el pedido ord-tr-1/).length,
      ).toBeGreaterThan(0);
    });
  });
});
