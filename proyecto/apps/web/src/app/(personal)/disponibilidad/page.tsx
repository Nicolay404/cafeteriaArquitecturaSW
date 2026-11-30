import type { Metadata } from 'next';
import { DisponibilidadPanel } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Disponibilidad del día — Cafetería',
  description:
    'Marca productos como disponibles o agotados y ajusta existencias durante la jornada.',
};

export default function DisponibilidadPage() {
  return <DisponibilidadPanel />;
}
