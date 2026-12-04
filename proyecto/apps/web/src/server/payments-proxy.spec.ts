import { describe, expect, it, vi } from 'vitest';
import { proxyPayments } from './payments-proxy.ts';

const API = 'http://api.local:3001';

describe('payments-proxy (Spec #7 T029)', () => {
  it('reenvía cookie, CSRF e Idempotency-Key a POST /api/payments/intent y bloquea rutas inválidas', async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ paymentId: 'pay-1', status: 'pending' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        }),
    );

    const res = await proxyPayments(
      new Request('http://web.local/api/payments/intent', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=abc',
          'x-csrf-token': 'csrf-1',
          'idempotency-key': 'idem-1',
        },
        body: JSON.stringify({ orderId: 'ord-1', method: 'cash', amountCents: 500 }),
      }),
      ['intent'],
      API,
      fetcher,
    );
    expect(res.status).toBe(201);
    const [, init] = fetcher.mock.calls[0]!;
    const h = init?.headers as Record<string, string>;
    expect(h['cookie']).toBe('sid=abc');
    expect(h['x-csrf-token']).toBe('csrf-1');
    expect(h['idempotency-key']).toBe('idem-1');

    // Traversal y ruta fuera de lista blanca -> 404
    expect(
      (await proxyPayments(new Request('http://web.local/api/payments/..'), ['..'], API, fetcher))
        .status,
    ).toBe(404);
    expect(
      (
        await proxyPayments(
          new Request('http://web.local/api/payments/webhook', { method: 'POST' }),
          ['webhook'],
          API,
          fetcher,
        )
      ).status,
    ).toBe(404);

    // Método incorrecto -> 405
    expect(
      (
        await proxyPayments(
          new Request('http://web.local/api/payments/pending', { method: 'POST' }),
          ['pending'],
          API,
          fetcher,
        )
      ).status,
    ).toBe(405);
  });

  it('rechaza cargas excesivas (413) y degrada a 503 si la API no responde', async () => {
    const grande = await proxyPayments(
      new Request('http://web.local/api/payments/intent', {
        method: 'POST',
        body: 'x'.repeat(35_000),
      }),
      ['intent'],
      API,
      vi.fn<typeof fetch>(),
    );
    expect(grande.status).toBe(413);

    const caido = await proxyPayments(
      new Request('http://web.local/api/payments/pending'),
      ['pending'],
      API,
      vi.fn<typeof fetch>(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    expect(caido.status).toBe(503);
  });
});
