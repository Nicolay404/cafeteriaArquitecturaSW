// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Destacados } from './destacados.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const producto = (id: string, extra: object = {}) => ({
  id,
  nombre: `Producto ${id}`,
  categoriaNombre: `Categoría ${id}`,
  precioCentavos: 250,
  imagenUrl: `/api/catalogo/imagenes/${id}.jpg`,
  textoAlternativo: `Foto de ${id}`,
  disponible: true,
  ...extra,
});

const responder = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

describe('destacados de la portada', () => {
  it('muestra un producto disponible y con foto por categoría, cuatro como máximo', async () => {
    responder({
      categorias: [
        { productos: [producto('agotado', { disponible: false }), producto('a')] },
        { productos: [producto('sinfoto', { imagenUrl: null })] },
        ...['b', 'c', 'd', 'e'].map((id) => ({ productos: [producto(id)] })),
      ],
    });
    render(<Destacados />);
    expect(await screen.findByRole('heading', { name: 'Producto a' })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.queryByText('Producto agotado')).toBeNull();
    expect(screen.queryByText('Producto e')).toBeNull();
  });

  it('no pinta nada si la carta no está disponible', async () => {
    responder({}, 404);
    const { container } = render(<Destacados />);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });
});
