import type { Metadata } from 'next';
import { PanelPerfil } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Mi perfil · Café de tus ojos',
  robots: { index: false },
};

export default function PerfilPagina() {
  return <PanelPerfil />;
}
