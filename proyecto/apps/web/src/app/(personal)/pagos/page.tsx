import type { Metadata } from 'next';
import { CajaPagosVista } from './caja-vista.tsx';

export const metadata: Metadata = {
  title: 'Caja y verificación de pagos · Café de tus ojos',
  robots: { index: false },
};

export default function CajaPagosPagina() {
  return <CajaPagosVista />;
}
