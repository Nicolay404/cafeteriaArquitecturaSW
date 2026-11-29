// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi } from '../../test/api-mock.ts';
import type { MockReply } from '../../test/api-mock.ts';
import { ReautenticarDialogo, formatearFecha } from './reautenticar-dialogo.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function abrir(reply: MockReply = { status: 204 }) {
  const calls = mockApi({ reautenticar: reply });
  const handlers = { onClose: vi.fn(), onSuccess: vi.fn(), onSessionExpired: vi.fn() };
  render(<ReautenticarDialogo open csrf="csrf-dialogo" {...handlers} />);
  const user = userEvent.setup();
  const campo = () => document.getElementById('reauth-contrasena') as HTMLInputElement;
  const pulsar = (name: string) => user.click(screen.getByRole('button', { name, hidden: true }));
  const confirmar = async () => {
    await user.type(campo(), 'una frase bastante larga');
    await pulsar('Confirmar y continuar');
  };
  return { calls, handlers, campo, pulsar, confirmar };
}

describe('ReautenticarDialogo', () => {
  it('sin contraseña explica el error y no llama a la API', async () => {
    const { calls, campo, pulsar } = abrir();
    await pulsar('Confirmar y continuar');
    await waitFor(() => expect(campo().getAttribute('aria-invalid')).toBe('true'));
    expect(calls).toHaveLength(0);
  });

  it('al acertar cierra y repite la acción pendiente', async () => {
    const { calls, handlers, confirmar } = abrir();
    await confirmar();
    await waitFor(() => expect(handlers.onSuccess).toHaveBeenCalledOnce());
    expect(handlers.onClose).toHaveBeenCalled();
    expect(calls[0]?.headers['x-csrf-token']).toBe('csrf-dialogo');
  });

  it('una contraseña incorrecta se explica sin cerrar la sesión', async () => {
    const { handlers, confirmar } = abrir({
      status: 401,
      body: { codigo: 'contrasena_incorrecta', mensaje: 'La contraseña no es correcta.' },
    });
    await confirmar();
    expect(await screen.findByText('La contraseña no es correcta.')).toBeTruthy();
    expect(handlers.onSessionExpired).not.toHaveBeenCalled();
    expect(handlers.onSuccess).not.toHaveBeenCalled();
  });

  it('con demasiados intentos indica cuánto esperar', async () => {
    const { confirmar } = abrir({
      status: 429,
      body: { codigo: 'limite', mensaje: 'Demasiados intentos.' },
      headers: { 'retry-after': '120' },
    });
    await confirmar();
    expect(await screen.findByText(/Demasiados intentos\. Espera/)).toBeTruthy();
  });

  it('si la sesión terminó avisa y cierra', async () => {
    const { handlers, confirmar } = abrir({
      status: 401,
      body: { codigo: 'no_autenticado', mensaje: 'Inicia sesión.' },
    });
    await confirmar();
    await waitFor(() => expect(handlers.onSessionExpired).toHaveBeenCalledOnce());
    expect(handlers.onClose).toHaveBeenCalled();
  });

  it('cancelar cierra sin repetir la acción', async () => {
    const { handlers, pulsar } = abrir();
    await pulsar('Cancelar');
    expect(handlers.onClose).toHaveBeenCalled();
    expect(handlers.onSuccess).not.toHaveBeenCalled();
  });
});

describe('formatearFecha', () => {
  it('devuelve el texto original si no es una fecha', () => {
    expect(formatearFecha('sin-fecha')).toBe('sin-fecha');
  });
});
