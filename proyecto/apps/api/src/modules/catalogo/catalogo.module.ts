import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { CATALOGO_DEPS } from './catalogo.deps.js';
import type { CatalogoDeps } from './catalogo.deps.js';
import { CatalogoPublicoController } from './catalogo-publico.controller.js';

@Module({})
export class CatalogoModule {}

/** Módulo de Catálogo cableado desde la raíz de composición (Constitución V). */
export function buildCatalogoModule(deps: CatalogoDeps) {
  @Module({
    controllers: [CatalogoPublicoController],
    providers: [{ provide: CATALOGO_DEPS, useValue: deps }],
  })
  class CatalogoWiredModule {}
  return CatalogoWiredModule;
}
