import { randomUUID } from 'node:crypto';
import { Catch, NotFoundException } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { AuthError } from '../identidad/index.js';
import { esCancelablePorCliente, textoEstado } from './dominio/estados.js';
import { DominioPedidoError } from './dominio/tipos.js';
import type {
  CambioEstado,
  EstadoPedido,
  NombreEventoPedido,
  Pedido,
  PedidoColaDto,
  PedidoDetalleDto,
  PedidoResumenDto,
  SobreEventoPedido,
} from './dominio/tipos.js';
import type { ConfirmarPedidoService } from './aplicacion/confirmar.service.js';
import type { EstadoPedidoService } from './aplicacion/estado.service.js';
import type { PublicadorTiempoReal } from './aplicacion/puertos.js';

export const PEDIDOS_DEPS = Symbol('PEDIDOS_DEPS');

export const CONTACTO_CAFETERIA_DEFAULT =
  'Acércate a la barra o escribe a hola@cafedetusojos.local para revisar tu pedido.';

export interface CampoError {
  readonly campo: string;
  readonly mensaje: string;
}

export class PedidosError extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    message: string,
    readonly extras?: Readonly<Record<string, unknown>>,
    readonly campos?: readonly CampoError[],
  ) {
    super(message);
    this.name = 'PedidosError';
  }
}

export interface PedidosDeps {
  confirmar: ConfirmarPedidoService;
  estado: EstadoPedidoService;
  tiempoReal: PublicadorTiempoReal;
  isEnabled: () => Promise<boolean>;
  maxConfirmacionesSimultaneas?: number;
  esperaSaturacionMs?: number;
  latidoSseMs?: number;
  contactoCafeteria?: string;
}

interface ErrorResponse {
  status(code: number): ErrorResponse;
  setHeader?(name: string, value: string): void;
  json(body: unknown): void;
}

@Catch(PedidosError, DominioPedidoError, AuthError)
export class PedidosErrorFilter implements ExceptionFilter {
  catch(error: PedidosError | DominioPedidoError | AuthError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<ErrorResponse>();

    if (error instanceof PedidosError) {
      const retryAfter = error.extras?.['retryAfter'];
      if (typeof retryAfter === 'number' && response.setHeader) {
        response.setHeader('Retry-After', String(retryAfter));
      }
      const extrasSinHeader = error.extras
        ? Object.fromEntries(Object.entries(error.extras).filter(([k]) => k !== 'retryAfter'))
        : undefined;
      const body: Record<string, unknown> = {
        error: error.codigo,
        codigo: error.codigo,
        mensaje: error.message,
        ...extrasSinHeader,
      };
      if (error.campos && error.campos.length > 0) body['campos'] = error.campos;
      response.status(error.status).json(body);
      return;
    }

    if (error instanceof DominioPedidoError) {
      const status = error.codigo === 'carrito_vacio' ? 422 : 409;
      response.status(status).json({
        error: error.codigo,
        codigo: error.codigo,
        mensaje: error.message,
        ...(error.detalle ?? {}),
      });
      return;
    }

    const body: Record<string, unknown> = {
      error: error.codigo,
      codigo: error.codigo,
      mensaje: error.message,
    };
    if (error.options?.campos && error.options.campos.length > 0) {
      body['campos'] = error.options.campos;
    }
    response.status(error.status).json(body);
  }
}

/** Las rutas de Pedidos devuelven 404 cuando el flag `pedidos-habilitado` está apagado. */
export async function requirePedidosEnabled(deps: PedidosDeps): Promise<void> {
  if (!(await deps.isEnabled())) throw new NotFoundException();
}

export function construirSobreEvento(
  eventName: NombreEventoPedido,
  aggregateId: string,
  payload: Readonly<Record<string, unknown>>,
  eventId: string = randomUUID(),
  timestamp = new Date().toISOString(),
): SobreEventoPedido {
  return {
    eventId,
    eventName,
    aggregateType: 'pedido',
    aggregateId,
    timestamp,
    version: 1,
    payload,
  };
}

export function aPedidoDetalle(
  pedido: Pedido,
  historial: readonly CambioEstado[],
): PedidoDetalleDto {
  return {
    id: pedido.id,
    numero: pedido.numero,
    codigoRetiro: pedido.codigoRetiro,
    estado: pedido.estado,
    estadoTexto: textoEstado(pedido.estado),
    version: pedido.version,
    lineas: pedido.lineas,
    subtotalCentavos: pedido.subtotalCentavos,
    descuentoCentavos: pedido.descuentoCentavos,
    totalCentavos: pedido.totalCentavos,
    moneda: pedido.moneda,
    cupon: pedido.cupon,
    creadoEn: pedido.creadoEn.toISOString(),
    cancelable: esCancelablePorCliente(pedido.estado),
    historial: historial.map((c) => ({
      hacia: c.hacia,
      ocurridoEn: c.ocurridoEn.toISOString(),
      motivo: c.motivo,
    })),
  };
}

export function aPedidoResumen(pedido: Pedido): PedidoResumenDto {
  return {
    id: pedido.id,
    numero: pedido.numero,
    estado: pedido.estado,
    estadoTexto: textoEstado(pedido.estado),
    totalCentavos: pedido.totalCentavos,
    creadoEn: pedido.creadoEn.toISOString(),
  };
}

export function aPedidoCola(pedido: Pedido): PedidoColaDto {
  return {
    id: pedido.id,
    numero: pedido.numero,
    estado: pedido.estado,
    estadoTexto: textoEstado(pedido.estado),
    version: pedido.version,
    pagadoEn: (pedido.pagadoEn ?? pedido.creadoEn).toISOString(),
    lineas: pedido.lineas.map((l) => ({ nombre: l.nombre, cantidad: l.cantidad })),
  };
}

export function traducirEstadoAClientes(
  estado: EstadoPedido,
): 'pendiente' | 'en_preparacion' | 'listo' | 'entregado' | 'cancelado' {
  if (estado === 'pendiente_pago' || estado === 'pagado') return 'pendiente';
  return estado;
}
