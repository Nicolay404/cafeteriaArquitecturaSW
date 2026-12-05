// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALERGENOS,
  ETIQUETAS_ALERGENOS,
} from '../../../../../../packages/contracts/src/catalogo.ts';
import type { MenuPublicoResponse } from '../../../../../../packages/contracts/src/catalogo.ts';
import { MenuVista } from './menu-vista.tsx';
import { idCategoriaSeguro } from './tarjeta-producto.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const respuestaBase: MenuPublicoResponse = {
  generadoEn: '2026-11-30T13:30:00.000Z',
  zonaHoraria: 'America/Guayaquil',
  moneda: 'USD',
  menusVigentes: [{ menuId: 'm1', nombre: 'Desayuno [Ensayo]', descripcion: '', versionNumero: 1 }],
  proximosMenus: [
    {
      menuId: 'm2',
      nombre: 'Merienda [Ensayo]',
      descripcion: '',
      proximaDisponibilidadTexto: 'Disponible hoy de 16:00 a 19:00',
      diaSemana: 1,
      horaInicio: '16:00',
      horaFin: '19:00',
    },
  ],
  categorias: [
    {
      nombre: 'Bebidas Calientes [Ensayo]',
      orden: 0,
      productos: [
        {
          id: 'p1',
          menuId: 'm1',
          menuNombre: 'Desayuno [Ensayo]',
          categoriaNombre: 'Bebidas Calientes [Ensayo]',
          nombre: 'Café filtrado [Ensayo]',
          descripcion: 'Taza de ensayo',
          precioCentavos: 250,
          imagenUrl: '/api/catalogo/imagenes/11111111-1111-4111-8111-111111111111.png',
          textoAlternativo: 'Taza de café de ensayo',
          alergenos: [],
          disponible: true,
          estadoTexto: 'Disponible',
          existencias: null,
          orden: 0,
        },
        {
          id: 'p2',
          menuId: 'm1',
          menuNombre: 'Desayuno [Ensayo]',
          categoriaNombre: 'Bebidas Calientes [Ensayo]',
          nombre: 'Croissant [Ensayo]',
          descripcion: 'Horneado de ensayo',
          precioCentavos: 300,
          imagenUrl: null,
          textoAlternativo: 'Croissant de ensayo',
          alergenos: ['gluten'],
          disponible: false,
          estadoTexto: 'Agotado — no disponible',
          existencias: 0,
          orden: 1,
        },
      ],
    },
  ],
  alergenosDisponibles: ALERGENOS.map((codigo) => ({
    codigo,
    etiqueta: ETIQUETAS_ALERGENOS[codigo],
  })),
};

describe('MenuVista (US1)', () => {
  it('muestra productos con texto alternativo, disponibilidad en texto y genera id sin espacios (#9)', () => {
    render(<MenuVista inicial={respuestaBase} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Menú de la cafetería' })).toBeTruthy();
    expect(screen.getByAltText('Taza de café de ensayo')).toBeTruthy();
    expect(screen.getByText('Agotado — no disponible')).toBeTruthy();
    expect(screen.getByText(/Disponible hoy de 16:00 a 19:00/)).toBeTruthy();

    const heading = screen.getByRole('heading', {
      level: 2,
      name: 'Bebidas Calientes [Ensayo]',
    });
    expect(heading.id).toBe(idCategoriaSeguro('Bebidas Calientes [Ensayo]', 0));
    expect(heading.id).not.toMatch(/\s/);
  });

  it('Spec 4 T020: solo los productos disponibles ofrecen «Agregar» al carrito', () => {
    render(<MenuVista inicial={respuestaBase} />);
    expect(
      screen.getByRole('button', { name: 'Agregar Café filtrado [Ensayo] al carrito' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Agregar Croissant [Ensayo] al carrito' }),
    ).toBeNull();
    expect(screen.getByText('No se puede añadir al carrito')).toBeTruthy();
  });

  it('cancela peticiones previas al marcar filtros rápido y no muestra productos con alérgenos si falla (#10)', async () => {
    let resolverPrimera!: (res: Response) => void;
    const primera = new Promise<Response>((resolve) => {
      resolverPrimera = resolve;
    });
    const sinGluten: MenuPublicoResponse = {
      ...respuestaBase,
      categorias: [
        {
          ...respuestaBase.categorias[0]!,
          productos: [respuestaBase.categorias[0]!.productos[0]!],
        },
      ],
    };

    const signals: AbortSignal[] = [];
    let llamada = 0;
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('/api/auth/sesion')) {
        return new Response('{}', { status: 401 });
      }
      if (init?.signal) signals.push(init.signal);
      llamada += 1;
      if (llamada === 1) return primera;
      if (llamada === 2) {
        return new Response(JSON.stringify(sinGluten), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ mensaje: 'Error temporal' }), { status: 500 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<MenuVista inicial={respuestaBase} />);
    // Dos clics rápidos: el primero se cancela y su respuesta tardía no pisa la segunda.
    fireEvent.click(screen.getByLabelText(/Sin leche/i));
    fireEvent.click(screen.getByLabelText(/Sin gluten/i));
    expect(signals[0]?.aborted).toBe(true);

    await waitFor(() => {
      expect(screen.queryByText('Croissant [Ensayo]')).toBeNull();
    });

    // Ahora llega tardía la primera respuesta (con Croissant): no debe pisar la vista.
    resolverPrimera(
      new Response(JSON.stringify(respuestaBase), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    await waitFor(() => {
      expect(screen.queryByText('Croissant [Ensayo]')).toBeNull();
    });

    // Si una petición de filtro falla (500), no quedan productos visibles.
    fireEvent.click(screen.getByLabelText(/Sin huevos/i));
    await waitFor(() => {
      expect(screen.getByText('Error temporal')).toBeTruthy();
      expect(screen.queryByText('Café filtrado [Ensayo]')).toBeNull();
    });
  });

  it('en móvil el botón de alérgenos despliega el filtro y cuenta los excluidos', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    render(<MenuVista inicial={respuestaBase} />);
    const boton = screen.getByRole('button', { name: /^Alérgenos/ });
    expect(boton.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(boton);
    expect(boton.getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(screen.getByLabelText(/Sin gluten/i));
    expect(boton.textContent).toContain('1');
  });

  it('sin menús publicados muestra título propio y oculta filtros y conteo de 0 categorías (#5)', () => {
    render(
      <MenuVista
        inicial={{ ...respuestaBase, menusVigentes: [], proximosMenus: [], categorias: [] }}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Menú no disponible en este momento' }),
    ).toBeTruthy();
    expect(screen.queryByText(/criterios/i)).toBeNull();
    expect(screen.queryByText(/0 categorías activas/i)).toBeNull();
    expect(screen.queryByLabelText('Filtros del menú')).toBeNull();
  });
});
