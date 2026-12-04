// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, mockLocation } from '../../../test/api-mock.ts';
import { Panel } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Panel de la cuenta', () => {
  it('mientras carga anuncia que está cargando', () => {
    mockApi({ sesion: { body: { rol: 'cliente', nombre: 'Ana', csrf: 'c' } } });
    render(<Panel />);
    expect(screen.getByRole('status').textContent).toMatch(/Cargando/);
  });

  it('con sesión de cliente saluda y muestra enlaces a perfil, pedidos y privacidad', async () => {
    mockApi({ sesion: { body: { rol: 'cliente', nombre: 'Ana Pérez', csrf: 'c' } } });
    render(<Panel />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Hola, Ana Pérez' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mi perfil' }).getAttribute('href')).toBe('/perfil');
    expect(screen.getByRole('link', { name: 'Mis pedidos' }).getAttribute('href')).toBe('/pedidos');
    expect(screen.getByRole('link', { name: 'Privacidad y mis datos' }).getAttribute('href')).toBe(
      '/privacidad',
    );
  });

  it('con sesión de personal o admin no muestra enlaces de cliente', async () => {
    mockApi({ sesion: { body: { rol: 'personal', nombre: 'Luis', csrf: 'c' } } });
    render(<Panel />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Hola, Luis' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Perfil' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Pedidos' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Privacidad' })).toBeNull();
  });

  it('T031: con sesión de administrador muestra accesos a reportes, auditoría y configuración', async () => {
    mockApi({
      sesion: {
        body: {
          rol: 'admin',
          nombre: 'Sofía',
          mfaConfigurado: true,
          mfaVerificado: true,
          csrf: 'c',
        },
      },
    });
    render(<Panel />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Hola, Sofía' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver reportes' }).getAttribute('href')).toBe(
      '/reportes',
    );
    expect(screen.getByRole('link', { name: 'Consultar auditoría' }).getAttribute('href')).toBe(
      '/auditoria',
    );
    expect(screen.getByRole('link', { name: 'Abrir configuración' }).getAttribute('href')).toBe(
      '/configuracion',
    );
  });

  it('sin nombre usa un título neutro', async () => {
    mockApi({ sesion: { body: { rol: 'cliente', nombre: null, csrf: 'c' } } });
    render(<Panel />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeTruthy();
  });

  it('cerrar sesión manda el token CSRF y vuelve a /acceso', async () => {
    const calls = mockApi({
      sesion: { body: { rol: 'cliente', nombre: 'Ana', csrf: 'token-csrf' } },
      cierre: { status: 204 },
    });
    const assign = mockLocation();
    render(<Panel />);
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/acceso'));
    const logout = calls.find((call) => call.ruta === 'cierre');
    expect(logout?.headers['x-csrf-token']).toBe('token-csrf');
  });

  it('sin sesión (401) dice que terminó y ofrece iniciar sesión', async () => {
    mockApi({
      sesion: { status: 401, body: { codigo: 'no_autenticado', mensaje: 'Inicia sesión.' } },
    });
    render(<Panel />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tu sesión terminó' }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Iniciar sesión' }).getAttribute('href')).toBe(
      '/acceso',
    );
  });

  it('otro fallo (503) pide recargar sin mandar a iniciar sesión', async () => {
    mockApi({
      sesion: { status: 503, body: { codigo: 'servicio_no_disponible', mensaje: 'x' } },
    });
    render(<Panel />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Recarga la página/);
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull();
  });
});
