export { CarritoModule, buildCarritoModule } from './carrito.module.js';
export type { CarritoDeps } from './carrito.deps.js';
export {
  CarritoService,
  type CarritoApi,
  type CarritoParaConfirmar,
  type DependenciasCarrito,
  type LineaVistaCarrito,
  type VistaCarrito,
} from './aplicacion/carrito.service.js';
export type {
  AlmacenCarritos,
  CatalogoParaCarrito,
  PreciosParaCarrito,
  ProductoParaCarrito,
} from './aplicacion/puertos.js';
export {
  OlvidarClienteEliminado,
  type CuentasParaCarrito,
  type ResultadoOlvido,
} from './aplicacion/olvidar-cliente.js';
export { AlmacenRedisPostgres } from './infraestructura/almacen-redis-postgres.js';
export { CatalogoParaCarritoAdaptador } from './infraestructura/catalogo.adaptador.js';
export {
  LIMITES_POR_DEFECTO,
  type Ajuste,
  type AvisoCarrito,
  type Limites,
} from './dominio/tipos.js';
export type { LineaPedida } from './dominio/carrito.js';
