// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../../test/api-mock.ts';
import { FormularioInvitacion } from './formulario.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TOKEN = 'A'.repeat(43);

describe('FormularioInvitacion', () => {
  it('sin token muestra que la invitación no sirve', () => {
    render(<FormularioInvitacion token="" />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Esta invitación no sirve' }),
    ).toBeTruthy();
  });

  it('rechaza contraseñas cortas sin llamar a la API', async () => {
    const calls = mockApi({});
    const user = userEvent.setup();
    render(<FormularioInvitacion token={TOKEN} />);

    await user.type(document.getElementById('contrasena')!, 'corta');
    await user.click(screen.getByRole('button', { name: 'Activar mi cuenta' }));

    expect(calls).toEqual([]);
    expect(document.getElementById('contrasena-error')?.textContent).toMatch(/12 caracteres/);
  });

  it('envía el token y la contraseña y confirma la activación', async () => {
    const calls = mockApi({ 'invitacion/aceptar': { status: 204 } });
    const user = userEvent.setup();
    render(<FormularioInvitacion token={TOKEN} />);

    await user.type(document.getElementById('contrasena')!, 'una frase larga y segura');
    await user.click(screen.getByRole('button', { name: 'Activar mi cuenta' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Cuenta activada' })).toBeTruthy();
    expect(calls[0]?.body).toEqual({ token: TOKEN, contrasena: 'una frase larga y segura' });
    expect(screen.getAllByRole('link', { name: 'Iniciar sesión' })[0]?.getAttribute('href')).toBe(
      '/acceso',
    );
  });

  it('ante un 410 indica que el enlace caducó o ya se usó', async () => {
    mockApi({
      'invitacion/aceptar': {
        status: 410,
        body: { codigo: 'enlace_caducado', mensaje: 'Caducó.' },
      },
    });
    const user = userEvent.setup();
    render(<FormularioInvitacion token={TOKEN} />);

    await user.type(document.getElementById('contrasena')!, 'una frase larga y segura');
    await user.click(screen.getByRole('button', { name: 'Activar mi cuenta' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Esta invitación no sirve' }),
    ).toBeTruthy();
  });
});
