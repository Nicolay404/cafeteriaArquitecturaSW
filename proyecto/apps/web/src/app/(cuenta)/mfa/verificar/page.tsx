import type { Metadata } from 'next';
import { VerificarMfa } from './verificar.tsx';

export const metadata: Metadata = {
  title: 'Verificar segundo factor - Café de tus ojos',
  robots: { index: false },
};

export default function VerificarMfaPagina() {
  return <VerificarMfa />;
}
