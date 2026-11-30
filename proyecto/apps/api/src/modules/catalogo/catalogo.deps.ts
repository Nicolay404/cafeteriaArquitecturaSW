import { Catch, HttpException, NotFoundException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { AuthError } from '../identidad/index.js';
import type { CatalogoAdminService } from './catalogo-admin.service.js';
import type { CatalogoService } from './catalogo.service.js';
import type { DisponibilidadService } from './disponibilidad.service.js';
import type { ImagenesService } from './imagenes.service.js';

export const CATALOGO_DEPS = Symbol('CATALOGO_DEPS');

export interface CatalogoDeps {
  catalogo: CatalogoService;
  admin: CatalogoAdminService;
  disponibilidad: DisponibilidadService;
  imagenes: ImagenesService;
  isEnabled: () => Promise<boolean>;
}

export interface CampoError {
  campo: string;
  mensaje: string;
}

export class CatalogoError extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    message: string,
    readonly campos?: CampoError[],
  ) {
    super(message);
    this.name = 'CatalogoError';
  }
}

interface ErrorResponse {
  status(code: number): ErrorResponse;
  json(body: unknown): void;
}

@Catch(CatalogoError, AuthError)
export class CatalogoErrorFilter implements ExceptionFilter {
  catch(error: CatalogoError | AuthError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ErrorResponse>();
    const payload: { codigo: string; mensaje: string; campos?: CampoError[] } = {
      codigo: error.codigo,
      mensaje: error.message,
    };
    const campos = error instanceof CatalogoError ? error.campos : error.options?.campos;
    if (campos && campos.length > 0) payload.campos = campos;
    response.status(error.status).json(payload);
  }
}

/** Las rutas de Catálogo devuelven 404 cuando el flag `catalogo-habilitado` está apagado. */
export async function requireCatalogoEnabled(deps: CatalogoDeps): Promise<void> {
  if (!(await deps.isEnabled())) throw new NotFoundException();
}

export function httpNotFound(mensaje: string): HttpException {
  return new HttpException({ codigo: 'no_encontrado', mensaje }, 404);
}
