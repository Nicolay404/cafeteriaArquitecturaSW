// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../../test/api-mock.ts';
import { PanelPrivacidad } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SESION = {
  rol: 'cliente',
  nombre: 'Ana',
  mfaVerificado: true,
  mfaConfigurado: false,
  csrf: 'csrf-priv',
};

const DATOS = {
  datos: [
    {
      dato: 'Nombre y correo',
      finalidad: 'Gestionar tu cuenta y pedidos',
      base: 'Ejecución de contrato',
      retencion: 'Mientras la cuenta esté activa',
    },
  ],
};

const CONSENTIMIENTOS = {
  consentimientos: [
    {
      finalidad: 'politica_privacidad',
      opcional: false,
      estado: 'otorgado',
      cambiadoEn: '2026-11-20T12:00:00.000Z',
    },
    {
      finalidad: 'marketing',
      opcional: true,
      estado: 'retirado',
      cambiadoEn: null,
    },
    {
      finalidad: 'personalizacion',
      opcional: true,
      estado: 'otorgado',
      cambiadoEn: '2026-11-21T12:00:00.000Z',
    },
  ],
  historial: [],
};

describe('PanelPrivacidad', () => {
  it('muestra inventario, política solo lectura y permite cambiar consentimientos opcionales con CSRF', async () => {
    const calls = mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo/datos': { body: DATOS },
      '/api/clientes/yo/consentimientos': { body: CONSENTIMIENTOS },
      '/api/clientes/yo/consentimientos/marketing': {
        body: {
          consentimientos: CONSENTIMIENTOS.consentimientos.map((c) =>
            c.finalidad === 'marketing'
              ? { ...c, estado: 'otorgado', cambiadoEn: '2026-11-28T18:00:00.000Z' }
              : c,
          ),
          historial: [],
        },
      },
    });
    const user = userEvent.setup();
    render(<PanelPrivacidad />);

    expect(await screen.findByText('Nombre y correo')).toBeTruthy();
    expect(screen.getByText('Necesario para la cuenta')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Otorgar comunicaciones de marketing/ }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/Registramos tu consentimiento/),
    );
    const put = calls.find((c) => c.ruta === '/api/clientes/yo/consentimientos/marketing');
    expect(put?.method).toBe('PUT');
    expect(put?.headers['x-csrf-token']).toBe('csrf-priv');
    expect(put?.body).toEqual({ estado: 'otorgado' });
  });

  it('descarga la exportación JSON reintentando ante 403 reautenticacion_requerida', async () => {
    let intento = 0;
    mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo/datos': { body: DATOS },
      '/api/clientes/yo/consentimientos': { body: CONSENTIMIENTOS },
      reautenticar: { status: 204 },
      '/api/clientes/yo/exportacion': () => {
        intento += 1;
        if (intento === 1) {
          return {
            status: 403,
            body: { codigo: 'reautenticacion_requerida', mensaje: 'Confirma tu contraseña.' },
          };
        }
        return {
          body: {
            formato: 'cafeteria-export/1',
            generadoEn: '2026-11-28T18:00:00.000Z',
            perfil: null,
            consentimientos: [],
            solicitudes: [],
            pedidos: [],
            cuenta: {
              rol: 'cliente',
              estado: 'activa',
              creadaEn: '2026-11-20T12:00:00.000Z',
              correoConfirmadoEn: null,
              segundoFactorActivo: false,
              eventosDeSeguridad: [],
            },
          },
        };
      },
    });
    const createObjectURL = vi.fn(() => 'blob:export');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    const user = userEvent.setup();
    render(<PanelPrivacidad />);

    await user.click(await screen.findByRole('button', { name: /Descargar mis datos/ }));
    await user.type(document.getElementById('reauth-contrasena')!, 'mi frase secreta');
    await user.click(screen.getByRole('button', { name: 'Confirmar y continuar' }));

    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:export');
  });

  it('exige escribir ELIMINAR y explica pendiente_de_pedidos si hay pedido en curso', async () => {
    const calls = mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo/datos': { body: DATOS },
      '/api/clientes/yo/consentimientos': { body: CONSENTIMIENTOS },
      '/api/clientes/yo': { status: 202, body: { estado: 'pendiente_de_pedidos' } },
    });
    const user = userEvent.setup();
    render(<PanelPrivacidad />);

    const input = await screen.findByLabelText(/Escribe ELIMINAR/);
    await user.type(input, 'borrar');
    await user.click(screen.getByRole('button', { name: /Eliminar mi cuenta/ }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(document.getElementById('confirmacion-error')?.textContent).toMatch(/ELIMINAR/);

    await user.clear(input);
    await user.type(input, 'ELIMINAR');
    await user.click(screen.getByRole('button', { name: /Eliminar mi cuenta/ }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/pedido en curso/));
    const del = calls.find((c) => c.ruta === '/api/clientes/yo' && c.method === 'DELETE');
    expect(del?.headers['x-csrf-token']).toBe('csrf-priv');
    expect(del?.body).toEqual({ confirmacion: 'ELIMINAR' });
  });

  it('muestra confirmación definitiva cuando la eliminación responde completada', async () => {
    mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo/datos': { body: DATOS },
      '/api/clientes/yo/consentimientos': { body: CONSENTIMIENTOS },
      '/api/clientes/yo': { status: 202, body: { estado: 'completada' } },
    });
    const user = userEvent.setup();
    render(<PanelPrivacidad />);

    await user.type(await screen.findByLabelText(/Escribe ELIMINAR/), 'ELIMINAR');
    await user.click(screen.getByRole('button', { name: /Eliminar mi cuenta/ }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tu cuenta fue eliminada' }),
    ).toBeTruthy();
  });
});
