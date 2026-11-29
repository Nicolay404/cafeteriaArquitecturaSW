import { describe, expect, it, vi } from 'vitest';
import {
  proxyCatalogoAdmin,
  proxyCatalogoPersonal,
  proxyCatalogoPublico,
} from './catalogo-proxy.ts';

const API = 'http://127.0.0.1:3001';

describe('catalogo-proxy (puente web→API)', () => {
  it('reenvía GET /api/catalogo/menu conservando query y Cache-Control', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ categorias: [] }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'cache-control': 'public, max-age=5, stale-while-revalidate=5',
          },
        }),
    );
    const req = new Request('http://localhost:3000/api/catalogo/menu?excluirAlergenos=leche');
    const res = await proxyCatalogoPublico(req, ['menu'], API, fetcher as unknown as typeof fetch);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=5, stale-while-revalidate=5');
    expect(fetcher).toHaveBeenCalledWith(
      'http://127.0.0.1:3001/api/catalogo/menu?excluirAlergenos=leche',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('reenvía imágenes válidas con cabeceras de seguridad y bloquea nombres sospechosos', async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const fetcher = vi.fn(
      async () =>
        new Response(bytes, {
          status: 200,
          headers: {
            'content-type': 'image/png',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'",
            'cache-control': 'public, max-age=31536000, immutable',
          },
        }),
    );
    const ok = await proxyCatalogoPublico(
      new Request(
        'http://localhost:3000/api/catalogo/imagenes/11111111-1111-4111-8111-111111111111.png',
      ),
      ['imagenes', '11111111-1111-4111-8111-111111111111.png'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');

    const bad = await proxyCatalogoPublico(
      new Request('http://localhost:3000/api/catalogo/imagenes/otro.svg'),
      ['imagenes', 'otro.svg'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(bad.status).toBe(404);
  });

  it('rechaza métodos no permitidos y rutas desconocidas en admin y personal', async () => {
    const fetcher = vi.fn();
    const res405 = await proxyCatalogoPublico(
      new Request('http://localhost:3000/api/catalogo/menu', { method: 'POST' }),
      ['menu'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(res405.status).toBe(405);

    const res404Admin = await proxyCatalogoAdmin(
      new Request('http://localhost:3000/api/admin/catalogo/secreto'),
      ['secreto'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(res404Admin.status).toBe(404);

    const res404Personal = await proxyCatalogoPersonal(
      new Request('http://localhost:3000/api/personal/catalogo/menus', { method: 'POST' }),
      ['menus'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(res404Personal.status).toBe(404);
  });
});
