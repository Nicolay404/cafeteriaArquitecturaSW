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
