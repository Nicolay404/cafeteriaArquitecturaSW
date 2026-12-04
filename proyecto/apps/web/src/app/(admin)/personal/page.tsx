import type { Metadata } from 'next';
import { PanelPersonal } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Administración de personal - Café de tus ojos',
  robots: { index: false },
};

export default function PersonalPagina() {
  return <PanelPersonal />;
}
