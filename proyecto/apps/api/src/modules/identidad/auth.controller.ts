import {
  Body,
  Catch,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import type { ZodType } from 'zod';
import {
  accesoRequest,
  camposDeError,
  correoRequest,
  invitacionAceptarRequest,
  mfaConfirmarRequest,
  mfaVerificarRequest,
  personalRequest,
  reautenticarRequest,
  registroRequest,
  restablecerRequest,
  tokenRequest,
} from '../../../../../packages/contracts/src/identidad.js';
import { Access, SESSION_COOKIE } from './guards.js';
import type { GuardedRequest } from './guards.js';
import { AuthError } from './auth-support.js';
import type { RequestContext } from './auth-support.js';
import type { LoginService } from './login.service.js';
import type { MfaService } from './mfa.service.js';
import type { RegistrationService } from './registration.service.js';
import type { SessionStore } from './sessions.js';
import type { StaffService } from './staff.service.js';

// Rutas de US1 (contracts/identidad-clientes.md). Todas están detrás del flag
// `identidad-habilitada`: apagado, responden 404 como si no existieran. Las respuestas de registro,
// reenvío y recuperación son idénticas exista o no la cuenta (FR-006).

export const IDENTIDAD_DEPS = Symbol('IDENTIDAD_DEPS');

export interface IdentidadDeps {
  registration: RegistrationService;
  login: LoginService;
  mfa: MfaService;
  staff: StaffService;
  sessions: SessionStore;
  isEnabled: () => Promise<boolean>;
  /** Reloj del guard de acceso (reautenticación); solo lo cambian las pruebas. */
  now?: () => number;
  /** `Secure` en la cookie: siempre salvo en el entorno local sin HTTPS. */
  cookieSecure: boolean;
}

interface Response {
  setHeader(name: string, value: string): void;
  status(code: number): Response;
  json(body: unknown): void;
}
type Request = GuardedRequest;

/** Traduce los errores de negocio a la respuesta uniforme `{codigo, mensaje, campos?}`. */
@Catch(AuthError)
export class AuthErrorFilter implements ExceptionFilter {
  catch(error: AuthError, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (error.options.retryAfterSeconds !== undefined)
      response.setHeader('Retry-After', String(error.options.retryAfterSeconds));
    response.setHeader('Cache-Control', 'no-store');
    response.status(error.status).json({
      codigo: error.codigo,
      mensaje: error.mensaje,
      ...(error.options.campos ? { campos: error.options.campos } : {}),
    });
  }
}

export function parse<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const { mensaje, campos } = camposDeError(result.error);
  throw new AuthError(400, 'datos_invalidos', mensaje, { ...(campos ? { campos } : {}) });
}

export const requestContext = (request: Request): RequestContext => ({
  ip: request.ip,
  agente:
    typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : undefined,
});

@Controller('api/auth')
@UseFilters(AuthErrorFilter)
export class AuthController {
  constructor(@Inject(IDENTIDAD_DEPS) private readonly deps: IdentidadDeps) {}

  private async enabled() {
    if (!(await this.deps.isEnabled())) throw new NotFoundException();
  }

