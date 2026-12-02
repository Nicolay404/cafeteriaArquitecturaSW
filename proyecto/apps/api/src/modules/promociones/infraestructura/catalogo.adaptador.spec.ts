import { describe, expect, it, jest } from '@jest/globals';
import type { ProductoPublicadoSnapshot, VersionInmutable } from '../../catalogo/index.js';
import type { CatalogoParaPromociones } from '../aplicacion/administracion.service.js';
import {
  CatalogoParaPromocionesAdaptador,
  type ConsultaCatalogoParaPromociones,
} from './catalogo.adaptador.js';

const snap: ProductoPublicadoSnapshot = {
  productoId: 'cafe',
  menuId: 'desayuno',
  menuVersionId: 'v-3',
  numeroVersion: 3,
  nombre: 'Café',
  descripcion: '',
  precioCentavos: 250,
  disponible: false,
  disponibilidad: 'agotado',
  existencias: 0,
};

const version = {
  instantanea: {
    categorias: [
      { id: 'cat-calientes', productos: [{ id: 'cafe' }] },
      { id: 'cat-promo', productos: [{ id: 'cafe' }, { id: 'pan' }] },
      { id: 'cat-pan', productos: [{ id: 'pan' }] },
    ],
  },
} as unknown as VersionInmutable;

function consulta(
  producto: ProductoPublicadoSnapshot | null,
  v: VersionInmutable | null = version,
) {
  return {
    obtenerProductoPublicado: jest.fn<ConsultaCatalogoParaPromociones['obtenerProductoPublicado']>(
      () => Promise.resolve(producto),
    ),
    obtenerVersion: jest.fn<ConsultaCatalogoParaPromociones['obtenerVersion']>(() =>
      Promise.resolve(v),
    ),
  };
}

const puerto = (c: ConsultaCatalogoParaPromociones): CatalogoParaPromociones =>
  new CatalogoParaPromocionesAdaptador(c);

describe('CatalogoParaPromocionesAdaptador (T011)', () => {
  it('devuelve precio, menú y todas las categorías del producto en su versión', async () => {
    const c = consulta(snap);
    expect(await puerto(c).producto('cafe')).toEqual({
      productoId: 'cafe',
      precioBaseCentavos: 250,
      categoriaIds: ['cat-calientes', 'cat-promo'],
      menuId: 'desayuno',
    });
    expect(c.obtenerVersion).toHaveBeenCalledWith('desayuno', 3);
  });

  it('un producto agotado sigue existiendo para programar promociones', async () => {
    expect(await puerto(consulta(snap)).producto('cafe')).toBeDefined();
  });

  it('un producto no publicado no existe', async () => {
    const c = consulta(null);
    expect(await puerto(c).producto('fantasma')).toBeUndefined();
    expect(c.obtenerVersion).not.toHaveBeenCalled();
  });

  it('sin versión encontrada, la lista de categorías queda vacía', async () => {
    expect((await puerto(consulta(snap, null)).producto('cafe'))?.categoriaIds).toEqual([]);
  });
});
