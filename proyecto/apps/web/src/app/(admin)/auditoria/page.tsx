import type { Metadata } from 'next';
import { PanelAuditoria } from './panel.tsx';

export const metadata: Metadata = {
  title: 'Auditoría · Café de tus ojos',
  robots: { index: false },
};

export default function AuditoriaPagina() {
  return <PanelAuditoria />;
}
