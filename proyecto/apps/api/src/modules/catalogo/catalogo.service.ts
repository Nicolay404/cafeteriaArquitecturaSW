import type { MenuPublicoResponse } from '../../../../../packages/contracts/src/catalogo.js';
import type { CatalogoCache } from './catalogo.cache.js';
import type { CatalogoRepository } from './catalogo.repository.js';
import { proyectarMenuPublico } from './horarios.js';
import type { FiltrosMenuPublico } from './horarios.js';
import type { ConsultaCatalogo, ProductoPublicadoSnapshot, VersionInmutable } from './ports.js';

export interface CatalogoServiceDeps {
  repo: CatalogoRepository;
  cache: CatalogoCache;
  zonaHoraria: string;
  now?: () => number;
}

export class CatalogoService implements ConsultaCatalogo {
  private readonly now: () => number;

  constructor(private readonly deps: CatalogoServiceDeps) {
    this.now = deps.now ?? Date.now;
  }

  async consultarMenuPublico(filtros: FiltrosMenuPublico = {}): Promise<MenuPublicoResponse> {
    const datos = await this.deps.cache.obtenerOCargar(() => this.deps.repo.cargarDatosPublicos());
    return proyectarMenuPublico({
      menus: datos.menus,
      disponibilidadPorProducto: datos.disponibilidadPorProducto,
      ahora: new Date(this.now()),
      zonaHoraria: this.deps.zonaHoraria,
      filtros,
    });
  }

  obtenerProductoPublicado(productoId: string): Promise<ProductoPublicadoSnapshot | null> {
    return this.deps.repo.obtenerProductoPublicado(productoId);
  }

  obtenerVersion(menuId: string, numero: number): Promise<VersionInmutable | null> {
    return this.deps.repo.obtenerVersion(menuId, numero);
  }
}
