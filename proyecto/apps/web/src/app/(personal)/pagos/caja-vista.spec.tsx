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

function makeOpPayment(overrides: Record<string, unknown>) {
  return {
    id: 'pay-1',
    orderId: 'ord-1',
    customerId: 'cli-1',
    method: 'cash',
    status: 'pending',
    amountCents: 750,
    currency: 'USD',
    externalReference: null,
    failureReason: null,
    createdAt: '2026-12-04T09:00:00.000Z',
    receipt: null,
    ...overrides,
  };
}

function mockCajaFetch(
  sesion: Record<string, unknown>,
  handlers: (url: string, init?: RequestInit) => Response | null,
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/auth/sesion')) return Response.json(sesion);
      return handlers(url, init) ?? new Response('{}', { status: 404 });
    }),
  );
}

describe('CajaPagosVista — vista operativa de caja (Spec #7 T034)', () => {
  it('restringe acceso a clientes y permite al personal cobrar en efectivo y verificar transferencias', async () => {
    mockCajaFetch({ rol: 'cliente', mfaVerificado: false }, () => null);
    render(<CajaPagosVista />);
    expect(await screen.findByText(/Acceso restringido al personal/)).toBeTruthy();
    cleanup();

    let pendientes = [
      makeOpPayment({ id: 'pay-cash-1', orderId: 'ord-cash-1', method: 'cash', amountCents: 750 }),
      makeOpPayment({
        id: 'pay-tr-1',
        orderId: 'ord-tr-1',
        customerId: 'cli-2',
        method: 'transfer',
        amountCents: 1200,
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
      }),
    ];

    mockCajaFetch({ rol: 'personal', mfaVerificado: true, csrf: 'csrf-p' }, (url, init) => {
      if (url.endsWith('/api/payments/pending')) return Response.json({ payments: pendientes });
      if (url.endsWith('/api/payments/pay-cash-1/collect-cash') && init?.method === 'POST') {
        pendientes = pendientes.filter((p) => p.id !== 'pay-cash-1');
        return Response.json({ changeCents: 250 });
      }
      if (url.endsWith('/api/payments/pay-tr-1/verify-transfer') && init?.method === 'POST') {
        pendientes = pendientes.filter((p) => p.id !== 'pay-tr-1');
        return Response.json({ paymentStatus: 'rejected' });
      }
      return null;
    });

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

    fireEvent.click(
      screen.getByRole('button', { name: /Rechazar transferencia del pedido ord-tr-1/ }),
    );
    fireEvent.change(screen.getByLabelText(/Motivo del rechazo/), {
      target: { value: 'Comprobante borroso' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar rechazo' }));

    await waitFor(() => {
      expect(
        screen.getAllByText(/Transferencia rechazada para el pedido ord-tr-1/).length,
      ).toBeGreaterThan(0);
    });
  });

  it('cubre aprobación de transferencia, monto insuficiente, motivo corto y errores de servidor/red', async () => {
    const pagosMock = [
      makeOpPayment({ id: 'pay-c2', orderId: 'ord-c2', method: 'cash', amountCents: 1000 }),
      makeOpPayment({
        id: 'pay-t2',
        orderId: 'ord-t2',
        customerId: 'cli-2',
        method: 'transfer',
        amountCents: 1500,
      }),
    ];
    let failNext = true;

    mockCajaFetch({ rol: 'admin', mfaVerificado: true, csrf: 'csrf-a' }, (url, init) => {
      if (url.endsWith('/api/payments/pending')) return Response.json({ payments: pagosMock });
      if (url.endsWith('/api/payments/pay-c2/collect-cash') && init?.method === 'POST') {
        return Response.json({ message: 'Caja cerrada' }, { status: 400 });
      }
      if (url.endsWith('/api/payments/pay-t2/verify-transfer') && init?.method === 'POST') {
        if (failNext) {
          failNext = false;
          return Response.json({ mensaje: 'Fallo al verificar' }, { status: 500 });
        }
        return Response.json({ paymentStatus: 'approved' });
      }
      return null;
    });

    render(<CajaPagosVista />);
    const input = await screen.findByLabelText(/Monto recibido en USD para pedido ord-c2/);

    fireEvent.change(input, { target: { value: '5.00' } });
    fireEvent.click(
      screen.getByRole('button', { name: /Registrar cobro en efectivo del pedido ord-c2/ }),
    );
    expect(await screen.findByText(/Ingresa un monto recibido válido igual o mayor/)).toBeTruthy();

    fireEvent.change(input, { target: { value: '12.00' } });
    fireEvent.click(
      screen.getByRole('button', { name: /Registrar cobro en efectivo del pedido ord-c2/ }),
    );
    expect(await screen.findByText('Caja cerrada')).toBeTruthy();

    expect(screen.getByText(/Aún sin comprobante adjunto/)).toBeTruthy();
    const btnAprobar = screen.getByRole('button', {
      name: /Aprobar transferencia del pedido ord-t2/,
    });
    fireEvent.click(btnAprobar);
    expect(await screen.findByText('Fallo al verificar')).toBeTruthy();

    fireEvent.click(btnAprobar);
    expect(
      (await screen.findAllByText(/Transferencia aprobada para el pedido ord-t2/)).length,
    ).toBeGreaterThan(0);

    fireEvent.click(
      screen.getByRole('button', { name: /Rechazar transferencia del pedido ord-t2/ }),
    );
    fireEvent.change(screen.getByLabelText(/Motivo del rechazo/), { target: { value: 'no' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar rechazo' }));
    expect(await screen.findByText(/al menos 3 caracteres/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  });

  it('maneja fallo HTTP al consultar pendientes y listas vacías', async () => {
    mockCajaFetch({ rol: 'personal', mfaVerificado: true, csrf: 'c' }, () =>
      Response.json({ mensaje: 'Servicio saturado' }, { status: 503 }),
    );
    render(<CajaPagosVista />);
    expect(await screen.findByText('Servicio saturado')).toBeTruthy();
    expect(screen.getByText(/No hay cobros en efectivo pendientes/)).toBeTruthy();
    expect(screen.getByText(/No hay transferencias pendientes/)).toBeTruthy();
  });
});
