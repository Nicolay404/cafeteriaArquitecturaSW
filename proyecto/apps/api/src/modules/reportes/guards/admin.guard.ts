import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { GuardedRequest } from '../../identidad/index.js';

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<GuardedRequest>();
    const session = request.sesion;

    if (!session) {
      throw new UnauthorizedException(
        'Se requiere una sesión autenticada para acceder al panel de administración',
      );
    }

    if (session.rol !== 'admin') {
      throw new ForbiddenException('Acceso denegado: se requiere rol de administrador');
    }

    if (!session.mfaVerificado) {
      throw new ForbiddenException(
        'Acceso denegado: se requiere segundo factor de autenticación verificado',
      );
    }

    return true;
  }
}
