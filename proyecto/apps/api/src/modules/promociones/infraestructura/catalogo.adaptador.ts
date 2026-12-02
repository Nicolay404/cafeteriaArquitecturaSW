// Adaptador de CatalogoParaPromociones a la interfaz pública de Catálogo (T011, spec 3).
// Solo usa operaciones públicas de CatalogoService (constitución V):
// - obtenerProductoPublicado: si devuelve null, el producto no está publicado.
// - obtenerVersion: ids de categoría desde la instantánea inmutable del menú.
// Catálogo aún no ofrece una consulta pública de categorías o menús por id; su existencia no
// se comprueba aquí (pendiente de coordinar con el Spec 3).

import type { CatalogoService } from '../../catalogo/index.js';
import type {
  CatalogoParaPromociones,
  ProductoParaPromociones,
} from '../aplicacion/administracion.service.js';

export type ConsultaCatalogoParaPromociones = Pick<
  CatalogoService,
  'obtenerProductoPublicado' | 'obtenerVersion'
>;

export class CatalogoParaPromocionesAdaptador implements CatalogoParaPromociones {
  constructor(private readonly consulta: ConsultaCatalogoParaPromociones) {}

  async producto(productoId: string): Promise<ProductoParaPromociones | undefined> {
    const snap = await this.consulta.obtenerProductoPublicado(productoId);
    if (!snap) return undefined;
    const version = await this.consulta.obtenerVersion(snap.menuId, snap.numeroVersion);
    const categoriaIds = (version?.instantanea.categorias ?? [])
      .filter((c) => c.productos.some((p) => p.id === productoId))
      .map((c) => c.id);
    return {
      productoId: snap.productoId,
      precioBaseCentavos: snap.precioCentavos,
      categoriaIds,
      menuId: snap.menuId,
    };
  }
}
