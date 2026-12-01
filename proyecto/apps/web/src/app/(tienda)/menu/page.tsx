import type { Metadata } from 'next';
import { MenuVista } from './menu-vista.tsx';

export const metadata: Metadata = {
  title: 'Menú — Café de tus ojos',
  description: 'Consulta los menús vigentes, precios, alérgenos y disponibilidad de la cafetería.',
};

export default function MenuPage() {
  return <MenuVista />;
}
