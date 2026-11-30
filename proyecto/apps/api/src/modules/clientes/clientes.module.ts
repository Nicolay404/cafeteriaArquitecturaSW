import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { CLIENTES_DEPS } from './clientes.deps.js';
import type { ClientesDeps } from './clientes.deps.js';
import { OrdersHistoryController } from './orders-history.controller.js';
import { PrivacyController } from './privacy.controller.js';
import { ProfileController } from './profile.controller.js';

@Module({})
export class ClientesModule {}

/** Módulo de Clientes ya cableado; el guard de acceso lo aporta Identidad de forma global. */
export function buildClientesModule(deps: ClientesDeps) {
  @Module({
    controllers: [ProfileController, OrdersHistoryController, PrivacyController],
    providers: [{ provide: CLIENTES_DEPS, useValue: deps }],
  })
  class ClientesWiredModule {}
  return ClientesWiredModule;
}
