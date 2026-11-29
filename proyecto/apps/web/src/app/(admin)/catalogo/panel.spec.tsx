// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CatalogoAdminPanel } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CatalogoAdminPanel (US2 y US3)', () => {
  it('bloquea la vista si no hay sesión de administrador con MFA', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ rol: 'personal', mfaVerificado: true }), { status: 200 }),
      ),
    );
    render(<CatalogoAdminPanel />);
    await waitFor(() => {
      expect(screen.getByText(/Necesitas iniciar sesión como administrador/)).toBeTruthy();
    });
  });

  it('permite crear un borrador y muestra aviso de conflicto 409 con botón de recarga', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/auth/sesion')) {
        return new Response(JSON.stringify({ rol: 'admin', mfaVerificado: true, csrf: 'csrf-1' }), {
          status: 200,
        });
      }
      if (url.endsWith('/api/admin/catalogo/menus') && (!init || !init.method)) {
        return new Response(JSON.stringify({ menus: [] }), { status: 200 });
      }
      if (url.endsWith('/api/admin/catalogo/menus') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            menu: {
              id: 'm1',
              nombre: 'Carta [Ensayo]',
              descripcion: '',
              estado: 'borrador',
              versionActualNumero: null,
              revision: 1,
              actualizadoEn: '2026-11-29T12:00:00Z',
            },
            horarios: [],
            categorias: [],
            productos: [],
          }),
          { status: 201 },
        );
      }
      if (url.endsWith('/publicar')) {
        return new Response(
          JSON.stringify({
            codigo: 'conflicto_edicion',
            mensaje: 'Otro administrador modificó este menú.',
          }),
          { status: 409 },
        );
      }
      return new Response(JSON.stringify({ versiones: [], registros: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<CatalogoAdminPanel />);
    await waitFor(() => {
      expect(screen.getByLabelText(/Nombre del menú/i)).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/Nombre del menú/i), {
      target: { value: 'Carta [Ensayo]' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear borrador' }));

    await waitFor(() => {
      expect(screen.getByText(/Editando: Carta \[Ensayo\]/)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Publicar menú' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Recargar menú actualizado' })).toBeTruthy();
    });
  });
});
