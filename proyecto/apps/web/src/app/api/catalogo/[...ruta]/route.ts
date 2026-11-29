import { readWebConfig } from '../../../../server/config.ts';
import { proxyCatalogoPublico } from '../../../../server/catalogo-proxy.ts';

export const dynamic = 'force-dynamic';

interface Context {
  params: Promise<{ ruta: string[] }>;
}

async function handle(request: Request, context: Context) {
  const { ruta } = await context.params;
  return proxyCatalogoPublico(request, ruta, readWebConfig().apiBaseUrl);
}

export const GET = handle;
