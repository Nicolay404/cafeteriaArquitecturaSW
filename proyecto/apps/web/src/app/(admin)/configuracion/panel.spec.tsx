// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelConfiguracion } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SESION_ADMIN = {
  rol: 'admin',
  nombre: 'Sofía',
  mfaConfigurado: true,
  mfaVerificado: true,
  csrf: 'csrf-cfg',
};

describe('PanelConfiguracion (T030)', () => {
  it('lista parámetros y permite editar con confirmación enviando PUT + CSRF', async () => {
    const putCalls: Array<{ url: string; headers: HeadersInit | undefined; body: string }> = [];
    let valorActual = 2;

    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.setAttribute('open', '');
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close() {
        this.removeAttribute('open');
      };
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) return Response.json(SESION_ADMIN);
        if (url.endsWith('/api/admin/config') && (!init?.method || init.method === 'GET')) {
          return Response.json([
            {
              configKey: 'payments.cash.max_pending_orders',
              configValue: valorActual,
              description: 'Límite de efectivo pendiente',
              updatedBy: 'system',
              updatedAt: '2026-11-01T12:00:00Z',
            },
          ]);
        }
        if (
          url.includes('/api/admin/config/payments.cash.max_pending_orders') &&
          init?.method === 'PUT'
        ) {
          const bodyStr = String(init.body ?? '{}');
          putCalls.push({ url, headers: init.headers, body: bodyStr });
          const parsed = JSON.parse(bodyStr) as { value: number };
          valorActual = parsed.value;
          return Response.json({
            configKey: 'payments.cash.max_pending_orders',
            configValue: valorActual,
            description: 'Límite de efectivo pendiente',
            updatedBy: 'admin-1',
            updatedAt: '2026-11-05T15:00:00Z',
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const user = userEvent.setup();
    render(<PanelConfiguracion />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Configuración operativa' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('rowheader', { name: 'payments.cash.max_pending_orders' }),
    ).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: /Editar payments\.cash\.max_pending_orders/i }),
    );
    const inputValor = await screen.findByLabelText(/Nuevo valor/i);
    await user.clear(inputValor);
    await user.type(inputValor, '5');
    await user.click(screen.getByRole('button', { name: 'Confirmar y guardar' }));

    await waitFor(() => expect(putCalls).toHaveLength(1));
    expect(JSON.parse(putCalls[0]!.body)).toMatchObject({ value: 5 });
    expect((putCalls[0]!.headers as Record<string, string>)['x-csrf-token']).toBe('csrf-cfg');
    expect(await screen.findByText(/registrado en la auditoría inmutable/i)).toBeTruthy();
  });

  it('sin sesión (401) redirige al aviso de inicio de sesión', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ codigo: 'no_autenticado', mensaje: 'Inicia sesión.' }, { status: 401 }),
      ),
    );
    render(<PanelConfiguracion />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Tu sesión terminó' }),
    ).toBeTruthy();
  });

  it('valida booleanos, números inválidos, errores de guardado y muestra estado vacío', async () => {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.setAttribute('open', '');
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close() {
        this.removeAttribute('open');
      };
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) return Response.json(SESION_ADMIN);
        if (url.endsWith('/api/admin/config') && (!init?.method || init.method === 'GET')) {
          return Response.json([
            {
              configKey: 'system.maintenance_mode',
              configValue: false,
              description: '',
              updatedBy: 'system',
              updatedAt: '2026-11-01T12:00:00Z',
            },
            {
              configKey: 'payments.cash.max_pending_orders',
              configValue: 2,
              description: 'Límite',
              updatedBy: 'system',
              updatedAt: '2026-11-01T12:00:00Z',
            },
          ]);
        }
        return Response.json({ codigo: 'error', mensaje: 'No se pudo guardar.' }, { status: 400 });
      }),
    );

    const user = userEvent.setup();
    render(<PanelConfiguracion />);
    await screen.findByRole('heading', { level: 1, name: 'Configuración operativa' });

    await user.click(screen.getByRole('button', { name: /Editar system\.maintenance_mode/i }));
    const input = await screen.findByLabelText(/Nuevo valor/i);
    await user.clear(input);
    await user.click(screen.getByRole('button', { name: 'Confirmar y guardar' }));
    expect(await screen.findByText(/Ingresa un valor/i)).toBeTruthy();

    await user.type(input, 'quizas');
    await user.click(screen.getByRole('button', { name: 'Confirmar y guardar' }));
    expect(await screen.findByText(/únicamente "true" o "false"/i)).toBeTruthy();

    await user.clear(input);
    await user.type(input, 'true');
    await user.type(screen.getByLabelText('Descripción'), 'Mantenimiento');
    await user.click(screen.getByRole('button', { name: 'Confirmar y guardar' }));
    expect(await screen.findByText('No se pudo guardar.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    await user.click(
      screen.getByRole('button', { name: /Editar payments\.cash\.max_pending_orders/i }),
    );
    const numInput = await screen.findByLabelText(/Nuevo valor/i);
    await user.clear(numInput);
    await user.type(numInput, 'no-numero');
    await user.click(screen.getByRole('button', { name: 'Confirmar y guardar' }));
    expect(await screen.findByText(/valor numérico válido/i)).toBeTruthy();
  });

  it('muestra estado vacío cuando no hay parámetros', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        if (String(input).endsWith('/api/auth/sesion')) return Response.json(SESION_ADMIN);
        return Response.json([]);
      }),
    );
    render(<PanelConfiguracion />);
    expect(await screen.findByText(/No hay parámetros operativos configurados/i)).toBeTruthy();
  });
});
