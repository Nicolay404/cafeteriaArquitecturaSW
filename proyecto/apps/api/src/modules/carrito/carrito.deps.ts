import { Catch, NotFoundException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { ConflictoCarrito } from './aplicacion/puertos.js';
import type { CarritoService } from './aplicacion/carrito.service.js';
import { ErrorCarrito } from './dominio/carrito.js';

export const CARRITO_DEPS = Symbol('CARRITO_DEPS');

export interface CarritoDeps {
  carrito: CarritoService;
  /** Flag `carrito-habilitado`: con el flag apagado las rutas no existen (404). */
  isEnabled: () => Promise<boolean>;
}

export interface CampoError {
  campo: string;
  mensaje: string;
}

/** Error HTTP del Carrito con el formato común `{ codigo, mensaje, campos }`. */
export class CarritoHttpError extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    message: string,
    readonly campos?: CampoError[],
    readonly retryAfterSegundos?: number,
  ) {
    super(message);
    this.name = 'CarritoHttpError';
  }
}

const ESTADO_POR_CODIGO: Readonly<Record<string, number>> = {
  cantidad_invalida: 422,
  limite_carrito: 422,
  producto_no_disponible: 422,
  cupon_vacio: 422,
  linea_no_encontrada: 404,
  nada_que_deshacer: 409,
};

/** Ventana del límite de intentos de cupón de Promociones (spec 5, research R6). */
const ESPERA_CUPON_SEGUNDOS = 15 * 60;

/** Traduce los errores del dominio y de otros módulos a respuestas HTTP; el resto se propaga. */
export function aHttp(error: unknown): unknown {
  if (error instanceof ErrorCarrito)
    return new CarritoHttpError(
      ESTADO_POR_CODIGO[error.codigo] ?? 422,
      error.codigo,
      error.message,
    );
  if (error instanceof ConflictoCarrito)
    return new CarritoHttpError(
      409,
      'carrito_en_conflicto',
      'Tu carrito cambió en otro dispositivo. Recarga la página e inténtalo de nuevo.',
    );
  // Promociones (spec 5) aún no exporta esta clase por su index.ts; se reconoce por su nombre.
  if (error instanceof Error && error.name === 'DemasiadosIntentosCupon')
    return new CarritoHttpError(
      429,
      'demasiados_intentos_cupon',
      error.message,
      undefined,
      ESPERA_CUPON_SEGUNDOS,
    );
  return error;
}

interface RespuestaHttp {
  status(code: number): RespuestaHttp;
  setHeader(name: string, value: string): void;
  json(body: unknown): void;
}

@Catch(CarritoHttpError)
export class CarritoErrorFilter implements ExceptionFilter {
  catch(error: CarritoHttpError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<RespuestaHttp>();
    if (error.retryAfterSegundos !== undefined)
      response.setHeader('Retry-After', String(error.retryAfterSegundos));
    response.status(error.status).json({
      codigo: error.codigo,
      mensaje: error.message,
      ...(error.campos && error.campos.length > 0 ? { campos: error.campos } : {}),
    });
  }
}

export async function requireCarritoEnabled(deps: CarritoDeps): Promise<void> {
  if (!(await deps.isEnabled())) throw new NotFoundException();
}
