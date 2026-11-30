import { readWebConfig } from '../../../../../server/config.ts';
import { proxyCatalogoAdmin } from '../../../../../server/catalogo-proxy.ts';

export const dynamic = 'force-dynamic';

interface Context {
  params: Promise<{ ruta: string[] }>;
}

async function handle(request: Request, context: Context) {
  const { ruta } = await context.params;
  return proxyCatalogoAdmin(request, ruta, readWebConfig().apiBaseUrl);
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const DELETE = handle;
