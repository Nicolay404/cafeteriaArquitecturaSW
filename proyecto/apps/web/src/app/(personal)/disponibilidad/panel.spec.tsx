// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DisponibilidadPage from './page.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('DisponibilidadPanel (US4)', () => {
  it('bloquea la vista si el usuario es cliente y muestra error si falla la carga (#11)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ rol: 'cliente', mfaVerificado: false }), { status: 200 }),
      ),
    );
    render(<DisponibilidadPage />);
    await waitFor(() => {
      expect(screen.getByText(/Necesitas iniciar sesión como personal/)).toBeTruthy();
    });

    cleanup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/api/auth/sesion')) {
          return new Response(
            JSON.stringify({ rol: 'personal', mfaVerificado: true, csrf: 'csrf-p' }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ mensaje: 'Error cargando stock' }), { status: 500 });
      }),
    );
    render(<DisponibilidadPage />);
    await waitFor(() => {
      expect(screen.getByText('Error cargando stock')).toBeTruthy();
    });
  });

  it('permite al personal marcar agotado y guardar existencias sin controles de precio', async () => {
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
                existencias: 5,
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

    render(<DisponibilidadPage />);
    await waitFor(() => {
      expect(screen.getByText('Café [Ensayo]')).toBeTruthy();
    });
    expect(screen.queryByLabelText(/Precio/i)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Marcar agotado' }));
    await waitFor(() => {
      expect(screen.getByText(/actualizado a agotado/)).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/Existencias de Café/i), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar existencias' }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/personal/catalogo/productos/p1/disponibilidad',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
  });
});
