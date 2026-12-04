import { describe, expect, it } from 'vitest';
import { proxyAdmin, proxyAuth, proxyCustomer } from './auth-proxy.ts';

// Puente web → API de identidad: lista cerrada de rutas, destino fijo y cookies intactas.
const API = 'http://api.interna:3001';
interface Call {
  url: string;
  init: RequestInit;
}

const upstream = (response: Response, calls: Call[] = []): typeof fetch =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return response;
  }) as typeof fetch;

const post = (body = '{"a":1}', headers: Record<string, string> = {}) =>
  new Request('http://web/api/auth/x', { method: 'POST', body, headers });

describe('proxyAuth', () => {
  it('reenvía solo a la API configurada y a la ruta pedida', async () => {
    const calls: Call[] = [];
    const response = await proxyAuth(
      post(),
      ['acceso'],
      API,
      upstream(Response.json({ ok: true }, { status: 200 }), calls),
    );
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://api.interna:3001/api/auth/acceso');
    expect(calls[0]!.init.redirect).toBe('error');
  });

  it.each([
    [['otra']],
    [['acceso', 'extra']],
    [[]],
    [['..', 'platform']],
    [['__proto__']],
    [['constructor']],
  ])('rechaza la ruta %j sin llamar a la API', async (segments) => {
    const calls: Call[] = [];
    const response = await proxyAuth(post(), segments, API, upstream(new Response('x'), calls));
    expect(response.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it('solo admite el método de cada ruta', async () => {
    const calls: Call[] = [];
    const getAcceso = await proxyAuth(
      new Request('http://web/x'),
      ['acceso'],
      API,
      upstream(new Response('x'), calls),
    );
    expect(getAcceso.status).toBe(405);
    expect(getAcceso.headers.get('allow')).toBe('POST');
    const postSesion = await proxyAuth(post(), ['sesion'], API, upstream(new Response('x'), calls));
    expect(postSesion.status).toBe(405);
    expect(calls).toEqual([]);
  });

  it('pasa cookie, CSRF, agente e IP del visitante, y no otras cabeceras', async () => {
    const calls: Call[] = [];
    await proxyAuth(
      post('{}', {
        'content-type': 'application/json',
        cookie: 'sid=abc',
        'x-csrf-token': 'tok',
        'user-agent': 'Navegador',
        'x-forwarded-for': '203.0.113.9, 10.0.0.1',
        authorization: 'Bearer secreto',
      }),
      ['cierre'],
      API,
      upstream(new Response(null, { status: 204 }), calls),
    );
    expect(calls[0]!.init.headers).toEqual({
      'content-type': 'application/json',
      cookie: 'sid=abc',
      'x-csrf-token': 'tok',
      'user-agent': 'Navegador',
      'x-forwarded-for': '203.0.113.9',
    });
  });

  it('devuelve las cookies de la API, Retry-After y no deja cachear', async () => {
    const headers = new Headers({ 'retry-after': '120', 'content-type': 'application/json' });
    headers.append('set-cookie', 'sid=1; Path=/; HttpOnly; SameSite=Lax');
    headers.append('set-cookie', 'otra=2; Path=/');
    const response = await proxyAuth(
      post(),
      ['acceso'],
      API,
      upstream(new Response('{"codigo":"demasiados_intentos"}', { status: 429, headers })),
    );
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('120');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.getSetCookie()).toEqual([
      'sid=1; Path=/; HttpOnly; SameSite=Lax',
      'otra=2; Path=/',
    ]);
    expect(await response.json()).toEqual({ codigo: 'demasiados_intentos' });
  });

  it('un 204 sale sin cuerpo', async () => {
    const response = await proxyAuth(
      post(),
      ['cierre'],
      API,
      upstream(new Response(null, { status: 204 })),
    );
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('rechaza cuerpos de más de 10 kB sin llamar a la API', async () => {
    const calls: Call[] = [];
    const response = await proxyAuth(
      post('x'.repeat(10_001)),
      ['registro'],
      API,
      upstream(new Response('x'), calls),
    );
    expect(response.status).toBe(413);
    expect(calls).toEqual([]);
  });

  it('si la API no responde devuelve 503 con un mensaje que dice qué hacer', async () => {
    const failing = (async () => {
      throw new Error('ECONNREFUSED 10.0.0.5:3001');
    }) as typeof fetch;
    const response = await proxyAuth(post(), ['acceso'], API, failing);
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(text).toContain('Inténtalo de nuevo');
    expect(text).not.toContain('10.0.0.5');
  });
});

describe('rutas de segundo factor, reautenticación e invitación', () => {
  it.each([
    [['reautenticar']],
    [['invitacion', 'aceptar']],
    [['mfa', 'activar', 'iniciar']],
    [['mfa', 'activar', 'confirmar']],
    [['mfa', 'verificar']],
  ])('reenvía %j a la API', async (segments) => {
    const calls: Call[] = [];
    await proxyAuth(post(), segments, API, upstream(new Response('{}'), calls));
    expect(calls.map((call) => call.url)).toEqual([`${API}/api/auth/${segments.join('/')}`]);
  });

  it.each([[['mfa']], [['mfa', 'activar']], [['mfa/verificar']], [['invitacion', 'otra']]])(
    'rechaza %j sin llamar a la API',
    async (segments) => {
      const calls: Call[] = [];
      const response = await proxyAuth(post(), segments, API, upstream(new Response('x'), calls));
      expect(response.status).toBe(404);
      expect(calls).toEqual([]);
    },
  );
});

describe('proxyAdmin', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';

  it('lista e invita personal', async () => {
    const calls: Call[] = [];
    const fetcher = upstream(new Response('{}'), calls);
    await proxyAdmin(new Request('http://web/x'), ['personal'], API, fetcher);
    await proxyAdmin(post(), ['personal'], API, upstream(new Response('{}'), calls));
    expect(calls.map((call) => [call.init.method, call.url])).toEqual([
      ['GET', `${API}/api/admin/personal`],
      ['POST', `${API}/api/admin/personal`],
    ]);
  });

  it.each(['desactivar', 'reactivar', 'restablecer-mfa'])(
    'reenvía la acción %s',
    async (action) => {
      const calls: Call[] = [];
      await proxyAdmin(post(), ['personal', id, action], API, upstream(new Response('{}'), calls));
      expect(calls[0]!.url).toBe(`${API}/api/admin/personal/${id}/${action}`);
    },
  );

  it.each([
    [[]],
    [['otra']],
    [['personal', id]],
    [['personal', id, 'borrar']],
    [['personal', '..', 'desactivar']],
    [['personal', `${id}/desactivar`]],
    [['personal', 'no-es-uuid', 'desactivar']],
  ])('rechaza %j sin llamar a la API', async (segments) => {
    const calls: Call[] = [];
    const response = await proxyAdmin(post(), segments, API, upstream(new Response('x'), calls));
    expect(response.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it('una acción solo admite POST', async () => {
    const response = await proxyAdmin(
      new Request('http://web/x'),
      ['personal', id, 'desactivar'],
      API,
      upstream(new Response('x')),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
  });

  it('T027: reenvía reportes, auditoría, configuración y descarga CSV con query y cabeceras seguras', async () => {
    const calls: Call[] = [];
    const salesRes = await proxyAdmin(
      new Request('http://web/api/admin/reports/sales?from=2026-11-01&to=2026-11-07', {
        headers: { cookie: 'sid=adm' },
      }),
      ['reports', 'sales'],
      API,
      upstream(Response.json({ totalOrders: 3 }), calls),
    );
    expect(salesRes.status).toBe(200);
    expect(calls[0]!.url).toBe(`${API}/api/admin/reports/sales?from=2026-11-01&to=2026-11-07`);

    const csvHeaders = new Headers({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="reporte-sales.csv"',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    });
    const exportRes = await proxyAdmin(
      new Request(
        'http://web/api/admin/reports/export?type=sales&from=2026-11-01&to=2026-11-07&format=csv',
      ),
      ['reports', 'export'],
      API,
      upstream(new Response('Fecha,Total\n2026-11-01,10.00\n', { headers: csvHeaders }), calls),
    );
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(exportRes.headers.get('content-disposition')).toContain('reporte-sales.csv');
    expect(exportRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(exportRes.headers.get('content-security-policy')).toBe("default-src 'none'");
    expect(exportRes.headers.get('cache-control')).toBe('no-store');

    const putCfg = await proxyAdmin(
      new Request('http://web/api/admin/config/payments.cash.max_pending_orders', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', cookie: 'sid=adm', 'x-csrf-token': 'c1' },
        body: JSON.stringify({ value: 4 }),
      }),
      ['config', 'payments.cash.max_pending_orders'],
      API,
      upstream(
        Response.json({ configKey: 'payments.cash.max_pending_orders', configValue: 4 }),
        calls,
      ),
    );
    expect(putCfg.status).toBe(200);
    expect(calls[2]!.init.method).toBe('PUT');
    expect(calls[2]!.url).toBe(`${API}/api/admin/config/payments.cash.max_pending_orders`);

    const badMethod = await proxyAdmin(
      post(),
      ['reports', 'sales'],
      API,
      upstream(new Response('x')),
    );
    expect(badMethod.status).toBe(405);
    expect(
      (
        await proxyAdmin(
          new Request('http://web/x'),
          ['config', 'bad/key'],
          API,
          upstream(new Response('x')),
        )
      ).status,
    ).toBe(404);
  });
});

describe('proxyCustomer', () => {
  const send = (method: string, segments: string[], calls: Call[]) =>
    proxyCustomer(
      new Request('http://web/x', { method, ...(method === 'GET' ? {} : { body: '{}' }) }),
      segments,
      API,
      upstream(new Response('{}'), calls),
    );

  it.each([
    ['GET', 'yo'],
    ['PATCH', 'yo'],
    ['DELETE', 'yo'],
    ['POST', 'yo/correo/confirmar'],
    ['PUT', 'yo/consentimientos/marketing'],
    ['GET', 'yo/exportacion'],
  ])('reenvía %s %s', async (method, route) => {
    const calls: Call[] = [];
    expect((await send(method, route.split('/'), calls)).status).toBe(200);
    expect([calls[0]!.init.method, calls[0]!.url]).toEqual([
      method,
      `${API}/api/clientes/${route}`,
    ]);
  });

  it.each([[[]], [['otro']], [['yo', 'consentimientos', 'politica_privacidad']], [['yo/datos']]])(
    'rechaza %j sin llamar a la API',
    async (segments) => {
      const calls: Call[] = [];
      expect((await send('GET', segments, calls)).status).toBe(404);
      expect(calls).toEqual([]);
    },
  );

  it('respeta el método de cada ruta y deja pasar el nombre del archivo descargado', async () => {
    expect((await send('POST', ['yo', 'datos'], [])).status).toBe(405);
    const response = await proxyCustomer(
      new Request('http://web/x'),
      ['yo', 'exportacion'],
      API,
      upstream(new Response('{}', { headers: { 'content-disposition': 'attachment' } })),
    );
    expect(response.headers.get('content-disposition')).toBe('attachment');
  });
});
