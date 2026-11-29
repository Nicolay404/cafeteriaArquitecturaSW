import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../server/config.ts', () => ({
  readWebConfig: () => ({ apiBaseUrl: 'http://api.interna:3001' }),
}));

import { GET, POST } from './route.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

const context = (...ruta: string[]) => ({ params: Promise.resolve({ ruta }) });

describe('ruta /api/admin/[...ruta]', () => {
  it.each([
    ['GET', GET],
    ['POST', POST],
  ] as const)('%s de personal reenvía a la API configurada', async (method, handler) => {
    const fetcher = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetcher);
    const response = await handler(
      new Request('http://web/api/admin/personal', {
        method,
        ...(method === 'GET' ? {} : { body: '{}' }),
      }),
      context('personal'),
    );
    expect(response.status).toBe(200);
    expect(fetcher.mock.calls[0]).toEqual([
      'http://api.interna:3001/api/admin/personal',
      expect.objectContaining({ method }),
    ]);
  });

  it('una ruta fuera de la lista responde 404 sin tocar la API', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const response = await GET(new Request('http://web/api/admin/otra'), context('otra'));
    expect(response.status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
