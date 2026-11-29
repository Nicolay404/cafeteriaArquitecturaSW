// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALERGENOS,
  ETIQUETAS_ALERGENOS,
} from '../../../../../../packages/contracts/src/catalogo.ts';
import type { MenuPublicoResponse } from '../../../../../../packages/contracts/src/catalogo.ts';
import { MenuVista } from './menu-vista.tsx';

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
      nombre: 'Bebidas [Ensayo]',
      orden: 0,
      productos: [
        {
          id: 'p1',
          menuId: 'm1',
          menuNombre: 'Desayuno [Ensayo]',
          categoriaNombre: 'Bebidas [Ensayo]',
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
          categoriaNombre: 'Bebidas [Ensayo]',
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
  it('muestra productos con texto alternativo, disponibilidad en texto y próximos horarios', () => {
    render(<MenuVista inicial={respuestaBase} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Menú de la cafetería' })).toBeTruthy();
    expect(screen.getByAltText('Taza de café de ensayo')).toBeTruthy();
    expect(screen.getByText('Agotado — no disponible')).toBeTruthy();
    expect(screen.getByText('No se puede añadir al carrito')).toBeTruthy();
    expect(screen.getByText(/Disponible hoy de 16:00 a 19:00/)).toBeTruthy();
  });

  it('filtra alérgenos llamando a /api/catalogo/menu?excluirAlergenos=...', async () => {
    const sinGluten: MenuPublicoResponse = {
      ...respuestaBase,
      categorias: [
        {
          ...respuestaBase.categorias[0]!,
          productos: [respuestaBase.categorias[0]!.productos[0]!],
        },
      ],
    };
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(sinGluten), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(<MenuVista inicial={respuestaBase} />);
    fireEvent.click(screen.getByLabelText(/Sin gluten/i));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/catalogo/menu?excluirAlergenos=gluten',
        expect.anything(),
      );
      expect(screen.queryByText('Croissant [Ensayo]')).toBeNull();
    });
  });

  it('muestra un mensaje claro cuando no hay productos disponibles', () => {
    render(
      <MenuVista
        inicial={{ ...respuestaBase, menusVigentes: [], proximosMenus: [], categorias: [] }}
      />,
    );
    expect(screen.getByText('No hay productos disponibles con estos criterios')).toBeTruthy();
  });
});
