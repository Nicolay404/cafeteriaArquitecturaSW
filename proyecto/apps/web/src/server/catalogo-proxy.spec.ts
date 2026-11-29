import { describe, expect, it, vi } from 'vitest';
import {
  proxyCatalogoAdmin,
  proxyCatalogoPersonal,
  proxyCatalogoPublico,
} from './catalogo-proxy.ts';

const API = 'http://127.0.0.1:3001';

describe('catalogo-proxy (puente web→API)', () => {
  it('reenvía GET /api/catalogo/menu conservando query y Cache-Control, y devuelve 503 si falla la red', async () => {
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

    const failFetcher = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const res503 = await proxyCatalogoPublico(
      req,
      ['menu'],
      API,
      failFetcher as unknown as typeof fetch,
    );
    expect(res503.status).toBe(503);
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

    const traversal = await proxyCatalogoPublico(
      new Request('http://localhost:3000/api/catalogo/imagenes/..'),
      ['imagenes', '..'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(traversal.status).toBe(404);
  });

  it('reenvía rutas autenticadas de admin (JSON y binario ≤ 2 MiB) y personal, rechazando excesos y 405', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        }),
    );

    const jsonOk = await proxyCatalogoAdmin(
      new Request('http://localhost:3000/api/admin/catalogo/menus', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=abc',
          'x-csrf-token': 'tok',
          'x-forwarded-for': '203.0.113.5',
        },
        body: JSON.stringify({ nombre: 'Menú [Ensayo]' }),
      }),
      ['menus'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(jsonOk.status).toBe(201);

    const binOk = await proxyCatalogoAdmin(
      new Request('http://localhost:3000/api/admin/catalogo/imagenes', {
        method: 'POST',
        headers: { 'content-type': 'image/png', cookie: 'sid=abc', 'x-csrf-token': 'tok' },
        body: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      }),
      ['imagenes'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(binOk.status).toBe(201);

    const binBig = await proxyCatalogoAdmin(
      new Request('http://localhost:3000/api/admin/catalogo/imagenes', {
        method: 'POST',
        headers: { 'content-type': 'image/png' },
        body: new Uint8Array(2 * 1024 * 1024 + 10),
      }),
      ['imagenes'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(binBig.status).toBe(413);

    const jsonBig = await proxyCatalogoAdmin(
      new Request('http://localhost:3000/api/admin/catalogo/menus', {
        method: 'POST',
        body: 'x'.repeat(60_000),
      }),
      ['menus'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(jsonBig.status).toBe(413);

    const persOk = await proxyCatalogoPersonal(
      new Request('http://localhost:3000/api/personal/catalogo/disponibilidad'),
      ['disponibilidad'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(persOk.status).toBe(201);

    const pers405 = await proxyCatalogoPersonal(
      new Request('http://localhost:3000/api/personal/catalogo/disponibilidad', { method: 'POST' }),
      ['disponibilidad'],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(pers405.status).toBe(405);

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
