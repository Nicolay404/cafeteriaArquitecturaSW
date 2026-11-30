import { Body, Controller, Get, Inject, Param, Patch, Req, Res, UseFilters } from '@nestjs/common';
import { disponibilidadPatchRequest } from '../../../../../packages/contracts/src/catalogo.js';
import { Access, parse } from '../identidad/index.js';
import type { GuardedRequest } from '../identidad/index.js';
import {
  CATALOGO_DEPS,
  CatalogoError,
  CatalogoErrorFilter,
  requireCatalogoEnabled,
} from './catalogo.deps.js';
import type { CatalogoDeps } from './catalogo.deps.js';

interface NoStoreResponse {
  setHeader(name: string, value: string): void;
}

const PERSONAL_O_ADMIN = { roles: ['personal', 'admin'] as const };
const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

@Controller('api/personal/catalogo')
@UseFilters(CatalogoErrorFilter)
export class CatalogoPersonalController {
  constructor(@Inject(CATALOGO_DEPS) private readonly deps: CatalogoDeps) {}

  @Get('disponibilidad')
  @Access(PERSONAL_O_ADMIN)
  async listar(@Res({ passthrough: true }) response: NoStoreResponse) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    return { productos: await this.deps.disponibilidad.listarProductosPublicados() };
  }

  @Patch('productos/:id/disponibilidad')
  @Access(PERSONAL_O_ADMIN)
  async actualizar(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    if (!UUID_RE.test(id)) {
      throw new CatalogoError(
        400,
        'datos_invalidos',
        'El identificador del producto no es válido.',
      );
    }
    response.setHeader('Cache-Control', 'no-store');
    const sesion = request.sesion!;
    const rol = sesion.rol === 'admin' ? 'admin' : 'personal';
    const producto = await this.deps.disponibilidad.actualizarDisponibilidad(
      id,
      parse(disponibilidadPatchRequest, body),
      sesion.cuentaId,
      rol,
    );
    return { producto };
  }
}
