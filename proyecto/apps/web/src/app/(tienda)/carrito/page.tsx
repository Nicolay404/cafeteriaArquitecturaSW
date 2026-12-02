import type { Metadata } from 'next';
import { CarritoVista } from './carrito-vista.tsx';

export const metadata: Metadata = {
  title: 'Tu carrito — Café de tus ojos',
  description: 'Revisa los productos de tu carrito, sus descuentos y el total antes de pagar.',
};

export default function CarritoPage() {
  return <CarritoVista />;
}
