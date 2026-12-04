'use client';

import { useEffect, useState } from 'react';
import { SiteHeader } from '@cafeteria/ui';
import type { NavItem } from '@cafeteria/ui';
import { escucharCambioCarrito } from './carrito-eventos.ts';

export type RolNavegacion = 'cliente' | 'personal' | 'admin' | null;

export function normalizarRol(rol: string | null | undefined): RolNavegacion {
  if (rol === 'cliente' || rol === 'personal' || rol === 'admin') return rol;
  return null;
}

/** Enlace al carrito con el número de unidades en el texto y un nombre accesible completo. */
function itemCarrito(rutaActual: string, unidades: number | undefined): NavItem {
  const conCantidad = unidades !== undefined && unidades > 0;
  return {
    href: '/carrito',
    label: conCantidad ? `Carrito (${String(unidades)})` : 'Carrito',
    icono: 'carrito',
    current: rutaActual === '/carrito',
    ...(unidades === undefined ? {} : { ariaLabel: nombreAccesibleCarrito(unidades) }),
  };
}

/**
 * Navegación principal única para toda la aplicación, ordenada por sesión y rol.
 * Ocultar enlaces según rol mejora la claridad, pero nunca sustituye la verificación
 * de permisos y MFA en el servidor. El carrito solo aparece para clientes (Spec #4, T021).
 */
/** Nombre accesible del enlace al carrito: incluye el texto visible y cuántos productos hay. */
function nombreAccesibleCarrito(unidades: number): string {
  if (unidades === 0) return 'Carrito, vacío';
  return `Carrito, ${String(unidades)} ${unidades === 1 ? 'producto' : 'productos'}`;
}

export function construirNav(
  rol: RolNavegacion,
  rutaActual: string,
  unidadesCarrito?: number,
): NavItem[] {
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
  ];

  if (rol === 'cliente') items.push(itemCarrito(rutaActual, unidadesCarrito));

  items.push({ href: '/cuenta', label: 'Mi cuenta', current: rutaActual === '/cuenta' });

  if (rol === 'personal' || rol === 'admin') {
    items.push(
      {
        href: '/disponibilidad',
        label: 'Disponibilidad',
        current: rutaActual === '/disponibilidad',
      },
      {
        href: '/pagos',
        label: 'Caja y pagos',
        current: rutaActual === '/pagos',
      },
    );
  }

  if (rol === 'admin') {
    items.push(
      { href: '/catalogo', label: 'Catálogo', current: rutaActual === '/catalogo' },
      { href: '/promociones', label: 'Promociones', current: rutaActual === '/promociones' },
      { href: '/personal', label: 'Personal', current: rutaActual === '/personal' },
      { href: '/reportes', label: 'Reportes', current: rutaActual === '/reportes' },
      { href: '/auditoria', label: 'Auditoría', current: rutaActual === '/auditoria' },
      { href: '/configuracion', label: 'Configuración', current: rutaActual === '/configuracion' },
    );
  }

  return items;
}

/**
 * Cabecera compartida que muestra la navegación según la sesión y el rol.
 * Si el componente padre ya conoce el rol, pásalo en `rol` para evitar otra llamada;
 * si se omite, consulta `/api/auth/sesion` en el cliente. Para un cliente consulta una vez
 * cuántas unidades tiene en el carrito y se actualiza con el evento `carrito:cambio`.
 */
export function CabeceraPrincipal({
  rutaActual,
  rol,
}: Readonly<{
  rutaActual: string;
  rol?: RolNavegacion;
}>) {
  const [rolDetectado, setRolDetectado] = useState<RolNavegacion>(rol ?? null);
  const [unidades, setUnidades] = useState<number | undefined>(undefined);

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

  useEffect(() => {
    if (rolEfectivo !== 'cliente') return;
    let activo = true;
    const dejarDeEscuchar = escucharCambioCarrito((n) => {
      if (activo) setUnidades(n);
    });
    void fetch('/api/carrito', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) =>
        res.ok ? (res.json() as Promise<{ lineas?: { cantidad?: unknown }[] }>) : null,
      )
      .then((data) => {
        if (!activo || !data?.lineas) return;
        const total = data.lineas.reduce(
          (suma, l) => suma + (typeof l.cantidad === 'number' ? l.cantidad : 0),
          0,
        );
        setUnidades((previo) => previo ?? total);
      })
      .catch(() => undefined);
    return () => {
      activo = false;
      dejarDeEscuchar();
    };
  }, [rolEfectivo]);

  return <SiteHeader nav={construirNav(rolEfectivo, rutaActual, unidades)} />;
}
