import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import { z } from 'zod';
import { Access, parse } from '../identidad/index.js';
import type { GuardedRequest } from '../identidad/index.js';
import {
  PEDIDOS_DEPS,
  PedidosError,
  PedidosErrorFilter,
  requirePedidosEnabled,
} from './pedidos.deps.js';
import type { PedidosDeps } from './pedidos.deps.js';

const SOLO_CLIENTE = { roles: ['cliente'] as const };
const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const cancelarBodySchema = z.object({
  versionEsperada: z
    .number({ error: 'Indica la versión actual del pedido.' })
    .int()
    .min(1, { error: 'La versión debe ser un entero positivo.' }),
});

const listarQuerySchema = z.object({
  cursor: z.iso.datetime().optional(),
  limite: z.coerce.number().int().min(1).max(50).optional(),
});

interface HttpResponseLike {
  status(code: number): HttpResponseLike;
  setHeader(name: string, value: string): void;
  flushHeaders?(): void;
  write?(chunk: string): boolean;
  end?(): void;
}

interface CloseableRequest extends GuardedRequest {
  headers: Record<string, string | string[] | undefined>;
  on?(event: 'close', listener: () => void): void;
}

function validarUuid(id: string): void {
  if (!UUID_RE.test(id)) {
    throw new PedidosError(400, 'datos_invalidos', 'El identificador del pedido no es válido.');
  }
}

function leerHeader(
  headers: Record<string, string | string[] | undefined>,
  nombre: string,
): string {
  const valor = headers[nombre.toLowerCase()];
  if (Array.isArray(valor)) return valor[0] ?? '';
  return valor ?? '';
}

@Controller('api/pedidos')
@UseFilters(PedidosErrorFilter)
export class PedidosClienteController {
  constructor(@Inject(PEDIDOS_DEPS) private readonly deps: PedidosDeps) {}

  @Post()
  @Access(SOLO_CLIENTE)
  async confirmar(
    @Req() request: CloseableRequest,
    @Res({ passthrough: true }) response: HttpResponseLike,
  ) {
    await requirePedidosEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const clave = leerHeader(request.headers, 'idempotency-key').trim();
    const sesion = request.sesion!;
    const resultado = await this.deps.confirmar.confirmar(sesion.cuentaId, clave);
    response.status(resultado.creado ? 201 : 200);
    return resultado.detalle;
  }

  @Get()
  @Access(SOLO_CLIENTE)
  async listar(
    @Query() query: Record<string, unknown>,
    @Req() request: CloseableRequest,
    @Res({ passthrough: true }) response: HttpResponseLike,
  ) {
    await requirePedidosEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const parsed = parse(listarQuerySchema, query);
    const sesion = request.sesion!;
    return this.deps.estado.listarParaCliente(sesion.cuentaId, {
      ...(parsed.cursor ? { cursor: parsed.cursor } : {}),
      ...(parsed.limite !== undefined ? { limite: parsed.limite } : {}),
    });
  }

  @Get(':id')
  @Access(SOLO_CLIENTE)
  async detalle(
    @Param('id') id: string,
    @Req() request: CloseableRequest,
    @Res({ passthrough: true }) response: HttpResponseLike,
  ) {
    await requirePedidosEnabled(this.deps);
    validarUuid(id);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.estado.obtenerParaCliente(id, request.sesion!.cuentaId);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  @Access(SOLO_CLIENTE)
  async cancelar(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: CloseableRequest,
    @Res({ passthrough: true }) response: HttpResponseLike,
  ) {
    await requirePedidosEnabled(this.deps);
    validarUuid(id);
    response.setHeader('Cache-Control', 'no-store');
    const parsed = parse(cancelarBodySchema, body);
    return this.deps.estado.cancelarPorCliente(
      id,
      request.sesion!.cuentaId,
      parsed.versionEsperada,
    );
  }

  @Get(':id/eventos')
  @Access(SOLO_CLIENTE)
  async eventos(
    @Param('id') id: string,
    @Req() request: CloseableRequest,
    @Res() response: HttpResponseLike,
  ): Promise<void> {
    await requirePedidosEnabled(this.deps);
    validarUuid(id);
    const detalle = await this.deps.estado.obtenerParaCliente(id, request.sesion!.cuentaId);

    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders?.();

    const escribir = (data: Record<string, unknown>) => {
      response.write?.(`event: estado\ndata: ${JSON.stringify(data)}\n\n`);
    };

    escribir({
      id: detalle.id,
      estado: detalle.estado,
      version: detalle.version,
      ocurridoEn: detalle.creadoEn,
    });

    const cancelarSuscripcion = this.deps.tiempoReal.suscribir((ev) => {
      if (ev.pedidoId !== id) return;
      escribir({
        id: ev.pedidoId,
        estado: ev.estado,
        version: ev.version,
        ocurridoEn: ev.ocurridoEn,
      });
    });

    const latido = setInterval(() => {
      response.write?.(': latido\n\n');
    }, this.deps.latidoSseMs ?? 25_000);
    latido.unref();

    request.on?.('close', () => {
      clearInterval(latido);
      cancelarSuscripcion();
      response.end?.();
    });
  }
}
