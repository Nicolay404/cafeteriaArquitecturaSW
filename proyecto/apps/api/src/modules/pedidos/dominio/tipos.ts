// Tipos puros del dominio de Pedidos (Spec #6 — specs/006-pedidos/data-model.md).
// Dinero siempre en centavos enteros (USD); fechas en UTC; sin PII.

export const ESTADOS_PEDIDO = [
  'pendiente_pago',
  'pagado',
  'en_preparacion',
  'listo',
  'entregado',
  'cancelado',
] as const;

export type EstadoPedido = (typeof ESTADOS_PEDIDO)[number];

export type MotivoSistema = 'pago' | 'caducidad' | 'pago_tardio';

export type Actor =
  | { readonly tipo: 'cliente'; readonly cuentaId: string }
  | { readonly tipo: 'personal'; readonly cuentaId: string }
  | { readonly tipo: 'sistema'; readonly motivo: MotivoSistema };

export interface PromocionEnLinea {
  readonly id: string;
  readonly nombre: string;
  readonly descuentoCentavos: number;
}

/** Copia inmutable de una línea comprada (FR-001, SC-005). */
export interface LineaPedido {
  readonly productoId: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly cantidad: number;
  readonly precioUnitarioCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly menuVersion: number;
  readonly promociones: readonly PromocionEnLinea[];
}

export interface CambioEstado {
  readonly id?: number;
  readonly desde: EstadoPedido | null;
  readonly hacia: EstadoPedido;
  readonly autorTipo: 'cliente' | 'personal' | 'sistema';
  readonly autorId: string | null;
  readonly motivo: string | null;
  readonly ocurridoEn: Date;
}

export interface Pedido {
  readonly id: string;
  readonly numero: string;
  readonly codigoRetiro: string;
  readonly cuentaId: string | null;
  readonly estado: EstadoPedido;
  readonly version: number;
  readonly subtotalCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly moneda: 'USD';
  readonly cupon: string | null;
  readonly formaPago: string | null;
  readonly pagoId: string | null;
  readonly motivoCancelacion: string | null;
  readonly anonimizarAlTerminar: boolean;
  readonly creadoEn: Date;
  readonly actualizadoEn: Date;
  readonly pagadoEn: Date | null;
  readonly anonimizadoEn: Date | null;
  readonly lineas: readonly LineaPedido[];
}

export type EstadoIdempotencia = 'en_curso' | 'completada' | 'fallida';

export interface RegistroIdempotencia {
  readonly cuentaId: string;
  readonly clave: string;
  readonly pedidoId: string;
  readonly huella: string;
  readonly estado: EstadoIdempotencia;
  readonly respuesta: Record<string, unknown> | null;
  readonly creadoEn: Date;
}

export type NombreEventoPedido =
  | 'pedido.creado'
  | 'pedido.pagado'
  | 'pedido.en_preparacion'
  | 'pedido.listo'
  | 'pedido.entregado'
  | 'pedido.cancelado'
  | 'pedido.pago_inconsistente';

export interface SobreEventoPedido {
  readonly eventId: string;
  readonly eventName: NombreEventoPedido;
  readonly aggregateType: 'pedido';
  readonly aggregateId: string;
  readonly timestamp: string;
  readonly version: 1;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface PedidoDetalleDto {
  readonly id: string;
  readonly numero: string;
  readonly codigoRetiro: string;
  readonly estado: EstadoPedido;
  readonly estadoTexto: string;
  readonly version: number;
  readonly lineas: readonly LineaPedido[];
  readonly subtotalCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly moneda: 'USD';
  readonly cupon: string | null;
  readonly creadoEn: string;
  readonly cancelable: boolean;
  readonly historial: readonly {
    readonly hacia: EstadoPedido;
    readonly ocurridoEn: string;
    readonly motivo: string | null;
  }[];
}

export interface PedidoResumenDto {
  readonly id: string;
  readonly numero: string;
  readonly estado: EstadoPedido;
  readonly estadoTexto: string;
  readonly totalCentavos: number;
  readonly creadoEn: string;
}

/** Vista de la cola del personal: nunca incluye `codigoRetiro` (el cliente lo presenta). */
export interface PedidoColaDto {
  readonly id: string;
  readonly numero: string;
  readonly estado: EstadoPedido;
  readonly estadoTexto: string;
  readonly version: number;
  readonly pagadoEn: string;
  readonly lineas: readonly { readonly nombre: string; readonly cantidad: number }[];
}

export class DominioPedidoError extends Error {
  constructor(
    readonly codigo: string,
    message: string,
    readonly detalle?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'DominioPedidoError';
  }
}
