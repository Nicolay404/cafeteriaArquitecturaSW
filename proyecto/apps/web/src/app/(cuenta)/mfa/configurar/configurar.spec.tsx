// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../../../test/api-mock.ts';
import { ConfigurarMfa } from './configurar.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SESION = {
  rol: 'personal',
  nombre: 'Ana',
  mfaVerificado: false,
  mfaConfigurado: false,
  csrf: 'csrf-mfa',
};

const INICIO = {
  secreto: 'JBSWY3DPEHPK3PXP',
  uri: 'otpauth://totp/Cafeteria:ana@ejemplo.com?secret=JBSWY3DPEHPK3PXP&issuer=Cafeteria',
};

describe('ConfigurarMfa', () => {
  it('inicia la configuración con CSRF, dibuja el QR en SVG y muestra el secreto en texto', async () => {
    const calls = mockApi({
      sesion: { body: SESION },
      'mfa/activar/iniciar': { body: INICIO },
    });
    render(<ConfigurarMfa />);

    expect(await screen.findByRole('img', { name: /Código QR/ })).toBeTruthy();
    expect(screen.getByTestId('mfa-secreto').textContent).toContain('JBSW Y3DP EHPK 3PXP');

    const startCall = calls.find((c) => c.ruta === 'mfa/activar/iniciar');
    expect(startCall?.headers['x-csrf-token']).toBe('csrf-mfa');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('valida el código antes de llamar a la API y muestra error en el campo', async () => {
    const calls = mockApi({
      sesion: { body: SESION },
      'mfa/activar/iniciar': { body: INICIO },
    });
    const user = userEvent.setup();
    render(<ConfigurarMfa />);

    await screen.findByTestId('mfa-secreto');
    await user.type(screen.getByLabelText(/Código de 6 dígitos/), '123');
    await user.click(screen.getByRole('button', { name: 'Activar segundo factor' }));

    expect(calls.some((c) => c.ruta === 'mfa/activar/confirmar')).toBe(false);
    expect(document.getElementById('codigo-error')?.textContent).toMatch(/6 dígitos/);
  });

  it('activa el 2FA con CSRF y muestra los códigos de recuperación en minúsculas una sola vez', async () => {
    const codigos = ['abcde-12345', 'fghij-67890'];
    const calls = mockApi({
      sesion: { body: SESION },
      'mfa/activar/iniciar': { body: INICIO },
      'mfa/activar/confirmar': { body: { codigosRecuperacion: codigos } },
    });
    const createObjectURL = vi.fn(() => 'blob:codigos');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    const user = userEvent.setup();
    render(<ConfigurarMfa />);

    await screen.findByTestId('mfa-secreto');
    await user.type(screen.getByLabelText(/Código de 6 dígitos/), '654321');
    await user.click(screen.getByRole('button', { name: 'Activar segundo factor' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Segundo factor activado' }),
    ).toBeTruthy();
    expect(screen.getByText('abcde-12345')).toBeTruthy();
    expect(screen.getByText('fghij-67890')).toBeTruthy();

    const confirmCall = calls.find((c) => c.ruta === 'mfa/activar/confirmar');
    expect(confirmCall?.headers['x-csrf-token']).toBe('csrf-mfa');
    expect(confirmCall?.body).toEqual({ codigo: '654321' });

    await user.click(screen.getByRole('button', { name: /Descargar códigos/ }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:codigos');
  });

  it('si la sesión expiró (401) pide volver a iniciar sesión', async () => {
    mockApi({
      sesion: { status: 401, body: { codigo: 'no_autenticado', mensaje: 'Sin sesión.' } },
    });
    render(<ConfigurarMfa />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tu sesión terminó' }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'Iniciar sesión' })[0]?.getAttribute('href')).toBe(
        '/acceso',
      ),
    );
  });
});
