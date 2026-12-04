import type { Metadata } from 'next';
import { ColaPersonalVista } from './cola-vista.tsx';

export const metadata: Metadata = {
  title: 'Cola de pedidos - Café de tus ojos',
  robots: { index: false },
};

export default function ColaPersonalPagina() {
  return <ColaPersonalVista />;
}
