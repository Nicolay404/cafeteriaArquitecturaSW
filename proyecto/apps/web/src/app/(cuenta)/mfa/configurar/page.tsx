import type { Metadata } from 'next';
import { ConfigurarMfa } from './configurar.tsx';

export const metadata: Metadata = {
  title: 'Configurar segundo factor · Cafetería',
  robots: { index: false },
};

export default function ConfigurarMfaPagina() {
  return <ConfigurarMfa />;
}
