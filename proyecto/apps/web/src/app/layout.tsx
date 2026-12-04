import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import { NavegacionNext } from '../components/navegacion-next.tsx';
import { RevelarScroll } from '../components/revelar-scroll.tsx';
import './bootstrap.css';

export const metadata: Metadata = {
  title: 'Café de tus ojos',
  description: 'Carta con precios y alérgenos, y tu cuenta de la cafetería.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body>
        <a className="skip-link" href="#contenido">
          Saltar al contenido
        </a>
        <NavegacionNext>{children}</NavegacionNext>
        <RevelarScroll />
      </body>
    </html>
  );
}
