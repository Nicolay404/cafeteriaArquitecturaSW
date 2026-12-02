import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { PromocionesAdminController } from './promociones-admin.controller.js';
import { PROMOCIONES_DEPS, type PromocionesDeps } from './promociones.deps.js';

@Module({})
export class PromocionesModule {}

/** Módulo de Promociones cableado desde la raíz de composición (constitución V). */
export function buildPromocionesModule(deps: PromocionesDeps) {
  @Module({
    controllers: [PromocionesAdminController],
    providers: [{ provide: PROMOCIONES_DEPS, useValue: deps }],
  })
  class PromocionesWiredModule {}
  return PromocionesWiredModule;
}
