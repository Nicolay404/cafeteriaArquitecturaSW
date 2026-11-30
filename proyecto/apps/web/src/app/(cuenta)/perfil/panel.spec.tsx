// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../../test/api-mock.ts';
import { PanelPerfil } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SESION = {
  rol: 'cliente',
  nombre: 'Ana Pérez',
  mfaVerificado: true,
  mfaConfigurado: false,
  csrf: 'csrf-cliente',
};

const PERFIL = {
  nombre: 'Ana Pérez',
  correo: 'ana@ejemplo.com',
  telefono: '+593991234567',
  preferencias: {},
  correoPendiente: null,
};

describe('PanelPerfil', () => {
  it('muestra los datos, avisa si hay correoPendiente y guarda teléfono vacío como null', async () => {
    const calls = mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo': (call) => {
        if (call.method === 'GET') {
          return { body: { ...PERFIL, correoPendiente: 'nueva@ejemplo.com' } };
        }
        return {
          body: {
            ...PERFIL,
            nombre: 'Ana María',
            telefono: null,
            correoPendiente: 'nueva@ejemplo.com',
          },
        };
      },
    });
    const user = userEvent.setup();
    render(<PanelPerfil />);

    expect(await screen.findByText(/nueva@ejemplo\.com/)).toBeTruthy();
    const nombreInput = screen.getByLabelText(/Nombre/);
    const telInput = screen.getByLabelText(/Teléfono/);
    await user.clear(nombreInput);
    await user.type(nombreInput, 'Ana María');
    await user.clear(telInput);
    await user.click(screen.getByRole('button', { name: 'Guardar datos' }));

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/Guardamos los cambios/),
    );
    const patch = calls.find((c) => c.ruta === '/api/clientes/yo' && c.method === 'PATCH');
    expect(patch?.headers['x-csrf-token']).toBe('csrf-cliente');
    expect(patch?.body).toEqual({ nombre: 'Ana María', telefono: null });
  });

  it('valida el formato del teléfono sin llamar a la API', async () => {
    const calls = mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo': { body: PERFIL },
    });
    const user = userEvent.setup();
    render(<PanelPerfil />);

    const telInput = await screen.findByLabelText(/Teléfono/);
    await user.clear(telInput);
    await user.type(telInput, '0991234567');
    await user.click(screen.getByRole('button', { name: 'Guardar datos' }));

    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    expect(document.getElementById('telefono-error')?.textContent).toMatch(/\+593991234567/);
  });

  it('ante 403 reautenticacion_requerida al cambiar correo pide contraseña y repite la acción', async () => {
    let intento = 0;
    const calls = mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo': { body: PERFIL },
      reautenticar: { status: 204 },
      '/api/clientes/yo/correo': () => {
        intento += 1;
        if (intento === 1) {
          return {
            status: 403,
            body: { codigo: 'reautenticacion_requerida', mensaje: 'Confirma tu contraseña.' },
          };
        }
        return { status: 202, body: {} };
      },
    });
    const user = userEvent.setup();
    render(<PanelPerfil />);

    await user.type(await screen.findByLabelText(/Correo electrónico nuevo/), 'otra@ejemplo.com');
    await user.click(screen.getByRole('button', { name: 'Solicitar cambio de correo' }));

    const passInput = await screen.findByLabelText(/^Contraseña actual/, {
      selector: '#reauth-contrasena',
    });
    await user.type(passInput, 'mi frase secreta larga');
    await user.click(screen.getByRole('button', { name: 'Confirmar y continuar' }));

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/Enviamos un enlace de confirmación/),
    );
    expect(calls.find((c) => c.ruta === 'reautenticar')?.headers['x-csrf-token']).toBe(
      'csrf-cliente',
    );
    expect(calls.filter((c) => c.ruta === '/api/clientes/yo/correo')).toHaveLength(2);
  });

  it('401 contrasena_incorrecta al cambiar contraseña muestra el error sin terminar la sesión', async () => {
    mockApi({
      sesion: { body: SESION },
      '/api/clientes/yo': { body: PERFIL },
      '/api/clientes/yo/contrasena': {
        status: 401,
        body: { codigo: 'contrasena_incorrecta', mensaje: 'La contraseña actual no es correcta.' },
      },
    });
    const user = userEvent.setup();
    render(<PanelPerfil />);

    await screen.findByLabelText(/Nombre/);
    await user.type(document.getElementById('actual')!, 'clave equivocada');
    await user.type(document.getElementById('nueva')!, 'una frase nueva suficientemente larga');
    await user.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(/no es correcta/);
    expect(screen.queryByRole('heading', { level: 1, name: 'Tu sesión terminó' })).toBeNull();
  });

  it('maneja 403 rol_no_permitido', async () => {
    mockApi({
      sesion: { body: { ...SESION, rol: 'personal' } },
      '/api/clientes/yo': {
        status: 403,
        body: { codigo: 'rol_no_permitido', mensaje: 'Esta sección es solo para clientes.' },
      },
    });
    render(<PanelPerfil />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Acceso no permitido' }),
    ).toBeTruthy();
  });
});

describe('PanelPerfil con la carga repetida', () => {
  it('una carga descartada que llega tarde no borra lo que ya se escribió', async () => {
    const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    let release = () => {};
    let profileLoads = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string) => {
        if (!String(input).endsWith('/yo')) return Promise.resolve(reply(SESION));
        profileLoads += 1;
        if (profileLoads > 1) return Promise.resolve(reply(PERFIL));
        return new Promise<Response>((resolve) => {
          release = () => resolve(reply(PERFIL));
        });
      }),
    );
    const user = userEvent.setup();
    render(
      <StrictMode>
        <PanelPerfil />
      </StrictMode>,
    );
    const telefono = await screen.findByLabelText(/Teléfono/);
    await user.clear(telefono);
    await user.type(telefono, '0991234567');
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(profileLoads).toBe(2);
    expect((screen.getByLabelText(/Teléfono/) as HTMLInputElement).value).toBe('0991234567');
  });
});
