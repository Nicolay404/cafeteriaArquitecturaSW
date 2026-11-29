import type { Metadata } from 'next';
import { PanelPerfil } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Mi perfil · Cafetería',
  robots: { index: false },
};

export default function PerfilPagina() {
  return <PanelPerfil />;
}