  private cookie(value: string, maxAge?: number) {
    return [
      `${SESSION_COOKIE}=${value}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      ...(this.deps.cookieSecure ? ['Secure'] : []),
      ...(maxAge !== undefined ? [`Max-Age=${maxAge}`] : []),
    ].join('; ');
  }

  @Post('registro')
  @HttpCode(202)
  async registro(@Body() body: unknown, @Req() request: Request) {
    await this.enabled();
    const data = parse(registroRequest, body);
    await this.deps.registration.register(data, requestContext(request));
    return { mensaje: 'Si el correo es válido, te enviamos un mensaje para confirmar tu cuenta.' };
  }

  @Post('confirmar-correo')
  @HttpCode(204)
  async confirmar(@Body() body: unknown) {
    await this.enabled();
    await this.deps.registration.confirmEmail(parse(tokenRequest, body).token);
  }

  @Post('reenviar-confirmacion')
  @HttpCode(202)
  async reenviar(@Body() body: unknown, @Req() request: Request) {
    await this.enabled();
    await this.deps.registration.resendConfirmation(
      parse(correoRequest, body).correo,
      requestContext(request),
    );
    return { mensaje: 'Si la cuenta existe y falta confirmarla, te enviamos un nuevo enlace.' };
  }

  @Post('acceso')
  @HttpCode(200)
  async acceso(
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enabled();
    const result = await this.deps.login.login(parse(accesoRequest, body), requestContext(request));
    response.setHeader('Set-Cookie', this.cookie(result.token));
    response.setHeader('Cache-Control', 'no-store');
    return {
      requiereMfa: result.requiereMfa,
      mfaConfigurado: result.mfaConfigurado,
      rol: result.rol,
      csrf: result.csrf,
    };
  }

  @Post('cierre')
  @HttpCode(204)
  @Access({ allowPartialMfa: true })
  async cierre(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.enabled();
    await this.deps.login.logout(request.sesionToken);
    response.setHeader('Set-Cookie', this.cookie('', 0));
  }

  @Post('recuperar')
  @HttpCode(202)
  async recuperar(@Body() body: unknown, @Req() request: Request) {
    await this.enabled();
    await this.deps.login.requestRecovery(
      parse(correoRequest, body).correo,
      requestContext(request),
    );
    return {
      mensaje: 'Si la cuenta existe, te enviamos un enlace para elegir una contraseña nueva.',
    };
  }

  @Post('restablecer')
  @HttpCode(204)
  async restablecer(@Body() body: unknown, @Req() request: Request) {
    await this.enabled();
    await this.deps.login.resetPassword(parse(restablecerRequest, body), requestContext(request));
  }

  @Get('sesion')
  @Access({ allowPartialMfa: true })
  async sesion(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.enabled();
    response.setHeader('Cache-Control', 'no-store');
    const session = request.sesion!;
    return {
      rol: session.rol,
      nombre: await this.deps.login.displayName(session.cuentaId),
      mfaVerificado: session.mfaVerificado,
      mfaConfigurado: await this.deps.mfa.isEnabled(session.cuentaId),
      csrf: session.csrf,
    };
  }

  /** Confirmar la contraseña antes de una acción sensible: habilita 5 minutos de reautenticación. */
  @Post('reautenticar')
  @HttpCode(204)
  @Access()
  async reautenticar(@Body() body: unknown, @Req() request: Request) {
    await this.enabled();
    await this.deps.login.reauthenticate(
      request.sesion!.cuentaId,
      request.sesionToken!,
      parse(reautenticarRequest, body).contrasena,
      requestContext(request),
    );
  }

  /** La persona invitada por un administrador elige su contraseña con el enlace de un solo uso. */
  @Post('invitacion/aceptar')
  @HttpCode(204)
  async aceptarInvitacion(@Body() body: unknown) {
    await this.enabled();
    await this.deps.staff.acceptInvitation(parse(invitacionAceptarRequest, body));
  }

  /** Primer paso de la configuración: devuelve el secreto y el URI para el código QR. */
  @Post('mfa/activar/iniciar')
  @HttpCode(200)
  @Access({ allowPartialMfa: true })
  async iniciarMfa(@Res({ passthrough: true }) response: Response, @Req() request: Request) {
    await this.enabled();
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.mfa.startSetup(request.sesion!.cuentaId);
  }

  /** Segundo paso: con un código válido se activa y se entregan los códigos de recuperación UNA vez. */
  @Post('mfa/activar/confirmar')
  @HttpCode(200)
  @Access({ allowPartialMfa: true })
  async confirmarMfa(
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.enabled();
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.mfa.confirmSetup(
      request.sesion!.cuentaId,
      request.sesionToken!,
      parse(mfaConfirmarRequest, body).codigo,
      requestContext(request),
    );
  }

  /** Completa el acceso de personal y administradores con un código TOTP o de recuperación. */
  @Post('mfa/verificar')
  @HttpCode(204)
  @Access({ allowPartialMfa: true })
  async verificarMfa(@Body() body: unknown, @Req() request: Request) {
    await this.enabled();
    await this.deps.mfa.verify(
      request.sesion!.cuentaId,
      request.sesionToken!,
      parse(mfaVerificarRequest, body),
      requestContext(request),
    );
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const parseId = (value: string) => {
  if (!UUID.test(value)) throw new AuthError(404, 'no_encontrado', 'No encontramos esa cuenta.');
  return value;
};

/** Administración del personal (US2). Solo administradores con el segundo factor verificado. */
@Controller('api/admin/personal')
@UseFilters(AuthErrorFilter)
export class AdminController {
  constructor(@Inject(IDENTIDAD_DEPS) private readonly deps: IdentidadDeps) {}

  private async enabled() {
    if (!(await this.deps.isEnabled())) throw new NotFoundException();
  }

  @Get()
  @Access({ roles: ['admin'] })
  async listar(@Res({ passthrough: true }) response: Response) {
    await this.enabled();
    response.setHeader('Cache-Control', 'no-store');
    return { personal: await this.deps.staff.list() };
  }

  @Post()
  @HttpCode(201)
  @Access({ roles: ['admin'] })
  async crear(@Body() body: unknown, @Req() request: Request) {
    await this.enabled();
    return this.deps.staff.invite(
      parse(personalRequest, body),
      request.sesion!.cuentaId,
      requestContext(request),
    );
  }

  @Post(':id/desactivar')
  @HttpCode(204)
  @Access({ roles: ['admin'] })
  async desactivar(@Param('id') id: string, @Req() request: Request) {
    await this.enabled();
    await this.deps.staff.deactivate(
      request.sesion!.cuentaId,
      parseId(id),
      requestContext(request),
    );
  }

  @Post(':id/reactivar')
  @HttpCode(204)
  @Access({ roles: ['admin'] })
  async reactivar(@Param('id') id: string, @Req() request: Request) {
    await this.enabled();
    await this.deps.staff.reactivate(
      request.sesion!.cuentaId,
      parseId(id),
      requestContext(request),
    );
  }

  /** Restablecer el segundo factor de otra persona: exige haber confirmado la contraseña hace poco. */
  @Post(':id/restablecer-mfa')
  @HttpCode(204)
  @Access({ roles: ['admin'], reauthSeconds: 300 })
  async restablecerMfa(@Param('id') id: string, @Req() request: Request) {
    await this.enabled();
    await this.deps.mfa.reset(request.sesion!.cuentaId, parseId(id), requestContext(request));
  }
}
