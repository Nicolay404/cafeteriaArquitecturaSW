// Tipos y utilidades compartidas para las pantallas de Pagos (Spec #7).

export type MetodoPagoUi = 'card' | 'transfer' | 'cash';
export type EstadoPagoUi = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'refunded';

export interface TransferDetailsUi {
  readonly bankName: string;
  readonly accountType: string;
  readonly accountNumber: string;
  readonly accountHolder: string;
  readonly identification: string;
  readonly referenceCode: string;
}

export interface GatewaySessionUi {
  readonly sessionId: string;
  readonly redirectUrl: string;
}

export interface ReceiptUi {
  readonly id?: string;
  readonly receiptId?: string;
  readonly paymentId: string;
  readonly fileName: string;
  readonly originalName?: string;
  readonly mimeType?: string;
  readonly fileSizeBytes?: number;
  readonly status: 'pending_verification' | 'verified' | 'rejected';
  readonly rejectionReason?: string | null;
  readonly retentionUntil: string;
}

export interface PaymentIntentUi {
  readonly paymentId: string;
  readonly orderId: string;
  readonly customerId: string;
  readonly method: MetodoPagoUi;
  readonly status: EstadoPagoUi;
  readonly amountCents: number;
  readonly currency: string;
  readonly gatewaySession: GatewaySessionUi | null;
  readonly transferDetails: TransferDetailsUi | null;
  readonly createdAt: string;
}

export interface OperationalPaymentUi {
  readonly id: string;
  readonly orderId: string;
  readonly customerId: string;
  readonly method: MetodoPagoUi;
  readonly status: EstadoPagoUi;
  readonly amountCents: number;
  readonly currency: string;
  readonly externalReference: string | null;
  readonly failureReason: string | null;
  readonly createdAt: string;
  readonly receipt?: ReceiptUi | null;
}

export const ETIQUETA_METODO_PAGO: Readonly<Record<MetodoPagoUi, string>> = {
  card: 'Tarjeta de crédito o débito',
  transfer: 'Transferencia bancaria',
  cash: 'Efectivo en mostrador',
};

export const ETIQUETA_ESTADO_PAGO: Readonly<Record<EstadoPagoUi, string>> = {
  pending: 'Pendiente',
  approved: 'Aprobado',
  rejected: 'Rechazado',
  cancelled: 'Cancelado',
  refunded: 'Reembolsado',
};

export function tonoEstadoPago(estado: EstadoPagoUi): 'ok' | 'warning' | 'error' {
  if (estado === 'approved') return 'ok';
  if (estado === 'rejected' || estado === 'cancelled') return 'error';
  return 'warning';
}

export function formatearCentavosUsd(centavos: number): string {
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
  }).format(centavos / 100);
}

/** Convierte una cadena de dólares (ej. "12.50" o "12,5") a centavos enteros sin coma flotante. */
export function parsearDolaresACentavos(raw: string): number | null {
  const limpio = raw.trim().replace(',', '.');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(limpio);
  if (!match) return null;
  const dolares = Number(match[1]);
  const centavosStr = (match[2] ?? '').padEnd(2, '0');
  const centavos = Number(centavosStr);
  if (!Number.isSafeInteger(dolares) || !Number.isSafeInteger(centavos)) return null;
  return dolares * 100 + centavos;
}

export const FORMATOS_COMPROBANTE_PERMITIDOS = [
  'image/jpeg',
  'image/png',
  'application/pdf',
] as const;

export const MAX_BYTES_COMPROBANTE = 5 * 1024 * 1024;
