// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PersonalItem } from '@cafeteria/contracts/cuenta';
import { mockApi } from '../../../test/api-mock.ts';
import { PanelPersonal } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ADMIN_SESION = {
  rol: 'admin',
  nombre: 'Admin',
  mfaVerificado: true,
  mfaConfigurado: true,
  csrf: 'csrf-admin',
};

const PERSONAL_INICIAL: PersonalItem[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    nombre: 'Ana Pérez',
    correo: 'ana@ejemplo.com',
    estado: 'activa',
    mfaConfigurado: true,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    nombre: 'Luis Gómez',
    correo: 'luis@ejemplo.com',
    estado: 'desactivada',
    mfaConfigurado: false,
  },
];

describe('PanelPersonal', () => {
  it('lista el personal con sus estados y permite invitar a una persona enviando CSRF', async () => {
    let items = [...PERSONAL_INICIAL];
    const calls = mockApi({
      sesion: { body: ADMIN_SESION },
      '/api/admin/personal': (call) => {
        if (call.method === 'GET') return { body: { personal: items } };
        items = [
          ...items,
          {
            id: '33333333-3333-4333-8333-333333333333',
            nombre: 'Sofía Ruiz',
            correo: 'sofia@ejemplo.com',
            estado: 'pendiente',
            mfaConfigurado: false,
          },
        ];
        return { status: 201, body: { id: '33333333-3333-4333-8333-333333333333' } };
      },
    });
    const user = userEvent.setup();
    render(<PanelPersonal />);

    expect(await screen.findByText('Ana Pérez')).toBeTruthy();
    expect(screen.getByText('Luis Gómez')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Invitar personal' }));
    await user.type(screen.getByLabelText(/Nombre/), 'Sofía Ruiz');
    await user.type(screen.getByLabelText(/Correo electrónico/), 'sofia@ejemplo.com');
    await user.click(screen.getByRole('button', { name: 'Enviar invitación' }));

    expect(await screen.findByText('Sofía Ruiz')).toBeTruthy();
    const postCall = calls.find((c) => c.ruta === '/api/admin/personal' && c.method === 'POST');
    expect(postCall?.headers['x-csrf-token']).toBe('csrf-admin');
    expect(postCall?.body).toEqual({ nombre: 'Sofía Ruiz', correo: 'sofia@ejemplo.com' });
  });

  it('desactiva y reactiva cuentas de personal enviando CSRF', async () => {
    const calls = mockApi({
      sesion: { body: ADMIN_SESION },
      '/api/admin/personal': { body: { personal: PERSONAL_INICIAL } },
      '/api/admin/personal/11111111-1111-4111-8111-111111111111/desactivar': { status: 204 },
      '/api/admin/personal/22222222-2222-4222-8222-222222222222/reactivar': { status: 204 },
    });
    const user = userEvent.setup();
    render(<PanelPersonal />);

    await screen.findByText('Ana Pérez');
    await user.click(screen.getByRole('button', { name: 'Desactivar' }));
    await waitFor(() =>
      expect(
        calls.find(
          (c) => c.ruta === '/api/admin/personal/11111111-1111-4111-8111-111111111111/desactivar',
        )?.headers['x-csrf-token'],
      ).toBe('csrf-admin'),
    );

    await user.click(screen.getByRole('button', { name: 'Reactivar' }));
    await waitFor(() =>
      expect(
        calls.find(
          (c) => c.ruta === '/api/admin/personal/22222222-2222-4222-8222-222222222222/reactivar',
        )?.headers['x-csrf-token'],
      ).toBe('csrf-admin'),
    );
  });

  it('restablece el 2FA pidiendo confirmar la contraseña primero (reautenticar + restablecer-mfa)', async () => {
    const calls = mockApi({
      sesion: { body: ADMIN_SESION },
      '/api/admin/personal': { body: { personal: PERSONAL_INICIAL } },
      reautenticar: { status: 204 },
      '/api/admin/personal/11111111-1111-4111-8111-111111111111/restablecer-mfa': { status: 204 },
    });
    const user = userEvent.setup();
    render(<PanelPersonal />);

    await screen.findByText('Ana Pérez');
    await user.click(screen.getByRole('button', { name: 'Restablecer 2FA' }));

    const passInput = document.getElementById('admin-contrasena') as HTMLInputElement;
    await user.type(passInput, 'contrasena-admin-segura');
    await user.click(screen.getByRole('button', { name: 'Confirmar y restablecer 2FA' }));

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/Restablecimos el segundo factor/),
    );
    const reauthCall = calls.find((c) => c.ruta === 'reautenticar');
    const resetCall = calls.find(
      (c) => c.ruta === '/api/admin/personal/11111111-1111-4111-8111-111111111111/restablecer-mfa',
    );
    expect(reauthCall?.headers['x-csrf-token']).toBe('csrf-admin');
    expect(reauthCall?.body).toEqual({ contrasena: 'contrasena-admin-segura' });
    expect(resetCall?.headers['x-csrf-token']).toBe('csrf-admin');
  });

  it('maneja 403 de la API para usuarios sin permiso o sin MFA verificado', async () => {
    mockApi({
      sesion: {
        body: {
          rol: 'personal',
          nombre: 'Ana',
          mfaVerificado: true,
          mfaConfigurado: true,
          csrf: 'c',
        },
      },
      '/api/admin/personal': {
        status: 403,
        body: { codigo: 'prohibido', mensaje: 'No tienes permiso para realizar esta acción.' },
      },
    });
    render(<PanelPersonal />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Acceso no permitido' }),
    ).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/No tienes permiso/);
  });

  it('maneja 401 cuando no hay sesión', async () => {
    mockApi({
      sesion: { status: 401, body: { codigo: 'no_autenticado', mensaje: 'Sin sesión.' } },
      '/api/admin/personal': {
        status: 401,
        body: { codigo: 'no_autenticado', mensaje: 'Sin sesión.' },
      },
    });
    render(<PanelPersonal />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tu sesión terminó' }),
    ).toBeTruthy();
  });
});
