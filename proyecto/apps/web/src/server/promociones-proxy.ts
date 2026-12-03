// Puente same-origin entre el navegador y la administración de Promociones (Spec #5, T023).
// La cookie de sesión `sid` queda en el origen de la web. La ÚNICA URL de destino es la API
// configurada en el servidor y solo pasan las rutas de esta lista cerrada, con sus métodos.
// El rol `admin` y el CSRF los comprueba la API; aquí solo se filtra qué se puede reenviar.

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ACCIONES = new Set(['pausar', 'reanudar', 'archivar']);

type Regla = { coincide: (partes: readonly string[]) => boolean; metodos: readonly string[] };

const RUTAS: readonly Regla[] = [
  { coincide: (p) => p.length === 0, metodos: ['GET', 'POST'] },
  { coincide: (p) => p.length === 1 && p[0] === 'simular', metodos: ['POST'] },
  { coincide: (p) => p.length === 1 && UUID.test(p[0] ?? ''), metodos: ['GET', 'PUT'] },
  {
    coincide: (p) => p.length === 2 && UUID.test(p[0] ?? '') && ACCIONES.has(p[1] ?? ''),
    metodos: ['POST'],
  },
];

/** Solo se reenvían los filtros que entiende el listado. */
const FILTROS = ['estado', 'etiqueta'];
const MAX_BODY_BYTES = 20_000;
const CABECERAS_DE_ENTRADA = ['content-type', 'cookie', 'x-csrf-token', 'user-agent'];

const noExiste = () =>
  Response.json({ codigo: 'no_encontrado', mensaje: 'No existe.' }, { status: 404 });

const noDisponible = () =>
  Response.json(
    {
      codigo: 'servicio_no_disponible',
      mensaje: 'No pudimos conectar con el servicio. Inténtalo de nuevo en un momento.',
    },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );

function cabecerasHaciaApi(request: Request): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const nombre of CABECERAS_DE_ENTRADA) {
    const valor = request.headers.get(nombre);
    if (valor) salida[nombre] = valor;
  }
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (ip) salida['x-forwarded-for'] = ip;
  return salida;
}

function destino(apiOrigin: string, partes: readonly string[], request: Request): string {
  const ruta = ['/api/admin/promociones', ...partes].join('/');
  const url = new URL(ruta, apiOrigin);
  if (partes.length === 0 && request.method === 'GET') {
    const entrada = new URL(request.url).searchParams;
    for (const filtro of FILTROS) {
      const valor = entrada.get(filtro);
      if (valor) url.searchParams.set(filtro, valor);
    }
  }
  return url.href;
}

export async function proxyPromocionesAdmin(
  request: Request,
  segmentos: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  // Un segmento con su propia barra o que sube de nivel no se acepta.
  if (segmentos.some((s) => s.includes('/') || s === '..' || s === '.')) return noExiste();
  const regla = RUTAS.find((r) => r.coincide(segmentos));
  if (!regla) return noExiste();
  if (!regla.metodos.includes(request.method))
    return Response.json(
      { codigo: 'metodo_no_permitido', mensaje: 'Método no permitido.' },
      { status: 405, headers: { Allow: regla.metodos.join(', ') } },
    );

  const body = request.method === 'GET' ? undefined : await request.text();
  if (body !== undefined && new TextEncoder().encode(body).length > MAX_BODY_BYTES)
    return Response.json(
      { codigo: 'datos_invalidos', mensaje: 'La solicitud es demasiado grande.' },
      { status: 413 },
    );

  try {
    const respuesta = await fetcher(destino(apiOrigin, segmentos, request), {
      method: request.method,
      headers: cabecerasHaciaApi(request),
      ...(body ? { body } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    const tipo = respuesta.headers.get('content-type');
    if (tipo) headers.set('content-type', tipo);
    const cuerpo = [204, 304].includes(respuesta.status) ? null : await respuesta.text();
    return new Response(cuerpo, { status: respuesta.status, headers });
  } catch {
    return noDisponible();
  }
}
