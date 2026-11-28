import type { ReactNode } from 'react';
import '@cafeteria/ui/ui.css';

// Pantallas de administración (Spec #2, T029). Único <main> de la página, destino del enlace de salto.
export default function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <main id="contenido" tabIndex={-1} className="cuenta-main">
      {children}
    </main>
  );
}
