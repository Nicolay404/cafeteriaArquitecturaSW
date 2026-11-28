// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, mockLocation } from '../../../../test/api-mock.ts';
import { VerificarMfa } from './verificar.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SESION = {
  rol: 'personal',
  nombre: 'Ana',
  mfaVerificado: false,
  mfaConfigurado: true,
  csrf: 'csrf-verificar',
};

describe('VerificarMfa', () => {
  it('verifica con código TOTP de 6 dígitos enviando CSRF y navega a /cuenta', async () => {
    const calls = mockApi({
      sesion: { body: SESION },
      'mfa/verificar': { status: 204 },
    });
    const assign = mockLocation();
    const user = userEvent.setup();
    render(<VerificarMfa />);

    const input = await screen.findByLabelText(/Código de 6 dígitos/);
    await user.type(input, '123456');
    await user.click(screen.getByRole('button', { name: 'Verificar y entrar' }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/cuenta'));
    const verifyCall = calls.find((c) => c.ruta === 'mfa/verificar');
    expect(verifyCall?.headers['x-csrf-token']).toBe('csrf-verificar');
    expect(verifyCall?.body).toEqual({ codigo: '123456' });
  });

  it('permite cambiar a código de recuperación y enviarlo con CSRF', async () => {
    const calls = mockApi({
      sesion: { body: SESION },
      'mfa/verificar': { status: 204 },
    });
    const assign = mockLocation();
    const user = userEvent.setup();
    render(<VerificarMfa />);

    await screen.findByLabelText(/Código de 6 dígitos/);
    await user.click(screen.getByRole('button', { name: 'Usar un código de recuperación' }));
    await user.type(screen.getByLabelText(/Código de recuperación/), 'abcde-12345');
    await user.click(screen.getByRole('button', { name: 'Verificar y entrar' }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('/cuenta'));
    const verifyCall = calls.find((c) => c.ruta === 'mfa/verificar');
    expect(verifyCall?.body).toEqual({ codigoRecuperacion: 'abcde-12345' });
  });

  it('muestra tiempo de espera legible ante un 429', async () => {
    mockApi({
      sesion: { body: SESION },
      'mfa/verificar': {
        status: 429,
        headers: { 'retry-after': '180' },
        body: { codigo: 'demasiados_intentos', mensaje: 'Bloqueado.' },
      },
    });
    const user = userEvent.setup();
    render(<VerificarMfa />);

    await user.type(await screen.findByLabelText(/Código de 6 dígitos/), '123456');
    await user.click(screen.getByRole('button', { name: 'Verificar y entrar' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/Espera 3 minutos/);
  });

  it('permite cerrar sesión desde la verificación enviando CSRF', async () => {
    const calls = mockApi({
      sesion: { body: SESION },
      cierre: { status: 204 },
    });
    const assign = mockLocation();
    const user = userEvent.setup();
    render(<VerificarMfa />);

    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/acceso'));
    expect(calls.find((c) => c.ruta === 'cierre')?.headers['x-csrf-token']).toBe('csrf-verificar');
  });
});
