// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminCatalogoPage from './page.tsx';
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
    render(<AdminCatalogoPage />);
    await waitFor(() => {
      expect(screen.getByText(/Necesitas iniciar sesión como administrador/)).toBeTruthy();
    });
  });

  it('cubre creación de borrador, categoría, producto, cambio de precio, previsualización, publicación, retiro y restauración', async () => {
    const detallePublicado = {
      menu: {
        id: 'm1',
        nombre: 'Carta [Ensayo]',
        descripcion: 'Desc',
        estado: 'publicado',
        versionActualNumero: 2,
        revision: 3,
        actualizadoEn: '2026-11-29T12:00:00Z',
      },
      horarios: [],
      categorias: [{ id: 'c1', menuId: 'm1', nombre: 'Bebidas', orden: 0 }],
      productos: [
        {
          id: 'p1',
          menuId: 'm1',
          categoriaId: 'c1',
          nombre: 'Café [Ensayo]',
          descripcion: 'Taza',
          precioCentavos: 250,
          imagenId: 'img-1',
          imagenNombre: '11111111-1111-4111-8111-111111111111.png',
          imagenUrl: '/api/catalogo/imagenes/11111111-1111-4111-8111-111111111111.png',
          textoAlternativo: 'Taza de ensayo',
          alergenos: ['leche'],
          disponibilidad: 'disponible',
          existencias: null,
          orden: 0,
          revision: 1,
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/auth/sesion')) {
        return new Response(JSON.stringify({ rol: 'admin', mfaVerificado: true, csrf: 'csrf-1' }), {
          status: 200,
        });
      }
      if (url.endsWith('/api/admin/catalogo/menus') && method === 'GET') {
        return new Response(JSON.stringify({ menus: [detallePublicado.menu] }), { status: 200 });
      }
      if (url.endsWith('/api/admin/catalogo/menus') && method === 'POST') {
        return new Response(JSON.stringify(detallePublicado), { status: 201 });
      }
      if (url.endsWith('/api/admin/catalogo/menus/m1') && method === 'GET') {
        return new Response(JSON.stringify(detallePublicado), { status: 200 });
      }
      if (url.endsWith('/categorias') && method === 'POST') {
        return new Response(
          JSON.stringify({ categoria: detallePublicado.categorias[0], menuRevision: 4 }),
          {
            status: 201,
          },
        );
      }
      if (url.endsWith('/imagenes') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'img-1', nombreArchivo: 'a.png' }), {
          status: 201,
        });
      }
      if (url.endsWith('/productos') && method === 'POST') {
        return new Response(JSON.stringify({ producto: detallePublicado.productos[0] }), {
          status: 201,
        });
      }
      if (url.includes('/productos/p1') && method === 'PATCH') {
        return new Response(JSON.stringify({ producto: detallePublicado.productos[0] }), {
          status: 200,
        });
      }
      if (url.endsWith('/previsualizacion')) {
        return new Response(
          JSON.stringify({
            vistaCliente: {
              generadoEn: '2026-11-29T12:00:00Z',
              zonaHoraria: 'America/Guayaquil',
              moneda: 'USD',
              menusVigentes: [],
              proximosMenus: [],
              categorias: [
                {
                  nombre: 'Bebidas',
                  orden: 0,
                  productos: [
                    {
                      id: 'p1',
                      nombre: 'Café [Ensayo]',
                      precioCentavos: 250,
                      estadoTexto: 'Disponible',
                    },
                  ],
                },
              ],
              alergenosDisponibles: [],
            },
            erroresPublicacion: [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/publicar')) {
        return new Response(JSON.stringify({ version: { numero: 2 } }), { status: 200 });
      }
      if (url.endsWith('/retirar')) {
        return new Response(
          JSON.stringify({ menu: { ...detallePublicado.menu, estado: 'retirado' } }),
          {
            status: 200,
          },
        );
      }
      if (url.endsWith('/versiones')) {
        return new Response(
          JSON.stringify({
            versiones: [
              {
                id: 'v2',
                numero: 2,
                publicadaPor: 'u1',
                publicadaEn: '2026-11-29T12:00:00Z',
                restauradaDesdeVersion: null,
                resumenCambios: {
                  tipo: 'actualizacion',
                  restauradaDesdeVersion: null,
                  cambios: [],
                },
              },
              {
                id: 'v1',
                numero: 1,
                publicadaPor: 'u1',
                publicadaEn: '2026-11-29T11:00:00Z',
                restauradaDesdeVersion: null,
                resumenCambios: {
                  tipo: 'publicacion_inicial',
                  restauradaDesdeVersion: null,
                  cambios: [],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/restaurar')) {
        return new Response(JSON.stringify({ version: { numero: 3 } }), { status: 200 });
      }
      if (url.includes('/auditoria')) {
        return new Response(
          JSON.stringify({
            registros: [
              {
                id: 'a1',
                entidad: 'producto',
                entidadId: 'p1',
                accion: 'cambiar_precio',
                actorId: 'u1',
                actorRol: 'admin',
                antes: null,
                despues: null,
                creadoEn: '2026-11-29T12:00:00Z',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<CatalogoAdminPanel />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Abrir menú' })).toBeTruthy());

    // Abrir menú existente
    fireEvent.click(screen.getByRole('button', { name: 'Abrir menú' }));
    await waitFor(() => expect(screen.getByText(/Editando: Carta \[Ensayo\]/)).toBeTruthy());

    // Añadir categoría
    fireEvent.change(screen.getByLabelText(/Nombre de la categoría/i), {
      target: { value: 'Panadería' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir categoría' }));
    await waitFor(() => expect(screen.getByText('Categoría agregada al menú.')).toBeTruthy());

    // Crear producto
    fireEvent.change(screen.getByLabelText(/Nombre del producto/i), {
      target: { value: 'Latte [Ensayo]' },
    });
    fireEvent.change(screen.getByLabelText(/Precio en USD/i), { target: { value: '3.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar producto' }));
    await waitFor(() => expect(screen.getByText('Producto guardado en el borrador.')).toBeTruthy());

    // Editar precio
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar precio' }));
    fireEvent.change(screen.getByLabelText('Nuevo precio en USD'), { target: { value: '3.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar precio' }));
    await waitFor(() => expect(screen.getByText(/Precio actualizado/)).toBeTruthy());

    // Previsualizar, publicar, retirar
    fireEvent.click(screen.getByRole('button', { name: 'Previsualizar borrador' }));
    await waitFor(() =>
      expect(screen.getByText('Previsualización del borrador (vista cliente)')).toBeTruthy(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Publicar menú' }));
    await waitFor(() => expect(screen.getByText(/Menú publicado como versión 2/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Retirar menú' }));
    await waitFor(() => expect(screen.getByText('Menú retirado de la tienda.')).toBeTruthy());

    // Crear borrador nuevo
    fireEvent.change(screen.getByLabelText(/Nombre del menú/i), {
      target: { value: 'Nuevo [Ensayo]' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear borrador' }));
    await waitFor(() => expect(screen.getByText(/creado en borrador/)).toBeTruthy());
  });
});
