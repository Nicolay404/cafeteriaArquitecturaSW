// Adaptador del puerto CatalogoParaCarrito a la interfaz pública de Catálogo (T010, spec 3).
// Solo usa operaciones públicas de CatalogoService (constitución V):
// - obtenerProductoPublicado: nombre, precio, menú, disponibilidad y existencias. Si devuelve
//   null, el producto no está publicado y el carrito lo trata como retirado.
// - obtenerVersion: la instantánea inmutable del menú, de donde salen los ids de categoría que
//   necesitan las promociones por categoría.
// - consultarMenuPublico: sus `menusVigentes` dicen qué menús están en horario ahora; Catálogo
//   aplica su propio reloj y zona horaria, así que no se duplica su lógica de horarios.

import type { CatalogoService } from '../../catalogo/index.js';
import type { CatalogoParaCarrito, ProductoParaCarrito } from '../aplicacion/puertos.js';

export type ConsultaCatalogoParaCarrito = Pick<
  CatalogoService,
  'consultarMenuPublico' | 'obtenerProductoPublicado' | 'obtenerVersion'
>;

export class CatalogoParaCarritoAdaptador implements CatalogoParaCarrito {
  constructor(private readonly consulta: ConsultaCatalogoParaCarrito) {}

  // El puerto también recibe el instante, pero Catálogo evalúa los horarios con su propio reloj,
  // así que el adaptador no lo necesita.
  async productos(ids: readonly string[]): Promise<ReadonlyMap<string, ProductoParaCarrito>> {
    const unicos = [...new Set(ids)];
    const resultado = new Map<string, ProductoParaCarrito>();
    if (unicos.length === 0) return resultado;

    const menu = await this.consulta.consultarMenuPublico();
    const vigentes = new Set(menu.menusVigentes.map((m) => m.menuId));
    const versiones = new Map<string, Promise<Map<string, string[]>>>();
    const categoriasDe = (menuId: string, numero: number) => {
      const clave = `${menuId}#${String(numero)}`;
      let categorias = versiones.get(clave);
      if (!categorias) {
        categorias = this.consulta.obtenerVersion(menuId, numero).then((version) => {
          const porProducto = new Map<string, string[]>();
          for (const categoria of version?.instantanea.categorias ?? [])
            for (const producto of categoria.productos)
              porProducto.set(producto.id, [...(porProducto.get(producto.id) ?? []), categoria.id]);
          return porProducto;
        });
        versiones.set(clave, categorias);
      }
      return categorias;
    };

    // En paralelo; las versiones de menú se piden una sola vez porque se guarda la promesa.
    const leidos = await Promise.all(
      unicos.map(async (id) => {
        const snap = await this.consulta.obtenerProductoPublicado(id);
        if (!snap) return undefined;
        return { id, snap, categorias: await categoriasDe(snap.menuId, snap.numeroVersion) };
      }),
    );
    for (const leido of leidos) {
      if (!leido) continue;
      const { id, snap, categorias } = leido;
      resultado.set(id, {
        productoId: snap.productoId,
        nombre: snap.nombre,
        estado: snap.disponible ? 'disponible' : 'agotado',
        precioBaseCentavos: snap.precioCentavos,
        categoriaIds: categorias.get(id) ?? [],
        menuId: snap.menuId,
        dentroDeHorario: vigentes.has(snap.menuId),
        ...(snap.existencias === null ? {} : { existencias: snap.existencias }),
      });
    }
    return resultado;
  }
}
