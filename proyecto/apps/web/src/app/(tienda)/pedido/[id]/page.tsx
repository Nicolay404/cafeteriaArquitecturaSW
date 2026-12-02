import type { Metadata } from 'next';
import { SeguimientoPedidoVista } from './seguimiento-vista.tsx';

export const metadata: Metadata = {
  title: 'Seguimiento de pedido · Café de tus ojos',
  robots: { index: false },
};

interface Props {
  params: Promise<{ id: string }>;
}

export default async function SeguimientoPedidoPagina({ params }: Props) {
  const { id } = await params;
  return <SeguimientoPedidoVista pedidoId={id} />;
}
