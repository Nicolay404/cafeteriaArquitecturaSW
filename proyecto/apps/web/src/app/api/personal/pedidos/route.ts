import { readWebConfig } from '../../../../server/config.ts';
import { proxyPedidosPersonal } from '../../../../server/pedidos-proxy.ts';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return proxyPedidosPersonal(request, [], readWebConfig().apiBaseUrl);
}
