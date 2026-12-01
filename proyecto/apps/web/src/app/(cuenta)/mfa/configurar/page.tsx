import type { Metadata } from 'next';
import { ConfigurarMfa } from './configurar.tsx';

export const metadata: Metadata = {
  title: 'Configurar segundo factor · Café de tus ojos',
  robots: { index: false },
};

export default function ConfigurarMfaPagina() {
  return <ConfigurarMfa />;
}
