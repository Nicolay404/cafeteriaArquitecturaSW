import type { Metadata } from 'next';
import { PagoVista } from './pago-vista.tsx';

export const metadata: Metadata = {
  title: 'Pagar pedido · Café de tus ojos',
  robots: { index: false },
};

interface Props {
  searchParams: Promise<{ orderId?: string; amountCents?: string }>;
}

export default async function PagoPagina({ searchParams }: Props) {
  const params = await searchParams;
  const parsedAmount = Number(params.amountCents ?? '0');
  const amountCents = Number.isInteger(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined;
  return <PagoVista orderIdInicial={params.orderId ?? ''} amountCentsInicial={amountCents} />;
}
