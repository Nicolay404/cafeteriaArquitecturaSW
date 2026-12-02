import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { PedidosClienteController } from './pedidos-cliente.controller.js';
import { PEDIDOS_DEPS } from './pedidos.deps.js';
import type { PedidosDeps } from './pedidos.deps.js';
import { PedidosPersonalController } from './pedidos-personal.controller.js';

@Module({})
export class PedidosModule {}

/** Módulo de Pedidos cableado desde la raíz de composición (Constitución V). */
export function buildPedidosModule(deps: PedidosDeps) {
  @Module({
    controllers: [PedidosClienteController, PedidosPersonalController],
    providers: [{ provide: PEDIDOS_DEPS, useValue: deps }],
  })
  class PedidosWiredModule {}
  return PedidosWiredModule;
}
