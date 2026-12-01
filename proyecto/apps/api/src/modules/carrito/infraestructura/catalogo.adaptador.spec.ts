import { describe, expect, it, jest } from '@jest/globals';
import type { ProductoPublicadoSnapshot, VersionInmutable } from '../../catalogo/index.js';
import type { CatalogoParaCarrito } from '../aplicacion/puertos.js';
import {
  CatalogoParaCarritoAdaptador,
  type ConsultaCatalogoParaCarrito,
} from './catalogo.adaptador.js';

function snapshot(cambios: Partial<ProductoPublicadoSnapshot> = {}): ProductoPublicadoSnapshot {
  return {
    productoId: 'cafe',
    menuId: 'desayuno',
    menuVersionId: 'v-3',
    numeroVersion: 3,
    nombre: 'Café americano',
    descripcion: 'Café de altura',
    precioCentavos: 250,
    disponible: true,
    disponibilidad: 'disponible',
    existencias: null,
    ...cambios,
  };
}

const version: VersionInmutable = {
  id: 'v-3',
  menuId: 'desayuno',
  numero: 3,
  publicadaPor: 'admin',
  publicadaEn: '2026-12-01T10:00:00.000Z',
  restauradaDesdeVersion: null,
  instantanea: {
    menuId: 'desayuno',
    nombre: 'Desayuno',
    descripcion: '',
    horarios: [],
    categorias: [
      { id: 'cat-calientes', nombre: 'Calientes', orden: 1, productos: [{ id: 'cafe' } as never] },
      { id: 'cat-pan', nombre: 'Panadería', orden: 2, productos: [{ id: 'pan' } as never] },
    ],
  },
};

function consulta(
  productos: Record<string, ProductoPublicadoSnapshot | null>,
  vigentes: string[] = ['desayuno'],
) {
  return {
    consultarMenuPublico: jest.fn<ConsultaCatalogoParaCarrito['consultarMenuPublico']>(() =>
      Promise.resolve({ menusVigentes: vigentes.map((menuId) => ({ menuId })) } as never),
    ),
    obtenerProductoPublicado: jest.fn<ConsultaCatalogoParaCarrito['obtenerProductoPublicado']>(
      (id) => Promise.resolve(productos[id] ?? null),
    ),
    obtenerVersion: jest.fn<ConsultaCatalogoParaCarrito['obtenerVersion']>(() =>
      Promise.resolve(version),
    ),
  };
}

const AHORA = new Date('2026-12-01T15:00:00.000Z');

/** Se usa a través del puerto, como lo usa el Carrito. */
const puerto = (c: ConsultaCatalogoParaCarrito): CatalogoParaCarrito =>
  new CatalogoParaCarritoAdaptador(c);

describe('CatalogoParaCarritoAdaptador (T010)', () => {
  it('traduce el producto publicado: nombre, precio, menú y categorías de su versión', async () => {
    const c = consulta({ cafe: snapshot() });
    const r = await puerto(c).productos(['cafe'], AHORA);
    expect(r.get('cafe')).toEqual({
      productoId: 'cafe',
      nombre: 'Café americano',
      estado: 'disponible',
      precioBaseCentavos: 250,
      categoriaIds: ['cat-calientes'],
      menuId: 'desayuno',
      dentroDeHorario: true,
    });
    expect(c.obtenerVersion).toHaveBeenCalledWith('desayuno', 3);
  });

  it('un producto no disponible (agotado o sin existencias) es «agotado»', async () => {
    const c = consulta({ cafe: snapshot({ disponible: false, disponibilidad: 'agotado' }) });
    expect((await puerto(c).productos(['cafe'], AHORA)).get('cafe')?.estado).toBe('agotado');
  });

  it('informa las existencias solo si el producto las gestiona', async () => {
    const c = consulta({
      cafe: snapshot({ existencias: 4 }),
      pan: snapshot({ productoId: 'pan' }),
    });
    const r = await puerto(c).productos(['cafe', 'pan'], AHORA);
    expect(r.get('cafe')?.existencias).toBe(4);
    expect(r.get('pan') && 'existencias' in r.get('pan')!).toBe(false);
  });

  it('fuera de horario si su menú no está entre los vigentes ahora', async () => {
    const c = consulta({ cafe: snapshot() }, ['almuerzo']);
    expect((await puerto(c).productos(['cafe'], AHORA)).get('cafe')?.dentroDeHorario).toBe(false);
  });

  it('un producto no publicado no aparece (el carrito lo trata como retirado)', async () => {
    const r = await puerto(consulta({ cafe: null })).productos(['cafe'], AHORA);
    expect(r.has('cafe')).toBe(false);
  });

  it('sin categoría encontrada en la versión, la lista queda vacía', async () => {
    const c = consulta({ jugo: snapshot({ productoId: 'jugo' }) });
    c.obtenerVersion.mockResolvedValueOnce(null);
    expect((await puerto(c).productos(['jugo'], AHORA)).get('jugo')?.categoriaIds).toEqual([]);
  });

  it('consulta el menú vigente y cada versión una sola vez por llamada', async () => {
    const c = consulta({ cafe: snapshot(), pan: snapshot({ productoId: 'pan', nombre: 'Pan' }) });
    const r = await puerto(c).productos(['cafe', 'pan', 'cafe'], AHORA);
    expect(r.get('pan')?.categoriaIds).toEqual(['cat-pan']);
    expect(c.consultarMenuPublico).toHaveBeenCalledTimes(1);
    expect(c.obtenerVersion).toHaveBeenCalledTimes(1);
    expect(c.obtenerProductoPublicado).toHaveBeenCalledTimes(2);
  });

  it('sin ids no consulta nada', async () => {
    const c = consulta({});
    expect((await puerto(c).productos([], AHORA)).size).toBe(0);
    expect(c.consultarMenuPublico).not.toHaveBeenCalled();
  });
});
