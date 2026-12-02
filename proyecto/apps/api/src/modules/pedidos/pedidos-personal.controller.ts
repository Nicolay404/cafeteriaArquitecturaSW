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
import { ESTADOS_PEDIDO } from './dominio/tipos.js';
import type { EstadoPedido } from './dominio/tipos.js';
import {
  PEDIDOS_DEPS,
  PedidosError,
  PedidosErrorFilter,
  requirePedidosEnabled,
} from './pedidos.deps.js';
import type { PedidosDeps } from './pedidos.deps.js';

const PERSONAL_O_ADMIN = { roles: ['personal', 'admin'] as const };
const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const cambiarEstadoBodySchema = z.object({
  hacia: z.enum(['en_preparacion', 'listo', 'cancelado'], {
    error: 'Estado destino no válido para esta acción.',
  }),
  versionEsperada: z.number({ error: 'Indica la versión esperada del pedido.' }).int().min(1),
  motivo: z.string().max(200).optional(),
});

const entregarBodySchema = z.object({
  codigoRetiro: z
    .string({ error: 'Escribe el código de retiro del cliente.' })
    .trim()
    .min(1, { error: 'Escribe el código de retiro del cliente.' })
    .max(20),
  versionEsperada: z.number({ error: 'Indica la versión esperada del pedido.' }).int().min(1),
});

interface HttpResponseLike {
  setHeader(name: string, value: string): void;
  flushHeaders?(): void;
  write?(chunk: string): boolean;
  end?(): void;
}

interface CloseableRequest extends GuardedRequest {
  on?(event: 'close', listener: () => void): void;
}

function validarUuid(id: string): void {
  if (!UUID_RE.test(id)) {
    throw new PedidosError(400, 'datos_invalidos', 'El identificador del pedido no es válido.');
  }
}

function parsearEstadosQuery(raw?: string): EstadoPedido[] | undefined {
  if (!raw || raw.trim() === '') return undefined;
  const permitidos = new Set<string>(ESTADOS_PEDIDO);
  const lista = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const item of lista) {
    if (!permitidos.has(item)) {
      throw new PedidosError(400, 'datos_invalidos', `El estado "${item}" no es válido.`);
    }
  }
  return lista as EstadoPedido[];
}

@Controller('api/personal/pedidos')
@UseFilters(PedidosErrorFilter)
export class PedidosPersonalController {
  constructor(@Inject(PEDIDOS_DEPS) private readonly deps: PedidosDeps) {}

  @Get()
  @Access(PERSONAL_O_ADMIN)
  async cola(
    @Query('estado') estadoRaw: string | undefined,
    @Res({ passthrough: true }) response: HttpResponseLike,
  ) {
    await requirePedidosEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const estados = parsearEstadosQuery(estadoRaw);
    const pedidos = await this.deps.estado.listarColaPersonal(estados);
    return { pedidos };
  }

  @Get('eventos')
  @Access(PERSONAL_O_ADMIN)
  async eventos(
    @Req() request: CloseableRequest,
    @Res() response: HttpResponseLike,
  ): Promise<void> {
    await requirePedidosEnabled(this.deps);
    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders?.();
    response.write?.(': conectado\n\n');

    const cancelarSuscripcion = this.deps.tiempoReal.suscribir((ev) => {
      if (!ev.cola) return;
      response.write?.(`event: pedido\ndata: ${JSON.stringify(ev.cola)}\n\n`);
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

  @Post(':id/estado')
  @HttpCode(200)
  @Access(PERSONAL_O_ADMIN)
  async cambiarEstado(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: CloseableRequest,
    @Res({ passthrough: true }) response: HttpResponseLike,
  ) {
    await requirePedidosEnabled(this.deps);
    validarUuid(id);
    response.setHeader('Cache-Control', 'no-store');
    const parsed = parse(cambiarEstadoBodySchema, body);
    return this.deps.estado.cambiarEstadoPorPersonal(id, request.sesion!.cuentaId, {
      hacia: parsed.hacia,
      versionEsperada: parsed.versionEsperada,
      ...(parsed.motivo !== undefined ? { motivo: parsed.motivo } : {}),
    });
  }

  @Post(':id/entregar')
  @HttpCode(200)
  @Access(PERSONAL_O_ADMIN)
  async entregar(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: CloseableRequest,
    @Res({ passthrough: true }) response: HttpResponseLike,
  ) {
    await requirePedidosEnabled(this.deps);
    validarUuid(id);
    response.setHeader('Cache-Control', 'no-store');
    const parsed = parse(entregarBodySchema, body);
    return this.deps.estado.entregarPorPersonal(id, request.sesion!.cuentaId, {
      codigoRetiro: parsed.codigoRetiro,
      versionEsperada: parsed.versionEsperada,
    });
  }
}
