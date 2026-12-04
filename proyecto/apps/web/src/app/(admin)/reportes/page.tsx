import type { Metadata } from 'next';
import { PanelReportes } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Reportes y ventas · Café de tus ojos',
  robots: { index: false },
};

export default function ReportesPagina() {
  return <PanelReportes />;
}
