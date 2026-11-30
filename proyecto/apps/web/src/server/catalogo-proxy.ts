// Puente same-origin entre el navegador y la API de Catálogo (Spec #3).
// Solo reenvía rutas de listas cerradas a la URL de la API configurada en el servidor.

const NOMBRE_IMAGEN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp)$/;
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

const ADMIN_ROUTES: ReadonlyArray<{
  pattern: RegExp;
  methods: readonly string[];
  binary?: boolean;
}> = [
  { pattern: /^menus$/, methods: ['GET', 'POST'] },
  { pattern: new RegExp(`^menus/${UUID}$`, 'i'), methods: ['GET', 'PATCH'] },
  { pattern: new RegExp(`^menus/${UUID}/previsualizacion$`, 'i'), methods: ['GET'] },
  { pattern: new RegExp(`^menus/${UUID}/publicar$`, 'i'), methods: ['POST'] },
  { pattern: new RegExp(`^menus/${UUID}/retirar$`, 'i'), methods: ['POST'] },
  { pattern: new RegExp(`^menus/${UUID}/versiones$`, 'i'), methods: ['GET'] },
  {
    pattern: new RegExp(`^menus/${UUID}/versiones/\\d+/restaurar$`, 'i'),
    methods: ['POST'],
  },
  { pattern: new RegExp(`^menus/${UUID}/categorias$`, 'i'), methods: ['POST'] },
  { pattern: new RegExp(`^categorias/${UUID}$`, 'i'), methods: ['PATCH', 'DELETE'] },
  { pattern: new RegExp(`^menus/${UUID}/productos$`, 'i'), methods: ['POST'] },
  { pattern: new RegExp(`^productos/${UUID}$`, 'i'), methods: ['PATCH', 'DELETE'] },
  { pattern: /^imagenes$/, methods: ['POST'], binary: true },
  { pattern: /^auditoria$/, methods: ['GET'] },
];

const PERSONAL_ROUTES: ReadonlyArray<{ pattern: RegExp; methods: readonly string[] }> = [
  { pattern: /^disponibilidad$/, methods: ['GET'] },
  { pattern: new RegExp(`^productos/${UUID}/disponibilidad$`, 'i'), methods: ['PATCH'] },
];

const MAX_JSON_BYTES = 50_000;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const FORWARDED_HEADERS = ['content-type', 'cookie', 'x-csrf-token', 'user-agent'];
const PUBLIC_IMAGE_HEADERS = [
  'content-type',
  'x-content-type-options',
  'content-security-policy',
  'cache-control',
  'etag',
];

const unavailable = () =>
  Response.json(
    {
      codigo: 'servicio_no_disponible',
      mensaje: 'No pudimos conectar con el servicio. Inténtalo de nuevo en un momento.',
    },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );

const notFound = () =>
  Response.json({ codigo: 'no_encontrado', mensaje: 'No existe.' }, { status: 404 });

function joinPath(segments: readonly string[]): string | undefined {
  return segments.some((s) => s.includes('/') || s === '..' || s === '.')
    ? undefined
    : segments.join('/');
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

function buildTarget(apiOrigin: string, path: string, requestUrl: string): string {
  const target = new URL(path, apiOrigin);
  const incoming = new URL(requestUrl);
  target.search = incoming.search;
  return target.href;
}

export async function proxyCatalogoPublico(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const route = joinPath(segments);
  if (!route) return notFound();
  if (request.method !== 'GET') {
    return Response.json(
      { codigo: 'metodo_no_permitido', mensaje: 'Método no permitido.' },
      { status: 405, headers: { Allow: 'GET' } },
    );
  }

  if (route === 'menu') {
    try {
      const upstream = await fetcher(buildTarget(apiOrigin, '/api/catalogo/menu', request.url), {
        method: 'GET',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      const headers = new Headers();
      const ct = upstream.headers.get('content-type');
      if (ct) headers.set('content-type', ct);
      const cc = upstream.headers.get('cache-control');
      if (cc) headers.set('cache-control', cc);
      return new Response(await upstream.text(), { status: upstream.status, headers });
    } catch {
      return unavailable();
    }
  }

  if (route.startsWith('imagenes/')) {
    const nombre = route.slice('imagenes/'.length);
    if (!NOMBRE_IMAGEN.test(nombre)) return notFound();
    try {
      const upstream = await fetcher(new URL(`/api/catalogo/imagenes/${nombre}`, apiOrigin).href, {
        method: 'GET',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      const headers = new Headers();
      for (const name of PUBLIC_IMAGE_HEADERS) {
        const val = upstream.headers.get(name);
        if (val) headers.set(name, val);
      }
      return new Response(await upstream.arrayBuffer(), { status: upstream.status, headers });
    } catch {
      return unavailable();
    }
  }

  return notFound();
}

async function forwardAuthenticated(
  request: Request,
  apiPath: string,
  methods: readonly string[],
  apiOrigin: string,
  binary: boolean,
  fetcher: typeof fetch,
): Promise<Response> {
  if (!methods.includes(request.method)) {
    return Response.json(
      { codigo: 'metodo_no_permitido', mensaje: 'Método no permitido.' },
      { status: 405, headers: { Allow: methods.join(', ') } },
    );
  }

  let body: ArrayBuffer | string | undefined;
  if (request.method !== 'GET') {
    if (binary) {
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > MAX_IMAGE_BYTES) {
        return Response.json(
          {
            codigo: 'archivo_demasiado_grande',
            mensaje: 'La imagen supera el máximo de 2 MiB.',
          },
          { status: 413 },
        );
      }
      body = bytes;
    } else {
      const text = await request.text();
      if (new TextEncoder().encode(text).length > MAX_JSON_BYTES) {
        return Response.json(
          { codigo: 'datos_invalidos', mensaje: 'La solicitud es demasiado grande.' },
          { status: 413 },
        );
      }
      body = text;
    }
  }

  try {
    const upstream = await fetcher(buildTarget(apiOrigin, apiPath, request.url), {
      method: request.method,
      headers: forwardedHeaders(request),
      ...(body !== undefined ? { body } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    const ct = upstream.headers.get('content-type');
    if (ct) headers.set('content-type', ct);
    for (const cookie of upstream.headers.getSetCookie()) headers.append('set-cookie', cookie);
    const payload = [204, 304].includes(upstream.status) ? null : await upstream.text();
    return new Response(payload, { status: upstream.status, headers });
  } catch {
    return unavailable();
  }
}

export async function proxyCatalogoAdmin(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const route = joinPath(segments);
  if (!route) return notFound();
  const match = ADMIN_ROUTES.find((entry) => entry.pattern.test(route));
  if (!match) return notFound();
  return forwardAuthenticated(
    request,
    `/api/admin/catalogo/${route}`,
    match.methods,
    apiOrigin,
    Boolean(match.binary),
    fetcher,
  );
}

export async function proxyCatalogoPersonal(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const route = joinPath(segments);
  if (!route) return notFound();
  const match = PERSONAL_ROUTES.find((entry) => entry.pattern.test(route));
  if (!match) return notFound();
  return forwardAuthenticated(
    request,
    `/api/personal/catalogo/${route}`,
    match.methods,
    apiOrigin,
    false,
    fetcher,
  );
}
