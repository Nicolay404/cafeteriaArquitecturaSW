import { readWebConfig } from '../../../../server/config.ts';
import { proxyCustomer } from '../../../../server/auth-proxy.ts';

export const dynamic = 'force-dynamic';

interface Context {
  params: Promise<{ ruta: string[] }>;
}

async function handle(request: Request, context: Context) {
  const { ruta } = await context.params;
  return proxyCustomer(request, ruta, readWebConfig().apiBaseUrl);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
