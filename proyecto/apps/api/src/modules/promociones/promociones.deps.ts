import type { AdminPromocionesService } from './aplicacion/administracion.service.js';

export const PROMOCIONES_DEPS = Symbol('PROMOCIONES_DEPS');

export interface PromocionesDeps {
  admin: AdminPromocionesService;
  /** Flag de las rutas de administración: con el flag apagado no existen (404). */
  isEnabled: () => Promise<boolean>;
}
