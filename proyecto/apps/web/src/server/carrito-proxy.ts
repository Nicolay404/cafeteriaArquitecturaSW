// Puente same-origin entre el navegador y la API del Carrito (Spec #4). El navegador solo habla
// con la web, así la cookie de sesión `sid` queda en su origen. La ÚNICA URL de destino es la API
// configurada en el servidor y solo pasan las rutas de esta lista cerrada, con sus métodos.

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const RUTAS: ReadonlyArray<{ coincide: (ruta: string) => boolean; metodos: readonly string[] }> = [
  { coincide: (r) => r === '', metodos: ['GET', 'DELETE'] },
  { coincide: (r) => r === 'lineas', metodos: ['POST'] },
  {
    coincide: (r) => r.startsWith('lineas/') && UUID.test(r.slice('lineas/'.length)),
    metodos: ['PUT', 'DELETE'],
  },
  { coincide: (r) => r === 'deshacer', metodos: ['POST'] },
  { coincide: (r) => r === 'cupon', metodos: ['PUT', 'DELETE'] },
];

const MAX_BODY_BYTES = 10_000;
const CABECERAS_DE_ENTRADA = ['content-type', 'cookie', 'x-csrf-token', 'user-agent'];
const CABECERAS_DE_SALIDA = ['content-type', 'retry-after'];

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

export async function proxyCarrito(
  request: Request,
  segmentos: readonly string[],
  apiOrigin: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  // Un segmento con su propia barra (p. ej. `%2F` ya decodificado) no se acepta.
  if (segmentos.some((s) => s.includes('/'))) return noExiste();
  const ruta = segmentos.join('/');
  const regla = RUTAS.find((r) => r.coincide(ruta));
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
    const destino = new URL(ruta ? `/api/carrito/${ruta}` : '/api/carrito', apiOrigin).href;
    const respuesta = await fetcher(destino, {
      method: request.method,
      headers: cabecerasHaciaApi(request),
      ...(body ? { body } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    for (const nombre of CABECERAS_DE_SALIDA) {
      const valor = respuesta.headers.get(nombre);
      if (valor) headers.set(nombre, valor);
    }
    const cuerpo = [204, 304].includes(respuesta.status) ? null : await respuesta.text();
    return new Response(cuerpo, { status: respuesta.status, headers });
  } catch {
    return noDisponible();
  }
}
