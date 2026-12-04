// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { avisarCambioCarrito } from './carrito-eventos.ts';
import { CabeceraPrincipal, construirNav } from './navegacion.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('construirNav y CabeceraPrincipal', () => {
  it('devuelve el orden exacto sin sesión', () => {
    expect(construirNav(null, '/').map((i) => [i.label, i.href])).toEqual([
      ['Inicio', '/'],
      ['Menú', '/menu'],
      ['Iniciar sesión', '/acceso'],
      ['Crear cuenta', '/registro'],
    ]);
  });

  it('devuelve el orden exacto para cliente, personal y administrador', () => {
    expect(construirNav('cliente', '/menu').map((i) => i.label)).toEqual([
      'Inicio',
      'Menú',
      'Carrito',
      'Mi cuenta',
    ]);
    expect(construirNav('personal', '/disponibilidad').map((i) => i.label)).toEqual([
      'Inicio',
      'Menú',
      'Mi cuenta',
      'Disponibilidad',
      'Caja y pagos',
    ]);
    expect(construirNav('admin', '/catalogo').map((i) => i.label)).toEqual([
      'Inicio',
      'Menú',
      'Mi cuenta',
      'Disponibilidad',
      'Caja y pagos',
      'Catálogo',
      'Promociones',
      'Personal',
      'Reportes',
      'Auditoría',
      'Configuración',
    ]);
    const promociones = construirNav('admin', '/promociones').find(
      (i) => i.label === 'Promociones',
    );
    expect(promociones).toEqual({ href: '/promociones', label: 'Promociones', current: true });
    for (const rol of ['cliente', 'personal', null] as const) {
      const nav = construirNav(rol, '/');
      expect(nav.some((i) => i.href === '/promociones')).toBe(false);
      expect(nav.some((i) => i.href === '/reportes')).toBe(false);
      expect(nav.some((i) => i.href === '/auditoria')).toBe(false);
      expect(nav.some((i) => i.href === '/configuracion')).toBe(false);
    }
  });

  it('T021: el carrito muestra sus unidades y tiene un nombre accesible completo', () => {
    const carrito = (unidades?: number) =>
      construirNav('cliente', '/carrito', unidades).find((i) => i.href === '/carrito');
    expect(carrito()).toEqual({
      href: '/carrito',
      label: 'Carrito',
      icono: 'carrito',
      current: true,
    });
    expect(carrito(0)).toMatchObject({ label: 'Carrito', ariaLabel: 'Carrito, vacío' });
    expect(carrito(1)).toMatchObject({ label: 'Carrito (1)', ariaLabel: 'Carrito, 1 producto' });
    expect(carrito(3)).toMatchObject({ label: 'Carrito (3)', ariaLabel: 'Carrito, 3 productos' });
    for (const rol of ['personal', 'admin', null] as const)
      expect(construirNav(rol, '/').some((i) => i.href === '/carrito')).toBe(false);
  });

  it('T021: para un cliente consulta las unidades y las actualiza al cambiar el carrito', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        String(url) === '/api/carrito'
          ? new Response(JSON.stringify({ lineas: [{ cantidad: 2 }, { cantidad: 1 }] }))
          : new Response('{}', { status: 404 }),
      ),
    );
    render(<CabeceraPrincipal rutaActual="/menu" rol="cliente" />);
    const enlace = await screen.findByRole('link', { name: 'Carrito, 3 productos' });
    expect(enlace.textContent).toBe('Carrito (3)');
    expect(enlace.getAttribute('href')).toBe('/carrito');
    act(() => avisarCambioCarrito(5));
    expect(await screen.findByRole('link', { name: 'Carrito, 5 productos' })).toBeTruthy();
  });

  it('T021: si el carrito no responde, el enlace sigue disponible sin contador', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    render(<CabeceraPrincipal rutaActual="/menu" rol="cliente" />);
    expect((await screen.findByRole('link', { name: 'Carrito' })).getAttribute('href')).toBe(
      '/carrito',
    );
  });

  it('detecta el rol de la sesión activa al montarse', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ rol: 'admin' }), { status: 200 })),
    );
    render(<CabeceraPrincipal rutaActual="/menu" />);
    expect(await screen.findByRole('link', { name: 'Catálogo' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Promociones' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Personal' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Disponibilidad' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull();
  });
});
