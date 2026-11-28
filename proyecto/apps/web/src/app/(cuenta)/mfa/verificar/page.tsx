import type { Metadata } from 'next';
import { VerificarMfa } from './verificar.tsx';

export const metadata: Metadata = {
  title: 'Verificar segundo factor · Cafetería',
  robots: { index: false },
};

export default function VerificarMfaPagina() {
  return <VerificarMfa />;
}
