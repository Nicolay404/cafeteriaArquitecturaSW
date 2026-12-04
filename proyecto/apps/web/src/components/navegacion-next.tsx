'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { NavLinkProvider } from '@cafeteria/ui';
import type { NavLinkProps } from '@cafeteria/ui';

function EnlaceNext({ href, children, ...props }: Readonly<NavLinkProps>) {
  return (
    <Link href={href} {...props}>
      {children}
    </Link>
  );
}

/** Conecta los enlaces de cabecera y pie con next/link para transiciones fluidas sin recargar la página. */
export function NavegacionNext({ children }: Readonly<{ children: ReactNode }>) {
  return <NavLinkProvider LinkComponent={EnlaceNext}>{children}</NavLinkProvider>;
}
