import { Controller, Get, Inject, Req, Res, UseFilters } from '@nestjs/common';
import { Access, AuthErrorFilter } from '../identidad/index.js';
import type { GuardedRequest } from '../identidad/index.js';
import { CLIENTES_DEPS, currentCustomer } from './clientes.deps.js';
import type { ClientesDeps } from './clientes.deps.js';

@Controller('api/clientes/yo/pedidos')
@UseFilters(AuthErrorFilter)
export class OrdersHistoryController {
  constructor(@Inject(CLIENTES_DEPS) private readonly deps: ClientesDeps) {}

  @Get()
  @Access({ roles: ['cliente'] })
  async listar(
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: { setHeader(name: string, value: string): void },
  ) {
    const { personaId } = await currentCustomer(this.deps, request);
    response.setHeader('Cache-Control', 'no-store');
    return { pedidos: await this.deps.profile.history(personaId) };
  }
}
