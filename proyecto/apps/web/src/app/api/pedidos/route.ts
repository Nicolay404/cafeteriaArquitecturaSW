import { readWebConfig } from '../../../server/config.ts';
import { proxyPedidosCliente } from '../../../server/pedidos-proxy.ts';

export const dynamic = 'force-dynamic';

async function handle(request: Request) {
  return proxyPedidosCliente(request, [], readWebConfig().apiBaseUrl);
}

export const GET = handle;
export const POST = handle;
