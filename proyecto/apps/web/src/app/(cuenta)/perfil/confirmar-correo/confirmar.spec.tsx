// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../../../test/api-mock.ts';
import { ConfirmarCorreoNuevo } from './confirmar.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TOKEN = 'B'.repeat(43);
const SESION = {
  rol: 'cliente',
  nombre: 'Ana',
  mfaVerificado: true,
  mfaConfigurado: false,
  csrf: 'csrf-confirmar',
};

describe('ConfirmarCorreoNuevo', () => {
  it('sin token válido indica que el enlace no sirve', () => {
    render(<ConfirmarCorreoNuevo token="" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Este enlace no sirve' })).toBeTruthy();
  });

  it('confirma el correo nuevo con CSRF y reintenta tras 403 reautenticacion_requerida', async () => {
    let intento = 0;
    const calls = mockApi({
      sesion: { body: SESION },
      reautenticar: { status: 204 },
      '/api/clientes/yo/correo/confirmar': () => {
        intento += 1;
        if (intento === 1) {
          return {
            status: 403,
            body: { codigo: 'reautenticacion_requerida', mensaje: 'Confirma tu contraseña.' },
          };
        }
        return { status: 204 };
      },
    });
    const user = userEvent.setup();
    render(<ConfirmarCorreoNuevo token={TOKEN} />);

    await user.click(await screen.findByRole('button', { name: 'Confirmar correo nuevo' }));
    await user.type(document.getElementById('reauth-contrasena')!, 'mi frase secreta');
    await user.click(screen.getByRole('button', { name: 'Confirmar y continuar' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Correo actualizado' })).toBeTruthy(),
    );
    const confirmCalls = calls.filter((c) => c.ruta === '/api/clientes/yo/correo/confirmar');
    expect(confirmCalls).toHaveLength(2);
    expect(confirmCalls[0]?.headers['x-csrf-token']).toBe('csrf-confirmar');
    expect(confirmCalls[0]?.body).toEqual({ token: TOKEN });
  });

  it('ante 410 enlace caducado muestra que no sirve', async () => {
    mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo/correo/confirmar': {
        status: 410,
        body: { codigo: 'enlace_caducado', mensaje: 'El enlace caducó.' },
      },
    });
    const user = userEvent.setup();
    render(<ConfirmarCorreoNuevo token={TOKEN} />);

    await user.click(await screen.findByRole('button', { name: 'Confirmar correo nuevo' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Este enlace no sirve' }),
    ).toBeTruthy();
  });
});

describe('ConfirmarCorreoNuevo — respuestas que impiden confirmar', () => {
  const fallo = (status: number, codigo: string, mensaje: string) => ({
    status,
    body: { codigo, mensaje },
  });

  async function confirmarCon(status: number, codigo: string, mensaje: string) {
    mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo/correo/confirmar': fallo(status, codigo, mensaje),
    });
    const user = userEvent.setup();
    render(<ConfirmarCorreoNuevo token={TOKEN} />);
    await user.click(await screen.findByRole('button', { name: 'Confirmar correo nuevo' }));
  }

  it('sin sesión pide iniciarla', async () => {
    mockApi({ sesion: fallo(401, 'no_autenticado', 'Inicia sesión.') });
    render(<ConfirmarCorreoNuevo token={TOKEN} />);
    expect(await screen.findByRole('heading', { name: 'Tu sesión terminó' })).toBeTruthy();
  });

  it('si no puede comprobar la sesión muestra el motivo', async () => {
    mockApi({ sesion: fallo(503, 'no_disponible', 'Servicio no disponible.') });
    render(<ConfirmarCorreoNuevo token={TOKEN} />);
    expect(await screen.findByText('Servicio no disponible.')).toBeTruthy();
  });

  it.each([
    [401, 'no_autenticado', 'Tu sesión terminó'],
    [403, 'prohibido', 'Acceso no permitido'],
  ])('al confirmar, un %i cambia de pantalla', async (status, codigo, titulo) => {
    await confirmarCon(status, codigo, 'No es posible.');
    expect(await screen.findByRole('heading', { level: 1, name: titulo })).toBeTruthy();
  });

  it.each([
    [429, /Demasiados intentos\. Espera/],
    [500, /Algo salió mal/],
  ])('al confirmar, un %i se explica sin perder el botón', async (status, texto) => {
    await confirmarCon(status, 'error', 'Algo salió mal.');
    expect(await screen.findByText(texto)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirmar correo nuevo' })).toBeTruthy();
  });
});
