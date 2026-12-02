// Tipos y utilidades compartidas para las pantallas de Pedidos (Spec #6).

export type EstadoPedidoUi =
  'pendiente_pago' | 'pagado' | 'en_preparacion' | 'listo' | 'entregado' | 'cancelado';

export interface LineaPedidoUi {
  readonly productoId: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly cantidad: number;
  readonly precioUnitarioCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly menuVersion: number;
  readonly promociones: readonly {
    readonly id: string;
    readonly nombre: string;
    readonly descuentoCentavos: number;
  }[];
}

export interface PedidoDetalleUi {
  readonly id: string;
  readonly numero: string;
  readonly codigoRetiro: string;
  readonly estado: EstadoPedidoUi;
  readonly estadoTexto: string;
  readonly version: number;
  readonly lineas: readonly LineaPedidoUi[];
  readonly subtotalCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly moneda: 'USD';
  readonly cupon: string | null;
  readonly creadoEn: string;
  readonly cancelable: boolean;
  readonly historial: readonly {
    readonly hacia: EstadoPedidoUi;
    readonly ocurridoEn: string;
    readonly motivo: string | null;
  }[];
}

export interface PedidoColaUi {
  readonly id: string;
  readonly numero: string;
  readonly estado: EstadoPedidoUi;
  readonly estadoTexto: string;
  readonly version: number;
  readonly pagadoEn: string;
  readonly lineas: readonly { readonly nombre: string; readonly cantidad: number }[];
}

export const PASOS_SEGUIMIENTO: ReadonlyArray<{
  readonly estado: EstadoPedidoUi;
  readonly etiqueta: string;
}> = [
  { estado: 'pendiente_pago', etiqueta: 'Pendiente de pago' },
  { estado: 'pagado', etiqueta: 'Pagado' },
  { estado: 'en_preparacion', etiqueta: 'En preparación' },
  { estado: 'listo', etiqueta: 'Listo para retirar' },
  { estado: 'entregado', etiqueta: 'Entregado' },
];

export function formatearMonedaUsd(centavos: number): string {
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
  }).format(centavos / 100);
}

export function formatearHoraLocal(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(fecha);
}

export function tonoBadgeEstado(estado: EstadoPedidoUi): 'ok' | 'warning' | 'error' {
  if (estado === 'entregado' || estado === 'listo') return 'ok';
  if (estado === 'cancelado') return 'error';
  return 'warning';
}
