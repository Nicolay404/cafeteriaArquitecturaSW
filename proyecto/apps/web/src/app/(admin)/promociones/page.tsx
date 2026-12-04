import type { Metadata } from 'next';
import { PromocionesAdminPanel } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Promociones - Café de tus ojos',
  description: 'Programa descuentos, cupones y combos y prueba su precio antes de que empiecen.',
};

export default function AdminPromocionesPage() {
  return <PromocionesAdminPanel />;
}
