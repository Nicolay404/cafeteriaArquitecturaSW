import { readWebConfig } from '../../../../server/config.ts';
import { proxyPayments } from '../../../../server/payments-proxy.ts';

export const dynamic = 'force-dynamic';

interface Context {
  params: Promise<{ ruta: string[] }>;
}

async function handle(request: Request, context: Context) {
  const { ruta } = await context.params;
  return proxyPayments(request, ruta, readWebConfig().apiBaseUrl);
}

export const GET = handle;
export const POST = handle;
