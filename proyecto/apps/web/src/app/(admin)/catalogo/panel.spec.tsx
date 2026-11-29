// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminCatalogoPage from './page.tsx';
import { CatalogoAdminPanel } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('CatalogoAdminPanel (US2 y US3 — correcciones #2, #3, #4, #11)', () => {
  it('bloquea la vista si no hay sesión de administrador con MFA y muestra error si falla la carga (#11)', async () => {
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

    cleanup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('/api/auth/sesion')) {
          return new Response(
            JSON.stringify({ rol: 'admin', mfaVerificado: true, csrf: 'csrf-1' }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ mensaje: 'Fallo cargando menús' }), { status: 500 });
      }),
    );
    render(<CatalogoAdminPanel />);
    await waitFor(() => {
      expect(screen.getByText('Fallo cargando menús')).toBeTruthy();
    });
  });

  it('cubre horarios, edición de menú/categorías/productos, alérgenos desmarcados (#3), vista previa con tarjeta (#4) y fallo de imagen (#11)', async () => {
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
      horarios: [{ diaSemana: 1, horaInicio: '07:00', horaFin: '11:00' }],
      categorias: [{ id: 'c1', menuId: 'm1', nombre: 'Bebidas', orden: 0 }],
      productos: [
        {
          id: 'p1',
          menuId: 'm1',
          categoriaId: 'c1',
          nombre: 'Café [Ensayo]',
          descripcion: 'Taza aromática de ensayo',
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

    const cuerposEnviados: Array<{ url: string; method: string; body: unknown }> = [];
    let falloImagen = false;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (typeof init?.body === 'string') {
        cuerposEnviados.push({ url, method, body: JSON.parse(init.body) });
      }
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
      if (url.endsWith('/api/admin/catalogo/menus/m1') && method === 'PATCH') {
        return new Response(JSON.stringify(detallePublicado), { status: 200 });
      }
      if (url.endsWith('/categorias') && method === 'POST') {
        return new Response(
          JSON.stringify({ categoria: detallePublicado.categorias[0], menuRevision: 4 }),
          { status: 201 },
        );
      }
      if (url.includes('/categorias/c1') && method === 'PATCH') {
        return new Response(
          JSON.stringify({ categoria: detallePublicado.categorias[0], menuRevision: 4 }),
          { status: 200 },
        );
      }
      if (url.includes('/categorias/c1') && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/imagenes') && method === 'POST') {
        if (falloImagen) {
          return new Response(JSON.stringify({ mensaje: 'Imagen inválida' }), { status: 400 });
        }
        return new Response(JSON.stringify({ id: 'img-ok', nombreArchivo: 'ok.png' }), {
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
      if (url.includes('/productos/p1') && method === 'DELETE') {
        return new Response(null, { status: 204 });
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
                      menuId: 'm1',
                      menuNombre: 'Carta [Ensayo]',
                      categoriaNombre: 'Bebidas',
                      nombre: 'Café [Ensayo]',
                      descripcion: 'Taza aromática de ensayo',
                      precioCentavos: 250,
                      imagenUrl: '/api/catalogo/imagenes/11111111-1111-4111-8111-111111111111.png',
                      textoAlternativo: 'Taza de ensayo',
                      alergenos: ['leche'],
                      disponible: true,
                      estadoTexto: 'Disponible',
                      existencias: null,
                      orden: 0,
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
      if (url.endsWith('/versiones')) {
        return new Response(JSON.stringify({ versiones: [] }), { status: 200 });
      }
      if (url.includes('/auditoria')) {
        return new Response(JSON.stringify({ registros: [] }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<CatalogoAdminPanel />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Abrir menú' })).toBeTruthy());

    // #2: Crear borrador CON horario
    fireEvent.change(screen.getByLabelText(/Nombre del menú/), {
      target: { value: 'Desayuno [Ensayo]' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir horario' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear borrador' }));
    await waitFor(() => expect(screen.getByText(/creado en borrador/)).toBeTruthy());
    const postMenu = cuerposEnviados.find((c) => c.url.endsWith('/menus') && c.method === 'POST');
    expect((postMenu?.body as { horarios: unknown[] }).horarios).toHaveLength(1);

    // #3: La casilla de alérgenos declarados DEBE empezar sin marcar
    const casillaAlergenos = screen.getByLabelText(
      'Información de alérgenos declarada',
    ) as HTMLInputElement;
    expect(casillaAlergenos.checked).toBe(false);

    // #11: Subir imagen válida y luego una fallida -> imagenId debe quedar en null
    const inputImg = document.getElementById('prod-imagen') as HTMLInputElement;
    fireEvent.change(inputImg, {
      target: { files: [new File([new Uint8Array([0x89, 0x50])], 'a.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(screen.getByText(/Imagen subida correctamente/)).toBeTruthy());

    falloImagen = true;
    fireEvent.change(inputImg, {
      target: { files: [new File([new Uint8Array([1, 2])], 'malo.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(screen.getByText('Imagen inválida')).toBeTruthy());

    // Guardar producto con alérgenos declarados -> luego debe reiniciarse a sin marcar (#3)
    fireEvent.change(screen.getByLabelText(/Nombre del producto/), {
      target: { value: 'Té [Ensayo]' },
    });
    fireEvent.click(casillaAlergenos);
    expect(casillaAlergenos.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar producto' }));
    await waitFor(() => expect(screen.getByText('Producto guardado en el borrador.')).toBeTruthy());
    expect(casillaAlergenos.checked).toBe(false);
    const postProd = cuerposEnviados.find(
      (c) => c.url.endsWith('/productos') && c.method === 'POST',
    );
    expect((postProd?.body as { imagenId: unknown }).imagenId).toBeNull();

    // #2: Editar datos y horarios del menú
    fireEvent.change(screen.getByLabelText(/Nombre del menú \(editar\)/), {
      target: { value: 'Carta Editada [Ensayo]' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar datos del menú' }));
    await waitFor(() =>
      expect(screen.getByText('Datos y horarios del menú guardados.')).toBeTruthy(),
    );

    // #2: Editar categoría (nombre y orden)
    fireEvent.click(screen.getByRole('button', { name: 'Editar categoría' }));
    fireEvent.change(screen.getByLabelText(/Orden de categoría/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar categoría' }));
    await waitFor(() => expect(screen.getByText('Categoría actualizada.')).toBeTruthy());

    // #2: Editar todos los campos de un producto
    fireEvent.click(screen.getByRole('button', { name: 'Editar producto' }));
    fireEvent.change(screen.getByLabelText(/Nuevo precio en USD/), { target: { value: '3.50' } });
    fireEvent.change(screen.getByLabelText(/Texto alternativo \(editar\)/), {
      target: { value: 'Taza actualizada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios del producto' }));
    await waitFor(() => expect(screen.getByText(/Producto actualizado/)).toBeTruthy());

    // #4: Previsualización muestra tarjeta completa con imagen, descripción y alérgenos
    fireEvent.click(screen.getByRole('button', { name: 'Previsualizar borrador' }));
    await waitFor(() => {
      expect(screen.getByAltText('Taza de ensayo')).toBeTruthy();
      expect(screen.getByText('Taza aromática de ensayo')).toBeTruthy();
      expect(screen.getByText(/Leche y lácteos/)).toBeTruthy();
    });

    // #2: Eliminar producto con confirmación
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar producto' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen.getByText(/eliminado del borrador/)).toBeTruthy());
  });
});
