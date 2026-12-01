import type { Metadata } from 'next';
import { ConfirmarCorreoNuevo } from './confirmar.tsx';

export const metadata: Metadata = {
  title: 'Confirmar correo nuevo · Café de tus ojos',
  referrer: 'no-referrer',
  robots: { index: false },
};

export default async function ConfirmarCorreoNuevoPagina({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ token?: string | string[] }>;
}>) {
  const { token } = await searchParams;
  return <ConfirmarCorreoNuevo token={typeof token === 'string' ? token : ''} />;
}
