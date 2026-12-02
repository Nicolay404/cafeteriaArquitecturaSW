import { describe, expect, it, vi } from 'vitest';
import { proxyCarrito } from './carrito-proxy.ts';

const API = 'http://127.0.0.1:3001';
const PRODUCTO = '11111111-1111-4111-8111-111111111111';

function fetcherOk(
  status = 200,
  body: unknown = { lineas: [] },
  headers: Record<string, string> = {},
) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () =>
      new Response(status === 204 ? null : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...headers },
      }),
  );
}

const peticion = (metodo: string, ruta = '', body?: string, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3000/api/carrito${ruta ? `/${ruta}` : ''}`, {
    method: metodo,
    headers,
    ...(body ? { body } : {}),
  });

describe('carrito-proxy (puente web → API del carrito)', () => {
  it.each([
    ['GET', [], '/api/carrito'],
    ['DELETE', [], '/api/carrito'],
    ['POST', ['lineas'], '/api/carrito/lineas'],
    ['PUT', ['lineas', PRODUCTO], `/api/carrito/lineas/${PRODUCTO}`],
    ['DELETE', ['lineas', PRODUCTO], `/api/carrito/lineas/${PRODUCTO}`],
    ['POST', ['deshacer'], '/api/carrito/deshacer'],
    ['PUT', ['cupon'], '/api/carrito/cupon'],
    ['DELETE', ['cupon'], '/api/carrito/cupon'],
  ])('reenvía %s %j a %s', async (metodo, segmentos, destino) => {
    const fetcher = fetcherOk();
    const body = metodo === 'GET' || metodo === 'DELETE' ? undefined : '{"cantidad":1}';
    const res = await proxyCarrito(
      peticion(metodo, segmentos.join('/'), body),
      segmentos,
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(res.status).toBe(200);
    expect(fetcher.mock.calls[0]?.[0]).toBe(`${API}${destino}`);
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe(metodo);
  });

  it.each([
    [['otra']],
    [['lineas', 'no-es-uuid']],
    [['lineas', PRODUCTO, 'extra']],
    [['..', 'admin']],
    [['lineas%2F..']],
    [['a/b']],
  ])('rechaza la ruta %j con 404 sin llamar a la API', async (segmentos) => {
    const fetcher = fetcherOk();
    const res = await proxyCarrito(
      peticion('GET'),
      segmentos,
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(res.status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('un método no permitido responde 405 con Allow', async () => {
    const fetcher = fetcherOk();
    const res = await proxyCarrito(
      peticion('PATCH', 'lineas'),
      ['lineas'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('solo pasan la cookie, el CSRF, el tipo de contenido, el agente y la IP', async () => {
    const fetcher = fetcherOk();
    await proxyCarrito(
      peticion('POST', 'lineas', '{}', {
        cookie: 'sid=abc',
        'x-csrf-token': 'tok',
        'content-type': 'application/json',
        authorization: 'Bearer robado',
        'x-forwarded-for': '203.0.113.7, 10.0.0.1',
      }),
      ['lineas'],
      API,
      fetcher as unknown as typeof fetch,
    );
    const headers = fetcher.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers).toEqual({
      cookie: 'sid=abc',
      'x-csrf-token': 'tok',
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.7',
    });
    expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe('error');
  });

  it('devuelve el estado y Retry-After de la API, sin caché', async () => {
    const fetcher = fetcherOk(
      429,
      { codigo: 'demasiados_intentos_cupon', mensaje: 'Espera.' },
      { 'retry-after': '900', 'set-cookie': 'x=1' },
    );
    const res = await proxyCarrito(
      peticion('PUT', 'cupon', '{"codigo":"X"}'),
      ['cupon'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('900');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await res.json()).toEqual({ codigo: 'demasiados_intentos_cupon', mensaje: 'Espera.' });
  });

  it('un cuerpo demasiado grande se rechaza con 413', async () => {
    const fetcher = fetcherOk();
    const res = await proxyCarrito(
      peticion('POST', 'lineas', 'x'.repeat(10_001)),
      ['lineas'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(res.status).toBe(413);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('si la API no responde, 503 con un mensaje que dice qué hacer', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const res = await proxyCarrito(peticion('GET'), [], API, fetcher as unknown as typeof fetch);
    expect(res.status).toBe(503);
    expect(((await res.json()) as { mensaje: string }).mensaje).toMatch(/Inténtalo de nuevo/);
  });

  it('un 204 se devuelve sin cuerpo', async () => {
    const res = await proxyCarrito(
      peticion('GET'),
      [],
      API,
      fetcherOk(204) as unknown as typeof fetch,
    );
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
  });
});
