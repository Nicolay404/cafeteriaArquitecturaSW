import type { ReactNode } from 'react';
import '@cafeteria/ui/ui.css';

export default function PersonalLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <main id="contenido" tabIndex={-1} className="cuenta-main">
      {children}
    </main>
  );
}
