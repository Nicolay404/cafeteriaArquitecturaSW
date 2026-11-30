import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Put,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import {
  consentimientoRequest,
  eliminacionRequest,
} from '../../../../../packages/contracts/src/clientes.js';
import { Access, AuthError, AuthErrorFilter, SESSION_COOKIE, parse } from '../identidad/index.js';
import type { GuardedRequest } from '../identidad/index.js';
import { CLIENTES_DEPS, currentCustomer } from './clientes.deps.js';
import type { ClientesDeps } from './clientes.deps.js';
import { esOpcional } from './consents.service.js';
import { INVENTARIO } from './inventory.js';

/** Descargar o borrar los datos exige haber confirmado la contraseña hace menos de 5 minutos. */
const SENSITIVE = { roles: ['cliente'] as const, reauthSeconds: 300 };

interface Response {
  setHeader(name: string, value: string): void;
}

@Controller('api/clientes/yo')
@UseFilters(AuthErrorFilter)
export class PrivacyController {
  constructor(@Inject(CLIENTES_DEPS) private readonly deps: ClientesDeps) {}

  @Get('datos')
  @Access({ roles: ['cliente'] })
  async datos(@Req() request: GuardedRequest) {
    await currentCustomer(this.deps, request);
    return { datos: INVENTARIO };
  }

  @Get('consentimientos')
  @Access({ roles: ['cliente'] })
  async consentimientos(
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { personaId } = await currentCustomer(this.deps, request);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.consents.current(personaId);
  }

  @Put('consentimientos/:finalidad')
  @Access({ roles: ['cliente'] })
  async cambiar(
    @Param('finalidad') finalidad: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { personaId } = await currentCustomer(this.deps, request);
    if (!esOpcional(finalidad))
      throw new AuthError(404, 'no_encontrado', 'Ese consentimiento no se puede cambiar.');
    await this.deps.consents.set(personaId, finalidad, parse(consentimientoRequest, body).estado);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.consents.current(personaId);
  }

  @Get('exportacion')
  @Access(SENSITIVE)
  async exportar(@Req() request: GuardedRequest, @Res({ passthrough: true }) response: Response) {
    const { cuentaId, personaId } = await currentCustomer(this.deps, request);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Disposition', 'attachment; filename="cafeteria-mis-datos.json"');
    return this.deps.rights.export(cuentaId, personaId);
  }

  @Delete()
  @HttpCode(202)
  @Access(SENSITIVE)
  async eliminar(
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { cuentaId, personaId } = await currentCustomer(this.deps, request);
    parse(eliminacionRequest, body);
    const estado = await this.deps.rights.requestDeletion(cuentaId, personaId);
    response.setHeader('Cache-Control', 'no-store');
    if (estado === 'completada')
      response.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
      );
    return { estado };
  }
}
