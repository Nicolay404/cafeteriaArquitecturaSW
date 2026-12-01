import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { CarritoController } from './carrito.controller.js';
import { CARRITO_DEPS, type CarritoDeps } from './carrito.deps.js';

@Module({})
export class CarritoModule {}

/** Módulo del Carrito cableado desde la raíz de composición (constitución V). */
export function buildCarritoModule(deps: CarritoDeps) {
  @Module({
    controllers: [CarritoController],
    providers: [{ provide: CARRITO_DEPS, useValue: deps }],
  })
  class CarritoWiredModule {}
  return CarritoWiredModule;
}
