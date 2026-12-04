'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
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
const CLAVE_ROL_SESSION = 'cafeteria:rol-nav';
let rolCache: RolNavegacion | undefined;
let unidadesCache: number | undefined;

const usarCache = () => process.env.NODE_ENV !== 'test';

/** Lee el último rol conocido en memoria o sessionStorage para evitar parpadeos al navegar. */
export function leerRolCacheado(): RolNavegacion {
  if (!usarCache()) return null;
  if (rolCache !== undefined) return rolCache;
  if (typeof window === 'undefined') return null;
  try {
    const guardado = window.sessionStorage.getItem(CLAVE_ROL_SESSION);
    rolCache = normalizarRol(guardado);
    return rolCache;
  } catch {
    return null;
  }
}

/** Guarda el rol conocido para que el siguiente cambio de pantalla no muestre enlaces de invitado. */
export function guardarRolCacheado(rol: RolNavegacion): void {
  if (!usarCache()) return;
  rolCache = rol;
  if (typeof window === 'undefined') return;
  try {
    if (rol) window.sessionStorage.setItem(CLAVE_ROL_SESSION, rol);
    else window.sessionStorage.removeItem(CLAVE_ROL_SESSION);
  } catch {
    // sessionStorage puede estar deshabilitado en modo privado estricto.
  }
}

const sinSuscripcion = () => () => undefined;
const sinRol = (): RolNavegacion => null;

/**
 * Rol guardado, apto para usarse al dibujar: en el servidor y durante la hidratación vale `null`
 * (igual en ambos lados) y justo después toma el valor guardado en el navegador.
 */
export function useRolCacheado(): RolNavegacion {
  return useSyncExternalStore(sinSuscripcion, leerRolCacheado, sinRol);
}

export function CabeceraPrincipal({
  rutaActual,
  rol,
}: Readonly<{
  rutaActual: string;
  rol?: RolNavegacion;
}>) {
  const cacheado = useRolCacheado();
  // `undefined` mientras la sesión no responde: entretanto vale el último rol conocido.
  const [rolDetectado, setRolDetectado] = useState<RolNavegacion | undefined>(rol);
  const [unidades, setUnidades] = useState<number | undefined>(
    usarCache() ? unidadesCache : undefined,
  );

  useEffect(() => {
    if (rol !== undefined) {
      guardarRolCacheado(rol);
      setRolDetectado(rol);
      return;
    }
    let activo = true;
    void fetch('/api/auth/sesion', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<{ rol?: string }>) : null))
      .then((data) => {
        if (!activo) return;
        const nuevoRol = normalizarRol(data?.rol);
        guardarRolCacheado(nuevoRol);
        setRolDetectado(nuevoRol);
      })
      .catch(() => {
        if (activo) setRolDetectado(null);
      });
    return () => {
      activo = false;
    };
  }, [rol]);

  const detectado = rolDetectado === undefined ? cacheado : rolDetectado;
  const rolEfectivo = rol !== undefined ? rol : detectado;

  useEffect(() => {
    if (rolEfectivo !== 'cliente') return;
    let activo = true;
    const dejarDeEscuchar = escucharCambioCarrito((n) => {
      if (activo) {
        if (usarCache()) unidadesCache = n;
        setUnidades(n);
      }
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
        if (usarCache()) unidadesCache = total;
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
