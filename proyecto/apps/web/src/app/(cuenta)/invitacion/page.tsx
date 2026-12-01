import type { Metadata } from 'next';
import { FormularioInvitacion } from './formulario.tsx';

export const metadata: Metadata = {
  title: 'Aceptar invitación · Café de tus ojos',
  referrer: 'no-referrer',
  robots: { index: false },
};

export default async function InvitacionPagina({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ token?: string | string[] }>;
}>) {
  const { token } = await searchParams;
  return <FormularioInvitacion token={typeof token === 'string' ? token : ''} />;
}
