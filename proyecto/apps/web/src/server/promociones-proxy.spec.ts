import { describe, expect, it, vi } from 'vitest';
import { proxyPromocionesAdmin } from './promociones-proxy.ts';

const API = 'http://127.0.0.1:3001';
const ID = '11111111-1111-4111-8111-111111111111';

function fetcherOk(status = 200, body: unknown = []) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async () =>
      new Response(status === 204 ? null : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', 'set-cookie': 'x=1' },
      }),
  );
}

const peticion = (metodo: string, ruta = '', body?: string, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3000/api/admin/promociones${ruta}`, {
    method: metodo,
    headers,
    ...(body ? { body } : {}),
  });

const llamar = (req: Request, segmentos: string[], fetcher: ReturnType<typeof fetcherOk>) =>
  proxyPromocionesAdmin(req, segmentos, API, fetcher as unknown as typeof fetch);

describe('promociones-proxy (puente web → administración de promociones)', () => {
  it.each([
    ['GET', [], '/api/admin/promociones'],
    ['POST', [], '/api/admin/promociones'],
    ['POST', ['simular'], '/api/admin/promociones/simular'],
    ['GET', [ID], `/api/admin/promociones/${ID}`],
    ['PUT', [ID], `/api/admin/promociones/${ID}`],
    ['POST', [ID, 'pausar'], `/api/admin/promociones/${ID}/pausar`],
    ['POST', [ID, 'reanudar'], `/api/admin/promociones/${ID}/reanudar`],
    ['POST', [ID, 'archivar'], `/api/admin/promociones/${ID}/archivar`],
  ])('reenvía %s %j a %s', async (metodo, segmentos, destino) => {
    const fetcher = fetcherOk();
    const body = metodo === 'GET' ? undefined : '{"revisionEsperada":1}';
    const res = await llamar(peticion(metodo, '', body), segmentos, fetcher);
    expect(res.status).toBe(200);
    expect(fetcher.mock.calls[0]?.[0]).toBe(`${API}${destino}`);
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe(metodo);
  });

  it('pasa solo los filtros conocidos del listado', async () => {
    const fetcher = fetcherOk();
    await llamar(peticion('GET', '?estado=pausada&etiqueta=Navidad&otro=x'), [], fetcher);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      `${API}/api/admin/promociones?estado=pausada&etiqueta=Navidad`,
    );
  });

  it.each([
    [['otra']],
    [['no-es-uuid']],
    [[ID, 'borrar']],
    [[ID, 'pausar', 'extra']],
    [['..', 'catalogo']],
    [['a/b']],
  ])('rechaza la ruta %j con 404 sin llamar a la API', async (segmentos) => {
    const fetcher = fetcherOk();
    const res = await llamar(peticion('GET'), segmentos, fetcher);
    expect(res.status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('responde 405 con Allow a un método que la ruta no admite', async () => {
    const fetcher = fetcherOk();
    const res = await llamar(peticion('DELETE'), [ID], fetcher);
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET, PUT');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reenvía cookie y CSRF, y no devuelve cabeceras de la API que no son el tipo', async () => {
    const fetcher = fetcherOk(201, { id: ID });
    const res = await llamar(
      peticion('POST', '', '{}', {
        cookie: 'sid=abc',
        'x-csrf-token': 't',
        authorization: 'no',
        'content-type': 'application/json',
      }),
      [],
      fetcher,
    );
    const enviadas = fetcher.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(enviadas).toMatchObject({ cookie: 'sid=abc', 'x-csrf-token': 't' });
    expect(enviadas['authorization']).toBeUndefined();
    expect(res.status).toBe(201);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('rechaza un cuerpo demasiado grande con 413', async () => {
    const fetcher = fetcherOk();
    const res = await llamar(peticion('POST', '', 'x'.repeat(20_001)), [], fetcher);
    expect(res.status).toBe(413);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('si la API no responde devuelve 503 con un mensaje claro', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const res = await proxyPromocionesAdmin(
      peticion('GET'),
      [],
      API,
      fetcher as unknown as typeof fetch,
    );
    expect(res.status).toBe(503);
    expect(((await res.json()) as { codigo: string }).codigo).toBe('servicio_no_disponible');
  });
});
