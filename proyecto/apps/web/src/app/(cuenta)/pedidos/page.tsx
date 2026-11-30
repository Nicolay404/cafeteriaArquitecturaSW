import type { Metadata } from 'next';
import { PanelPedidos } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Mis pedidos · Cafetería',
  robots: { index: false },
};

export default function PedidosPagina() {
  return <PanelPedidos />;
}
