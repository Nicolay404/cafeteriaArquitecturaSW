// Puente same-origin entre el navegador y la API de Pedidos (Spec #6).
// Solo reenvía rutas explícitas y soporta streams SSE sin almacenar en búfer.

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

const CLIENTE_ROUTES: ReadonlyArray<{
  pattern: RegExp;
  methods: readonly string[];
  sse?: boolean;
}> = [
  { pattern: /^$/, methods: ['GET', 'POST'] },
  { pattern: new RegExp(`^${UUID}$`, 'i'), methods: ['GET'] },
  { pattern: new RegExp(`^${UUID}/cancelar$`, 'i'), methods: ['POST'] },
  { pattern: new RegExp(`^${UUID}/eventos$`, 'i'), methods: ['GET'], sse: true },
];

const PERSONAL_ROUTES: ReadonlyArray<{
  pattern: RegExp;
  methods: readonly string[];
  sse?: boolean;
}> = [
  { pattern: /^$/, methods: ['GET'] },
  { pattern: /^eventos$/, methods: ['GET'], sse: true },
  { pattern: new RegExp(`^${UUID}/estado$`, 'i'), methods: ['POST'] },
  { pattern: new RegExp(`^${UUID}/entregar$`, 'i'), methods: ['POST'] },
];

const FORWARDED_HEADERS = [
  'content-type',
  'cookie',
  'x-csrf-token',
  'idempotency-key',
  'accept',
  'user-agent',
];
const MAX_JSON_BYTES = 20_000;

const unavailable = () =>
  Response.json(
    {
      error: 'servicio_no_disponible',
      codigo: 'servicio_no_disponible',
      mensaje: 'No pudimos conectar con el servicio de pedidos. Inténtalo de nuevo en un momento.',
    },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );

const notFound = () =>
  Response.json(
    { error: 'no_encontrado', codigo: 'no_encontrado', mensaje: 'No existe.' },
    { status: 404 },
  );

function joinPath(segments: readonly string[]): string | undefined {
  if (segments.some((s) => s.includes('/') || s === '..' || s === '.')) return undefined;
  return segments.join('/');
}

function forwardedHeaders(request: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of FORWARDED_HEADERS) {
    const val = request.headers.get(name);
    if (val) out[name] = val;
  }
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = forwarded || request.headers.get('x-real-ip')?.trim();
  if (ip) out['x-forwarded-for'] = ip;
  return out;
}

function buildTarget(
  apiOrigin: string,
  basePath: string,
  route: string,
  requestUrl: string,
): string {
  const path = route ? `${basePath}/${route}` : basePath;
  const target = new URL(path, apiOrigin);
  target.search = new URL(requestUrl).search;
  return target.href;
}

async function proxyGrupo(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  basePath: string,
  routes: ReadonlyArray<{ pattern: RegExp; methods: readonly string[]; sse?: boolean }>,
  fetcher: typeof fetch,
): Promise<Response> {
  const route = joinPath(segments);
  if (route === undefined) return notFound();
  const match = routes.find((r) => r.pattern.test(route));
  if (!match) return notFound();
  if (!match.methods.includes(request.method)) {
    return Response.json(
      {
        error: 'metodo_no_permitido',
        codigo: 'metodo_no_permitido',
        mensaje: 'Método no permitido.',
      },
      { status: 405, headers: { Allow: match.methods.join(', ') } },
    );
  }

  let body: string | undefined;
  if (request.method !== 'GET') {
    body = await request.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_JSON_BYTES) {
      return Response.json(
        {
          error: 'carga_demasiado_grande',
          codigo: 'carga_demasiado_grande',
          mensaje: 'La solicitud es demasiado grande.',
        },
        { status: 413 },
      );
    }
  }

  try {
    const init: RequestInit = {
      method: request.method,
      headers: forwardedHeaders(request),
      cache: 'no-store',
      redirect: 'error',
      ...(body !== undefined ? { body } : {}),
      ...(match.sse ? { signal: request.signal } : { signal: AbortSignal.timeout(8000) }),
    };

    const upstream = await fetcher(buildTarget(apiOrigin, basePath, route, request.url), init);

    if (match.sse && upstream.ok && upstream.body) {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    const headers = new Headers();
    const ct = upstream.headers.get('content-type');
    if (ct) headers.set('content-type', ct);
    const retryAfter = upstream.headers.get('retry-after');
    if (retryAfter) headers.set('retry-after', retryAfter);
    headers.set('cache-control', 'no-store');
    return new Response(await upstream.text(), { status: upstream.status, headers });
  } catch {
    return unavailable();
  }
}

export function proxyPedidosCliente(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  return proxyGrupo(request, segments, apiOrigin, '/api/pedidos', CLIENTE_ROUTES, fetcher);
}

export function proxyPedidosPersonal(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  return proxyGrupo(
    request,
    segments,
    apiOrigin,
    '/api/personal/pedidos',
    PERSONAL_ROUTES,
    fetcher,
  );
}
