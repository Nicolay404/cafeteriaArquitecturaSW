// Puente same-origin entre el navegador y la API de identidad y de personal (Spec #2). El navegador solo habla
// con la web, así la cookie de sesión `sid` queda en el origen de la web y no hace falta CORS. La
// ÚNICA URL de destino es la API configurada en el servidor (nunca algo que venga del navegador) y
// solo pasan las rutas de una lista cerrada, con sus métodos. Sin redirecciones.

const ALLOWED: Record<string, readonly string[]> = {
  registro: ['POST'],
  'confirmar-correo': ['POST'],
  'reenviar-confirmacion': ['POST'],
  acceso: ['POST'],
  cierre: ['POST'],
  recuperar: ['POST'],
  restablecer: ['POST'],
  sesion: ['GET'],
  reautenticar: ['POST'],
  'invitacion/aceptar': ['POST'],
  'mfa/activar/iniciar': ['POST'],
  'mfa/activar/confirmar': ['POST'],
  'mfa/verificar': ['POST'],
};

/** Administración del personal: la lista y las acciones sobre una cuenta identificada por UUID. */
const STAFF_ACTION =
  /^personal\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/(?:desactivar|reactivar|restablecer-mfa)$/i;

/** Administración de reportes, auditoría y configuración operativa (Spec #8, T027). */
const ADMIN_EXACT: Record<string, readonly string[]> = {
  personal: ['GET', 'POST'],
  overview: ['GET'],
  'reports/sales': ['GET'],
  'reports/top-products': ['GET'],
  'reports/promotions': ['GET'],
  'reports/export': ['GET'],
  audit: ['GET', 'POST'],
  config: ['GET'],
};
const ADMIN_CONFIG_KEY = /^config\/[a-z0-9._-]{1,64}$/i;

/** Rutas del propio cliente (US3 y US4); `yo` es el perfil. */
const CUSTOMER: Record<string, readonly string[]> = {
  yo: ['GET', 'PATCH', 'DELETE'],
  'yo/correo': ['POST'],
  'yo/correo/confirmar': ['POST'],
  'yo/contrasena': ['POST'],
  'yo/pedidos': ['GET'],
  'yo/datos': ['GET'],
  'yo/consentimientos': ['GET'],
  'yo/consentimientos/marketing': ['PUT'],
  'yo/consentimientos/personalizacion': ['PUT'],
  'yo/exportacion': ['GET'],
};

const MAX_BODY_BYTES = 10_000;
const FORWARDED_REQUEST_HEADERS = ['content-type', 'cookie', 'x-csrf-token', 'user-agent'];
const RETURNED_RESPONSE_HEADERS = [
  'content-type',
  'content-disposition',
  'x-content-type-options',
  'content-security-policy',
  'retry-after',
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

/** IP del visitante según el borde (primer valor de X-Forwarded-For); la API la trunca al registrarla. */
function clientIp(headers: Headers): string | undefined {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || headers.get('x-real-ip')?.trim() || undefined;
}

/** Solo estas cabeceras salen hacia la API: nada de Authorization, Host ni otras. */
function forwardedHeaders(request: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers[name] = value;
  }
  const ip = clientIp(request.headers);
  if (ip) headers['x-forwarded-for'] = ip;
  return headers;
}

/** Devuelve la respuesta de la API con las cabeceras permitidas y todas sus cookies. */
async function relay(upstream: Response): Promise<Response> {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  for (const name of RETURNED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  for (const cookie of upstream.headers.getSetCookie()) headers.append('set-cookie', cookie);
  // 204 y 304 no llevan cuerpo.
  const body = [204, 304].includes(upstream.status) ? null : await upstream.text();
  return new Response(body, { status: upstream.status, headers });
}

/** Une los segmentos solo si ninguno trae una barra propia (p. ej. `%2F` ya decodificado). */
function joinPath(segments: readonly string[]): string | undefined {
  return segments.some((segment) => segment.includes('/')) ? undefined : segments.join('/');
}

export async function proxyAuth(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const route = joinPath(segments);
  if (!route || !Object.hasOwn(ALLOWED, route)) return notFound();
  return forward(request, `/api/auth/${route}`, ALLOWED[route]!, apiOrigin, fetcher);
}

export async function proxyCustomer(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const route = joinPath(segments);
  if (!route || !Object.hasOwn(CUSTOMER, route)) return notFound();
  return forward(request, `/api/clientes/${route}`, CUSTOMER[route]!, apiOrigin, fetcher);
}

export async function proxyAdmin(
  request: Request,
  segments: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const route = joinPath(segments);
  const methods = staffMethods(route);
  if (!route || !methods) return notFound();
  return forward(request, `/api/admin/${route}`, methods, apiOrigin, fetcher);
}

function staffMethods(route: string | undefined): readonly string[] | undefined {
  if (!route) return undefined;
  if (Object.hasOwn(ADMIN_EXACT, route)) return ADMIN_EXACT[route];
  if (STAFF_ACTION.test(route)) return ['POST'];
  if (ADMIN_CONFIG_KEY.test(route)) return ['GET', 'PUT'];
  return undefined;
}

async function forward(
  request: Request,
  path: string,
  methods: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch,
): Promise<Response> {
  if (!methods.includes(request.method))
    return Response.json(
      { codigo: 'metodo_no_permitido', mensaje: 'Método no permitido.' },
      { status: 405, headers: { Allow: methods.join(', ') } },
    );

  const body = request.method === 'GET' ? undefined : await request.text();
  if (body !== undefined && new TextEncoder().encode(body).length > MAX_BODY_BYTES)
    return Response.json(
      { codigo: 'datos_invalidos', mensaje: 'La solicitud es demasiado grande.' },
      { status: 413 },
    );

  try {
    const target = new URL(path, apiOrigin);
    target.search = new URL(request.url).search;
    return await relay(
      await fetcher(target.href, {
        method: request.method,
        headers: forwardedHeaders(request),
        ...(body !== undefined ? { body } : {}),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      }),
    );
  } catch {
    return unavailable();
  }
}
