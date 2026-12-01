import type { Metadata } from 'next';
import { CatalogoAdminPanel } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Administrar catálogo — Café de tus ojos',
  description: 'Crea, edita, previsualiza, publica y versiona los menús de la cafetería.',
};

export default function AdminCatalogoPage() {
  return <CatalogoAdminPanel />;
}
