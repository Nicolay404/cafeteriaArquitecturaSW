// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
      'Mi cuenta',
    ]);
    expect(construirNav('personal', '/disponibilidad').map((i) => i.label)).toEqual([
      'Inicio',
      'Menú',
      'Mi cuenta',
      'Disponibilidad',
    ]);
    expect(construirNav('admin', '/catalogo').map((i) => i.label)).toEqual([
      'Inicio',
      'Menú',
      'Mi cuenta',
      'Disponibilidad',
      'Catálogo',
      'Personal',
    ]);
  });

  it('detecta el rol de la sesión activa al montarse', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ rol: 'admin' }), { status: 200 })),
    );
    render(<CabeceraPrincipal rutaActual="/menu" />);
    expect(await screen.findByRole('link', { name: 'Catálogo' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Personal' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Disponibilidad' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull();
  });
});
