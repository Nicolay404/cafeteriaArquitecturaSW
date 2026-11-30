'use client';

import { useEffect, useState } from 'react';
import { SiteHeader } from '@cafeteria/ui';
import type { NavItem } from '@cafeteria/ui';

export type RolNavegacion = 'cliente' | 'personal' | 'admin' | null;

export function normalizarRol(rol: string | null | undefined): RolNavegacion {
  if (rol === 'cliente' || rol === 'personal' || rol === 'admin') return rol;
  return null;
}

/**
 * Navegación principal única para toda la aplicación, ordenada por sesión y rol.
 * Ocultar enlaces según rol mejora la claridad, pero nunca sustituye la verificación
 * de permisos y MFA en el servidor.
 */
export function construirNav(rol: RolNavegacion, rutaActual: string): NavItem[] {
  if (!rol) {
    return [
      { href: '/', label: 'Inicio', current: rutaActual === '/' },
      { href: '/menu', label: 'Menú', current: rutaActual === '/menu' },
      { href: '/acceso', label: 'Iniciar sesión', current: rutaActual === '/acceso' },
      {
        href: '/registro',
        label: 'Crear cuenta',
        cta: true,
        current: rutaActual === '/registro',
      },
    ];
  }

  const items: NavItem[] = [
    { href: '/', label: 'Inicio', current: rutaActual === '/' },
    { href: '/menu', label: 'Menú', current: rutaActual === '/menu' },
    { href: '/cuenta', label: 'Mi cuenta', current: rutaActual === '/cuenta' },
  ];

  if (rol === 'personal' || rol === 'admin') {
    items.push({
      href: '/disponibilidad',
      label: 'Disponibilidad',
      current: rutaActual === '/disponibilidad',
    });
  }

  if (rol === 'admin') {
    items.push(
      { href: '/catalogo', label: 'Catálogo', current: rutaActual === '/catalogo' },
      { href: '/personal', label: 'Personal', current: rutaActual === '/personal' },
    );
  }

  return items;
}

/**
 * Cabecera compartida que muestra la navegación según la sesión y el rol.
 * Si el componente padre ya conoce el rol, pásalo en `rol` para evitar otra llamada;
 * si se omite, consulta `/api/auth/sesion` en el cliente.
 */
export function CabeceraPrincipal({
  rutaActual,
  rol,
}: Readonly<{
  rutaActual: string;
  rol?: RolNavegacion;
}>) {
  const [rolDetectado, setRolDetectado] = useState<RolNavegacion>(rol ?? null);

  useEffect(() => {
    if (rol !== undefined) {
      setRolDetectado(rol);
      return;
    }
    let activo = true;
    void fetch('/api/auth/sesion', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<{ rol?: string }>) : null))
      .then((data) => {
        if (!activo) return;
        setRolDetectado(normalizarRol(data?.rol));
      })
      .catch(() => {
        if (activo) setRolDetectado(null);
      });
    return () => {
      activo = false;
    };
  }, [rol]);

  const rolEfectivo = rol !== undefined ? rol : rolDetectado;
  return <SiteHeader nav={construirNav(rolEfectivo, rutaActual)} />;
}
