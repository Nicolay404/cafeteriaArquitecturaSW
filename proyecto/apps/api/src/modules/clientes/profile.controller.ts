import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Patch,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import {
  cambioContrasenaRequest,
  cambioCorreoRequest,
  perfilPatch,
} from '../../../../../packages/contracts/src/clientes.js';
import { tokenRequest } from '../../../../../packages/contracts/src/identidad.js';
import { Access, AuthErrorFilter, parse, requestContext } from '../identidad/index.js';
import type { GuardedRequest } from '../identidad/index.js';
import { CLIENTES_DEPS, currentCustomer } from './clientes.deps.js';
import type { ClientesDeps } from './clientes.deps.js';

/** Cambiar las credenciales exige haber confirmado la contraseña hace menos de 5 minutos. */
const SENSITIVE = { roles: ['cliente'] as const, reauthSeconds: 300 };

interface Response {
  setHeader(name: string, value: string): void;
}

@Controller('api/clientes/yo')
@UseFilters(AuthErrorFilter)
export class ProfileController {
  constructor(@Inject(CLIENTES_DEPS) private readonly deps: ClientesDeps) {}

  @Get()
  @Access({ roles: ['cliente'] })
  async ver(@Req() request: GuardedRequest, @Res({ passthrough: true }) response: Response) {
    const { personaId } = await currentCustomer(this.deps, request);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.profile.get(personaId);
  }

  @Patch()
  @Access({ roles: ['cliente'] })
  async editar(
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { personaId } = await currentCustomer(this.deps, request);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.profile.update(personaId, parse(perfilPatch, body));
  }

  @Post('correo')
  @HttpCode(202)
  @Access(SENSITIVE)
  async pedirCorreo(@Body() body: unknown, @Req() request: GuardedRequest) {
    const { cuentaId } = await currentCustomer(this.deps, request);
    await this.deps.cuentas.pedirCambioDeCorreo(
      cuentaId,
      parse(cambioCorreoRequest, body).correoNuevo,
      requestContext(request),
    );
    return { mensaje: 'Si el correo se puede usar, te enviamos un enlace para confirmarlo.' };
  }

  @Post('correo/confirmar')
  @HttpCode(204)
  @Access(SENSITIVE)
  async confirmarCorreo(@Body() body: unknown, @Req() request: GuardedRequest) {
    const { cuentaId } = await currentCustomer(this.deps, request);
    await this.deps.cuentas.confirmarCambioDeCorreo(
      cuentaId,
      parse(tokenRequest, body).token,
      requestContext(request),
    );
  }

  @Post('contrasena')
  @HttpCode(204)
  @Access(SENSITIVE)
  async cambiarContrasena(@Body() body: unknown, @Req() request: GuardedRequest) {
    const { cuentaId } = await currentCustomer(this.deps, request);
    await this.deps.cuentas.cambiarContrasena(
      cuentaId,
      request.sesionToken!,
      parse(cambioContrasenaRequest, body),
      requestContext(request),
    );
  }
}
