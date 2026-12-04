import { Injectable } from '@nestjs/common';
import type { PaymentMethodType } from '../../../../../../packages/contracts/src/index.js';
import {
  ReportsRepository,
  type OrderItemProjectionEntity,
} from '../repositories/reports.repository.js';

/**
 * Contrato público de eventos de dominio emitidos por Spec #6 (Pedidos) en `orders.outbox`
 * (`specs/006-pedidos/contracts/eventos.md`). Reportes consume únicamente este contrato
 * público sin leer tablas del esquema `orders` ni importar archivos internos de `pedidos`.
 */
export interface PedidoEventoItem {
  productId: string;
  productName?: string;
  quantity: number;
  unitPriceCents?: number;
  discountCents?: number;
}

export interface PedidoEventoSobre {
  eventId: string;
  eventName: string;
  aggregateType?: string;
  aggregateId?: string;
  timestamp?: string;
  version?: number;
  payload: Record<string, unknown>;
}

export interface ProjectionResult {
  applied: boolean;
  reason?: 'duplicate_event' | 'ignored_event' | 'invalid_payload';
}

const VALID_METHODS = new Set<PaymentMethodType>(['card', 'cash', 'transfer']);

function normalizeMethod(value: unknown): PaymentMethodType {
  if (typeof value === 'string' && VALID_METHODS.has(value as PaymentMethodType)) {
    return value as PaymentMethodType;
  }
  return 'card';
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function asNonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

function parseItems(
  orderId: string,
  rawItems: unknown,
  createdAt: string,
): OrderItemProjectionEntity[] {
  if (!Array.isArray(rawItems)) return [];
  const items: OrderItemProjectionEntity[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<PedidoEventoItem>;
    const productId = asNonEmptyString(item.productId);
    const quantity = asNonNegativeInt(item.quantity);
    if (!productId || quantity <= 0) continue;
    const unitPriceCents = asNonNegativeInt(item.unitPriceCents);
    const discountCents = asNonNegativeInt(item.discountCents);
    const grossCents = unitPriceCents * quantity;
    const totalCents = Math.max(0, grossCents - discountCents);
    items.push({
      orderId,
      productId,
      productName: asNonEmptyString(item.productName) ?? productId,
      quantity,
      unitPriceCents,
      totalCents,
      createdAt,
    });
  }
  return items;
}

@Injectable()
export class OrderProjectionService {
  private readonly processedEvents = new Set<string>();

  constructor(private readonly reportsRepo: ReportsRepository) {}

  async handleOrderEvent(envelope: PedidoEventoSobre): Promise<ProjectionResult> {
    const eventId = asNonEmptyString(envelope.eventId);
    if (!eventId) {
      return { applied: false, reason: 'invalid_payload' };
    }
    if (this.processedEvents.has(eventId)) {
      return { applied: false, reason: 'duplicate_event' };
    }

    const payload = envelope.payload ?? {};
    const orderId = asNonEmptyString(payload['orderId']) ?? asNonEmptyString(envelope.aggregateId);
    if (!orderId) {
      return { applied: false, reason: 'invalid_payload' };
    }

    switch (envelope.eventName) {
      case 'pedido.creado': {
        const customerId = asNonEmptyString(payload['customerId']) ?? 'anon';
        const createdAt =
          asNonEmptyString(payload['createdAt']) ??
          asNonEmptyString(envelope.timestamp) ??
          new Date().toISOString();
        await this.reportsRepo.saveOrderProjection({
          id: orderId,
          customerId,
          paymentMethod: normalizeMethod(payload['paymentMethod']),
          orderStatus: 'confirmed',
          totalCents: asNonNegativeInt(payload['totalCents']),
          discountCents: asNonNegativeInt(payload['discountCents']),
          promotionId: asNonEmptyString(payload['promotionId']),
          holidayName: asNonEmptyString(payload['holidayName']),
          createdAt,
          deliveredAt: null,
        });
        this.processedEvents.add(eventId);
        return { applied: true };
      }

      case 'pedido.pagado': {
        const method =
          typeof payload['paymentMethod'] === 'string' &&
          VALID_METHODS.has(payload['paymentMethod'] as PaymentMethodType)
            ? (payload['paymentMethod'] as PaymentMethodType)
            : undefined;
        await this.reportsRepo.updateOrderProjectionStatus(orderId, 'paid', method);
        this.processedEvents.add(eventId);
        return { applied: true };
      }

      case 'pedido.en_preparacion':
      case 'pedido.listo': {
        await this.reportsRepo.updateOrderProjectionStatus(orderId, 'in_progress');
        this.processedEvents.add(eventId);
        return { applied: true };
      }

      case 'pedido.entregado': {
        const deliveredAt =
          asNonEmptyString(payload['deliveredAt']) ??
          asNonEmptyString(envelope.timestamp) ??
          new Date().toISOString();
        const createdAt = asNonEmptyString(payload['createdAt']) ?? deliveredAt;
        const customerId = asNonEmptyString(payload['customerId']) ?? 'anon';

        await this.reportsRepo.saveOrderProjection({
          id: orderId,
          customerId,
          paymentMethod: normalizeMethod(payload['paymentMethod']),
          orderStatus: 'delivered',
          totalCents: asNonNegativeInt(payload['totalCents']),
          discountCents: asNonNegativeInt(payload['discountCents']),
          promotionId: asNonEmptyString(payload['promotionId']),
          holidayName: asNonEmptyString(payload['holidayName']),
          createdAt,
          deliveredAt,
        });

        const items = parseItems(orderId, payload['items'], deliveredAt);
        if (items.length > 0) {
          await this.reportsRepo.replaceOrderItemProjections(orderId, items);
        }

        this.processedEvents.add(eventId);
        return { applied: true };
      }

      case 'pedido.cancelado': {
        await this.reportsRepo.updateOrderProjectionStatus(orderId, 'cancelled');
        this.processedEvents.add(eventId);
        return { applied: true };
      }

      default:
        return { applied: false, reason: 'ignored_event' };
    }
  }
}
