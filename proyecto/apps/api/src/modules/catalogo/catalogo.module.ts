import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { CatalogoAdminController } from './catalogo-admin.controller.js';
import { CATALOGO_DEPS } from './catalogo.deps.js';
import type { CatalogoDeps } from './catalogo.deps.js';
import { CatalogoPersonalController } from './catalogo-personal.controller.js';
import { CatalogoPublicoController } from './catalogo-publico.controller.js';

@Module({})
export class CatalogoModule {}

/** Módulo de Catálogo cableado desde la raíz de composición (Constitución V). */
export function buildCatalogoModule(deps: CatalogoDeps) {
  @Module({
    controllers: [CatalogoPublicoController, CatalogoAdminController, CatalogoPersonalController],
    providers: [{ provide: CATALOGO_DEPS, useValue: deps }],
  })
  class CatalogoWiredModule {}
  return CatalogoWiredModule;
}
