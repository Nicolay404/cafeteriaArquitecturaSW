// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PagoVista } from './pago-vista.tsx';
import { parsearDolaresACentavos, tonoEstadoPago } from './tipos.ts';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PagoVista — flujo de pagos del cliente (Spec #7 T030–T033)', () => {
  it('parsearDolaresACentavos convierte enteros exactos sin coma flotante', () => {
    expect(parsearDolaresACentavos('12.50')).toBe(1250);
    expect(parsearDolaresACentavos('12,5')).toBe(1250);
    expect(parsearDolaresACentavos('0.05')).toBe(5);
    expect(parsearDolaresACentavos('10')).toBe(1000);
    expect(parsearDolaresACentavos('-1')).toBeNull();
    expect(parsearDolaresACentavos('abc')).toBeNull();
    expect(parsearDolaresACentavos('1.234')).toBeNull();
    expect(tonoEstadoPago('approved')).toBe('ok');
    expect(tonoEstadoPago('rejected')).toBe('error');
    expect(tonoEstadoPago('refunded')).toBe('warning');
    expect(tonoEstadoPago('pending')).toBe('warning');
  });

  it('permite pagar con tarjeta sandbox, manejar rechazo y reintentar hasta aprobar sin campos PAN/CVV', async () => {
    let outcomeCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return new Response(JSON.stringify({ rol: 'cliente', csrf: 'csrf-c' }), { status: 200 });
        }
        if (url.endsWith(`/api/pedidos/${ORDER_ID}`)) {
          return new Response(
            JSON.stringify({
              id: ORDER_ID,
              numero: 'P-000042',
              totalCentavos: 650,
              estado: 'pendiente_pago',
            }),
            { status: 200 },
          );
        }
        if (url.endsWith(`/api/payments/order/${ORDER_ID}`)) {
          return new Response('{}', { status: 404 });
        }
        if (url.endsWith('/api/payments/intent') && init?.method === 'POST') {
          return new Response(
            JSON.stringify({
              paymentId: 'pay-card-1',
              orderId: ORDER_ID,
              customerId: 'cli-1',
              method: 'card',
              status: 'pending',
              amountCents: 650,
              currency: 'USD',
              gatewaySession: { sessionId: 'mock_sess_1', redirectUrl: 'https://sandbox.example' },
              transferDetails: null,
              createdAt: '2026-12-04T09:00:00.000Z',
            }),
            { status: 201 },
          );
        }
        if (url.endsWith('/api/payments/pay-card-1/simulate-card') && init?.method === 'POST') {
          outcomeCount += 1;
          const body = JSON.parse(String(init.body)) as { outcome: string };
          return new Response(JSON.stringify({ received: true, status: body.outcome }), {
            status: 200,
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<PagoVista orderIdInicial={ORDER_ID} />);

    // Selecciona tarjeta por defecto y continúa
    const continuar = await screen.findByRole('button', {
      name: /Continuar con Tarjeta de crédito o débito/,
    });
    fireEvent.click(continuar);

    // En pantalla sandbox: cero campos de tarjeta/CVV (PCI-DSS)
    expect(await screen.findByText(/Pasarela de tarjeta \(entorno sandbox\)/)).toBeTruthy();
    expect(screen.queryByLabelText(/CVV|número de tarjeta/i)).toBeNull();

    // Simular rechazo y luego reintentar -> aprobar
    fireEvent.click(screen.getByRole('button', { name: 'Simular rechazo de tarjeta' }));
    expect(await screen.findByRole('heading', { name: 'Pago rechazado' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar pago' }));
    fireEvent.click(
      await screen.findByRole('button', { name: /Continuar con Tarjeta de crédito o débito/ }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Confirmar pago con tarjeta (sandbox)' }),
    );

    expect(await screen.findByRole('heading', { name: 'Pago aprobado' })).toBeTruthy();
    expect(outcomeCount).toBe(2);
  });

  it('permite elegir transferencia, muestra datos bancarios, valida formato y sube comprobante con aviso LOPDP', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return new Response(JSON.stringify({ rol: 'cliente', csrf: 'csrf-c' }), { status: 200 });
        }
        if (url.endsWith(`/api/pedidos/${ORDER_ID}`)) {
          return new Response(
            JSON.stringify({
              id: ORDER_ID,
              numero: 'P-000043',
              totalCentavos: 1100,
              estado: 'pendiente_pago',
            }),
            { status: 200 },
          );
        }
        if (url.endsWith(`/api/payments/order/${ORDER_ID}`)) {
          return new Response('{}', { status: 404 });
        }
        if (url.endsWith('/api/payments/intent') && init?.method === 'POST') {
          return new Response(
            JSON.stringify({
              paymentId: 'pay-tr-1',
              orderId: ORDER_ID,
              customerId: 'cli-1',
              method: 'transfer',
              status: 'pending',
              amountCents: 1100,
              currency: 'USD',
              gatewaySession: null,
              transferDetails: {
                bankName: 'Banco Central de Prueba',
                accountType: 'Corriente',
                accountNumber: '1234567890',
                accountHolder: 'Cafetería Arquitectura S.A.',
                identification: '1790011223001',
                referenceCode: 'REF-PAYTR1',
              },
              createdAt: '2026-12-04T09:00:00.000Z',
            }),
            { status: 201 },
          );
        }
        if (url.endsWith('/api/payments/pay-tr-1/receipt') && init?.method === 'POST') {
          return new Response(
            JSON.stringify({
              receiptId: 'rec-1',
              paymentId: 'pay-tr-1',
              fileName: 'rec.pdf',
              originalName: 'comprobante.pdf',
              status: 'pending_verification',
              retentionUntil: '2027-03-04T09:00:00.000Z',
            }),
            { status: 201 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<PagoVista orderIdInicial={ORDER_ID} />);
    const radioTransfer = await screen.findByRole('radio', { name: /Transferencia bancaria/ });
    fireEvent.click(radioTransfer);
    fireEvent.click(screen.getByRole('button', { name: /Continuar con Transferencia bancaria/ }));

    expect(await screen.findByText('REF-PAYTR1')).toBeTruthy();
    expect(screen.getByText(/Aviso LOPDP/)).toBeTruthy();

    const fileInput = screen.getByLabelText(/Comprobante de transferencia/);
    // Archivo inválido rechazado antes de enviar
    const badFile = new File(['abc'], 'virus.exe', { type: 'application/octet-stream' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(screen.getByText(/Formato no admitido/)).toBeTruthy();

    // PDF válido aceptado y enviado
    const goodFile = new File(['%PDF-1.4'], 'comprobante.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comprobante' }));

    await waitFor(() => {
      expect(screen.getByText(/Comprobante recibido/)).toBeTruthy();
    });
  });

  it('permite registrar pago en efectivo en mostrador', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return new Response(JSON.stringify({ rol: 'cliente', csrf: 'csrf-c' }), { status: 200 });
        }
        if (url.endsWith('/api/payments/intent') && init?.method === 'POST') {
          return new Response(
            JSON.stringify({
              paymentId: 'pay-cash-1',
              orderId: ORDER_ID,
              customerId: 'cli-1',
              method: 'cash',
              status: 'pending',
              amountCents: 450,
              currency: 'USD',
              gatewaySession: null,
              transferDetails: null,
              createdAt: '2026-12-04T09:00:00.000Z',
            }),
            { status: 201 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<PagoVista orderIdInicial={ORDER_ID} amountCentsInicial={450} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Efectivo en mostrador/ }));
    fireEvent.click(screen.getByRole('button', { name: /Continuar con Efectivo en mostrador/ }));
    expect(await screen.findByText(/Acércate a caja para pagar/)).toBeTruthy();
  });

  it('cubre sin sesión, sin pedido activo, pago previo existente y errores de archivo/red', async () => {
    // 1. Sin sesión
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 })),
    );
    render(<PagoVista orderIdInicial={ORDER_ID} />);
    expect(await screen.findByText(/Inicia sesión para pagar tu pedido/)).toBeTruthy();
    cleanup();

    // 2. Sesión activa sin orderId
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ rol: 'cliente', csrf: 'c' }), { status: 200 }),
      ),
    );
    render(<PagoVista orderIdInicial="" />);
    expect(await screen.findByText(/Selecciona un pedido pendiente/)).toBeTruthy();
    cleanup();

    // 3. Pago por transferencia ya existente con comprobante previo
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return new Response(JSON.stringify({ rol: 'cliente', csrf: 'c' }), { status: 200 });
        }
        if (url.endsWith(`/api/payments/order/${ORDER_ID}`)) {
          return new Response(
            JSON.stringify({
              id: 'pay-prev-1',
              orderId: ORDER_ID,
              customerId: 'cli-1',
              method: 'transfer',
              status: 'pending',
              amountCents: 1300,
              currency: 'USD',
              externalReference: null,
              failureReason: null,
              createdAt: '2026-12-04T09:00:00.000Z',
              receipt: {
                id: 'rec-prev',
                paymentId: 'pay-prev-1',
                fileName: 'prev.jpg',
                originalName: 'mi-foto.jpg',
                mimeType: 'image/jpeg',
                fileSizeBytes: 5000,
                status: 'pending_verification',
                retentionUntil: '2027-03-04T09:00:00.000Z',
              },
            }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );
    render(<PagoVista orderIdInicial={ORDER_ID} />);
    expect(await screen.findByText(/mi-foto\.jpg/)).toBeTruthy();
    cleanup();

    // 4. Error de API al iniciar pago y archivo > 5 MB
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return new Response(JSON.stringify({ rol: 'cliente', csrf: 'c' }), { status: 200 });
        }
        if (url.endsWith('/api/payments/intent') && init?.method === 'POST') {
          return new Response(JSON.stringify({ message: 'Límite de efectivo excedido' }), {
            status: 422,
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );
    render(<PagoVista orderIdInicial={ORDER_ID} amountCentsInicial={900} />);
    fireEvent.click(
      await screen.findByRole('button', { name: /Continuar con Tarjeta de crédito o débito/ }),
    );
    expect(await screen.findByText('Límite de efectivo excedido')).toBeTruthy();
  });

  it('rechaza archivo de comprobante mayor a 5 MB y maneja fallo de subida', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return new Response(JSON.stringify({ rol: 'cliente', csrf: 'c' }), { status: 200 });
        }
        if (url.endsWith('/api/payments/intent') && init?.method === 'POST') {
          return new Response(
            JSON.stringify({
              paymentId: 'pay-big-1',
              orderId: ORDER_ID,
              customerId: 'cli-1',
              method: 'transfer',
              status: 'pending',
              amountCents: 800,
              currency: 'USD',
              gatewaySession: null,
              transferDetails: null,
              createdAt: '2026-12-04T09:00:00.000Z',
            }),
            { status: 201 },
          );
        }
        if (url.endsWith('/api/payments/pay-big-1/receipt') && init?.method === 'POST') {
          return new Response(JSON.stringify({ mensaje: 'Error guardando archivo' }), {
            status: 500,
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<PagoVista orderIdInicial={ORDER_ID} amountCentsInicial={800} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Transferencia bancaria/ }));
    fireEvent.click(screen.getByRole('button', { name: /Continuar con Transferencia bancaria/ }));

    const fileInput = await screen.findByLabelText(/Comprobante de transferencia/);
    const bigFile = new File(['x'], 'grande.pdf', { type: 'application/pdf' });
    Object.defineProperty(bigFile, 'size', { value: 6 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [bigFile] } });
    expect(screen.getByText(/supera el límite máximo de 5 MB/)).toBeTruthy();

    fireEvent.change(fileInput, { target: { files: [] } });
    const okFile = new File(['ok'], 'ok.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [okFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar comprobante' }));
    expect(await screen.findByText('Error guardando archivo')).toBeTruthy();
  });
});
