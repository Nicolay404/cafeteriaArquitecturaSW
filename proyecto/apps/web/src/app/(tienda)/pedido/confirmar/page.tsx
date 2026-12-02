import type { Metadata } from 'next';
import { ConfirmarPedidoVista } from './confirmar-vista.tsx';

export const metadata: Metadata = {
  title: 'Confirmar pedido · Café de tus ojos',
  robots: { index: false },
};

export default function ConfirmarPedidoPagina() {
  return <ConfirmarPedidoVista />;
}
