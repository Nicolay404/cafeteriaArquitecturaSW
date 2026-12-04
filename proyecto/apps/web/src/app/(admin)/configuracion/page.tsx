import type { Metadata } from 'next';
import { PanelConfiguracion } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Configuración operativa · Café de tus ojos',
  robots: { index: false },
};

export default function ConfiguracionPagina() {
  return <PanelConfiguracion />;
}
