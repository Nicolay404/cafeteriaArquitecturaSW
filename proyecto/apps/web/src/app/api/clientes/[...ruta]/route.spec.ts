import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../server/config.ts', () => ({
  readWebConfig: () => ({ apiBaseUrl: 'http://api.interna:3001' }),
}));

import { DELETE, GET, PATCH, POST, PUT } from './route.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

const context = (...ruta: string[]) => ({ params: Promise.resolve({ ruta }) });

describe('ruta /api/clientes/[...ruta]', () => {
  it.each([
    ['GET', GET, ['yo']],
    ['PATCH', PATCH, ['yo']],
    ['DELETE', DELETE, ['yo']],
    ['POST', POST, ['yo', 'correo']],
    ['PUT', PUT, ['yo', 'consentimientos', 'marketing']],
  ] as const)('%s reenvía a la API configurada', async (method, handler, ruta) => {
    const fetcher = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetcher);
    const path = ruta.join('/');
    const response = await handler(
      new Request(`http://web/api/clientes/${path}`, {
        method,
        ...(method === 'GET' ? {} : { body: '{}' }),
      }),
      context(...ruta),
    );
    expect(response.status).toBe(200);
    expect(fetcher.mock.calls[0]).toEqual([
      `http://api.interna:3001/api/clientes/${path}`,
      expect.objectContaining({ method }),
    ]);
  });

  it('una ruta fuera de la lista responde 404 sin tocar la API', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const response = await GET(new Request('http://web/api/clientes/otra'), context('otra'));
    expect(response.status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
