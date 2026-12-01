import type { Metadata } from 'next';
import { PanelPrivacidad } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Privacidad y mis datos · Café de tus ojos',
  robots: { index: false },
};

export default function PrivacidadPagina() {
  return <PanelPrivacidad />;
}
