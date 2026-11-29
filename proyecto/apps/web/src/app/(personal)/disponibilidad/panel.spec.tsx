// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DisponibilidadPanel } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DisponibilidadPanel (US4)', () => {
  it('permite al personal marcar un producto como agotado sin exponer controles de precio', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/auth/sesion')) {
        return new Response(
          JSON.stringify({ rol: 'personal', mfaVerificado: true, csrf: 'csrf-p' }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/personal/catalogo/disponibilidad')) {
        return new Response(
          JSON.stringify({
            productos: [
              {
                id: 'p1',
                menuId: 'm1',
                menuNombre: 'Carta [Ensayo]',
                categoriaNombre: 'Bebidas',
                nombre: 'Café [Ensayo]',
                disponibilidad: 'disponible',
                existencias: null,
                revision: 1,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (init?.method === 'PATCH') {
        return new Response(JSON.stringify({ producto: { id: 'p1', disponibilidad: 'agotado' } }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<DisponibilidadPanel />);
    await waitFor(() => {
      expect(screen.getByText('Café [Ensayo]')).toBeTruthy();
    });
    expect(screen.queryByLabelText(/Precio/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Marcar agotado' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/personal/catalogo/productos/p1/disponibilidad',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });
});
