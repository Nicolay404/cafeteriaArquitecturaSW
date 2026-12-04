// T029 (Spec #7) — Puente same-origin entre el navegador y la API de Pagos.
// Lista cerrada de rutas: reenvía cookie de sesión, CSRF e Idempotency-Key.

const ID = '[0-9a-zA-Z_-]{1,64}';

const PAYMENT_ROUTES: ReadonlyArray<{ pattern: RegExp; methods: readonly string[] }> = [
  { pattern: /^intent$/, methods: ['POST'] },
  { pattern: /^pending$/, methods: ['GET'] },
  { pattern: new RegExp(`^order/${ID}$`), methods: ['GET'] },
  { pattern: new RegExp(`^${ID}$`), methods: ['GET'] },
  { pattern: new RegExp(`^${ID}/receipt$`), methods: ['POST'] },
  { pattern: new RegExp(`^${ID}/collect-cash$`), methods: ['POST'] },
  { pattern: new RegExp(`^${ID}/verify-transfer$`), methods: ['POST'] },
  { pattern: new RegExp(`^${ID}/refund$`), methods: ['POST'] },
  { pattern: new RegExp(`^${ID}/simulate-card$`), methods: ['POST'] },
];

const FORWARDED_HEADERS = [
  'content-type',
  'cookie',
  'x-csrf-token',
  'idempotency-key',
  'accept',
  'user-agent',
];
const MAX_JSON_BYTES = 30_000;

function joinPath(segments: readonly string[]): string | undefined {
  if (segments.length === 0 || segments.some((s) => s.includes('/') || s === '..' || s === '.')) {
    return undefined;
  }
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

export async function proxyPayments(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const route = joinPath(segments);
  if (!route || route === 'webhook' || route.startsWith('webhook/')) {
    return Response.json(
      { codigo: 'no_encontrado', mensaje: 'Ruta de pagos no válida.' },
      { status: 404 },
    );
  }
  const match = PAYMENT_ROUTES.find((r) => r.pattern.test(route));
  if (!match) {
    return Response.json(
      { codigo: 'no_encontrado', mensaje: 'Ruta de pagos no encontrada.' },
      { status: 404 },
    );
  }
  if (!match.methods.includes(request.method)) {
    return Response.json(
      { codigo: 'metodo_no_permitido', mensaje: 'Método no permitido.' },
      { status: 405, headers: { Allow: match.methods.join(', ') } },
    );
  }

  let body: string | undefined;
  if (request.method !== 'GET') {
    body = await request.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_JSON_BYTES) {
      return Response.json(
        { codigo: 'carga_demasiado_grande', mensaje: 'La solicitud excede el tamaño máximo.' },
        { status: 413 },
      );
    }
  }

  try {
    const target = new URL(`/api/payments/${route}`, apiOrigin);
    target.search = new URL(request.url).search;
    const upstream = await fetcher(target.href, {
      method: request.method,
      headers: forwardedHeaders(request),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      ...(body !== undefined ? { body } : {}),
    });
    const headers = new Headers();
    const ct = upstream.headers.get('content-type');
    if (ct) headers.set('content-type', ct);
    headers.set('cache-control', 'no-store');
    return new Response(await upstream.text(), { status: upstream.status, headers });
  } catch {
    return Response.json(
      {
        codigo: 'servicio_no_disponible',
        mensaje: 'No pudimos conectar con el servicio de pagos. Inténtalo en un momento.',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
