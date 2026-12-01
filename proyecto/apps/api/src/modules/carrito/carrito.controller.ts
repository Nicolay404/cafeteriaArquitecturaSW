// Endpoints del carrito (T009; specs/004-carrito-compras/contracts/carrito-http.md).
// Solo clientes con sesión (`@Access` de Identidad, que también exige CSRF en los cambios).
// El carrito es siempre el de la cuenta de la sesión: nunca se acepta un id del cuerpo.

import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Req,
  UseFilters,
} from '@nestjs/common';
import { Access, type GuardedRequest } from '../identidad/index.js';
import type { VistaCarrito } from './aplicacion/carrito.service.js';
import {
  CARRITO_DEPS,
  CarritoErrorFilter,
  CarritoHttpError,
  aHttp,
  requireCarritoEnabled,
  type CarritoDeps,
} from './carrito.deps.js';

const SOLO_CLIENTES = { roles: ['cliente'] } as const;
const MAX_ID = 100;
const MAX_CUPON = 64;

function cuentaDe(request: GuardedRequest): string {
  const cuentaId = request.sesion?.cuentaId;
  // El guard ya lo garantiza; se comprueba por si la ruta se registrara sin él.
  if (!cuentaId)
    throw new CarritoHttpError(401, 'sesion_requerida', 'Inicia sesión para usar tu carrito.');
  return cuentaId;
}

const objeto = (body: unknown): Record<string, unknown> =>
  typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};

function texto(valor: unknown, campo: string, mensaje: string, maximo: number): string {
  if (typeof valor !== 'string' || valor.trim() === '' || valor.length > maximo)
    throw new CarritoHttpError(422, 'datos_invalidos', 'Revisa los datos enviados.', [
      { campo, mensaje },
    ]);
  return valor;
}

function numero(valor: unknown): number {
  if (typeof valor !== 'number')
    throw new CarritoHttpError(422, 'datos_invalidos', 'Revisa los datos enviados.', [
      { campo: 'cantidad', mensaje: 'Indica la cantidad con un número entero.' },
    ]);
  return valor;
}

@Controller('api/carrito')
@UseFilters(CarritoErrorFilter)
export class CarritoController {
  constructor(@Inject(CARRITO_DEPS) private readonly deps: CarritoDeps) {}

  private async ejecutar(operacion: () => Promise<VistaCarrito>): Promise<VistaCarrito> {
    await requireCarritoEnabled(this.deps);
    try {
      return await operacion();
    } catch (error) {
      throw aHttp(error);
    }
  }

  @Get()
  @Access(SOLO_CLIENTES)
  ver(@Req() request: GuardedRequest) {
    return this.ejecutar(() => this.deps.carrito.ver(cuentaDe(request)));
  }

  @Post('lineas')
  @Access(SOLO_CLIENTES)
  agregar(@Req() request: GuardedRequest, @Body() body: unknown) {
    return this.ejecutar(() => {
      const datos = objeto(body);
      const productoId = texto(
        datos['productoId'],
        'productoId',
        'Elige un producto del menú.',
        MAX_ID,
      );
      return this.deps.carrito.agregar(cuentaDe(request), productoId, numero(datos['cantidad']));
    });
  }

  @Put('lineas/:productoId')
  @Access(SOLO_CLIENTES)
  fijarCantidad(
    @Req() request: GuardedRequest,
    @Param('productoId') productoId: string,
    @Body() body: unknown,
  ) {
    return this.ejecutar(() =>
      this.deps.carrito.fijarCantidad(
        cuentaDe(request),
        productoId,
        numero(objeto(body)['cantidad']),
      ),
    );
  }

  @Delete('lineas/:productoId')
  @Access(SOLO_CLIENTES)
  quitar(@Req() request: GuardedRequest, @Param('productoId') productoId: string) {
    return this.ejecutar(() => this.deps.carrito.quitar(cuentaDe(request), productoId));
  }

  @Post('deshacer')
  @Access(SOLO_CLIENTES)
  deshacer(@Req() request: GuardedRequest) {
    return this.ejecutar(() => this.deps.carrito.deshacer(cuentaDe(request)));
  }

  @Delete()
  @Access(SOLO_CLIENTES)
  vaciar(@Req() request: GuardedRequest) {
    return this.ejecutar(() => this.deps.carrito.vaciar(cuentaDe(request)));
  }

  @Put('cupon')
  @Access(SOLO_CLIENTES)
  aplicarCupon(@Req() request: GuardedRequest, @Body() body: unknown) {
    return this.ejecutar(() => {
      const codigo = texto(
        objeto(body)['codigo'],
        'codigo',
        'Escribe el código del cupón.',
        MAX_CUPON,
      );
      return this.deps.carrito.aplicarCupon(cuentaDe(request), codigo);
    });
  }

  @Delete('cupon')
  @Access(SOLO_CLIENTES)
  quitarCupon(@Req() request: GuardedRequest) {
    return this.ejecutar(() => this.deps.carrito.quitarCupon(cuentaDe(request)));
  }
}
