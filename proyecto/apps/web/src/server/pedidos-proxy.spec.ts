import { describe, expect, it, vi } from 'vitest';
import { proxyPedidosCliente, proxyPedidosPersonal } from './pedidos-proxy.ts';

const API = 'http://api.local:3001';
const UUID = '11111111-1111-4111-8111-111111111111';

describe('pedidos-proxy (same-origin)', () => {
  it('reenvía confirmación con Idempotency-Key y CSRF y rechaza rutas o métodos no permitidos', async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ id: UUID, numero: 'P-000001' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        }),
    );

    const req = new Request('http://web.local/api/pedidos', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': UUID,
        'x-csrf-token': 'tok-1',
        cookie: 'sid=abc',
      },
      body: '{}',
    });

    const res = await proxyPedidosCliente(req, [], API, fetcher);
    expect(res.status).toBe(201);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [, init] = fetcher.mock.calls[0]!;
    expect((init?.headers as Record<string, string>)['idempotency-key']).toBe(UUID);
    expect((init?.headers as Record<string, string>)['x-csrf-token']).toBe('tok-1');

    // Traversal o ruta desconocida -> 404
    const trav = await proxyPedidosCliente(
      new Request('http://web.local/api/pedidos/..'),
      ['..'],
      API,
      fetcher,
    );
    expect(trav.status).toBe(404);

    // Método no permitido -> 405
    const del = await proxyPedidosCliente(
      new Request(`http://web.local/api/pedidos/${UUID}`, { method: 'DELETE' }),
      [UUID],
      API,
      fetcher,
    );
    expect(del.status).toBe(405);
  });

  it('reenvía SSE sin búfer, maneja 413 y degrada a 503 ante caída de red', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: pedido\ndata: {}\n\n'));
        controller.close();
      },
    });
    const sseFetcher = vi.fn(
      async () =>
        new Response(stream, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        }),
    );

    const sseRes = await proxyPedidosPersonal(
      new Request('http://web.local/api/personal/pedidos/eventos'),
      ['eventos'],
      API,
      sseFetcher,
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

    const grande = await proxyPedidosPersonal(
      new Request(`http://web.local/api/personal/pedidos/${UUID}/estado`, {
        method: 'POST',
        body: 'x'.repeat(25_000),
      }),
      [UUID, 'estado'],
      API,
      sseFetcher,
    );
    expect(grande.status).toBe(413);

    const caido = await proxyPedidosPersonal(
      new Request('http://web.local/api/personal/pedidos'),
      [],
      API,
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    expect(caido.status).toBe(503);
  });
});
