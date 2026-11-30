export { CatalogoModule, buildCatalogoModule } from './catalogo.module.js';
export { CatalogoAdminService } from './catalogo-admin.service.js';
export { CatalogoCache } from './catalogo.cache.js';
export { CatalogoRepository } from './catalogo.repository.js';
export { CatalogoService } from './catalogo.service.js';
export { DisponibilidadService } from './disponibilidad.service.js';
export { ImagenesService, PgAlmacenImagenes } from './imagenes.service.js';
export type {
  AlmacenImagenes,
  ConsultaCatalogo,
  DescuentoExistencias,
  ImagenBinaria,
  ImagenGuardada,
  ItemVenta,
  ProductoPublicadoSnapshot,
  ResultadoDescuento,
  VersionInmutable,
} from './ports.js';
