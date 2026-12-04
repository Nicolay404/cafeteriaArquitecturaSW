import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  BadRequestException,
  ForbiddenException,
  Module,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
  type INestApplication,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  PaymentsService,
  InvalidSignatureError,
  DuplicatePaymentError,
  CashLimitExceededError,
  PaymentNotFoundError,
} from './services/payments.service.js';
import {
  CashPaymentService,
  InsufficientAmountReceivedError,
  InvalidPaymentStateError,
} from './services/cash-payment.service.js';
import {
  TransferService,
  UnsupportedMediaTypeError,
  PayloadTooLargeError,
  ReceiptNotFoundError,
} from './services/transfer.service.js';
import {
  RefundService,
  InvalidRefundAmountError,
  PaymentNotRefundableError,
} from './services/refund.service.js';
import { MockPaymentGatewayAdapter } from './services/gateway/mock-gateway.adapter.js';
import { CircuitBreaker, CircuitBreakerOpenError } from './services/gateway/circuit-breaker.js';
import { PaymentsController } from './controllers/payments.controller.js';
import { WebhookController } from './controllers/webhook.controller.js';
import {
  PaymentRepository,
  type DbClient,
  type PaymentEntity,
  type TransferReceiptEntity,
  type RefundEntity,
} from './repositories/payment.repository.js';
import { OutboxRepository } from './repositories/outbox.repository.js';
import { PagosModule } from './pagos.module.js';
import { readPaymentsConfig } from './config.js';
import {
  buildIdentidadModule,
  type GuardedRequest,
  type IdentidadDeps,
  type SecurityEvents,
} from '../identidad/index.js';

const makeReq = (
  rol: 'cliente' | 'personal' | 'admin',
  cuentaId: string,
  mfaVerificado = true,
  csrf = `csrf-${cuentaId}`,
): GuardedRequest => ({
  method: 'POST',
  headers: {},
  sesion: {
    cuentaId,
    rol,
    mfaVerificado,
    csrf,
    creadaEn: Date.now(),
    autenticadoEn: Date.now(),
  },
});

const anonReq = (): GuardedRequest => ({ method: 'POST', headers: {} });

type MockAsyncFn = jest.Mock<(...args: unknown[]) => Promise<unknown>>;
const mockFn = (): MockAsyncFn => jest.fn<(...args: unknown[]) => Promise<unknown>>();

describe('Módulo Pagos - Spec #7 (Comprehensive Unit Tests)', () => {
  let mockPaymentRepo: { [K in keyof PaymentRepository]: MockAsyncFn };
  let mockOutboxRepo: { [K in keyof OutboxRepository]: MockAsyncFn };
  let gateway: MockPaymentGatewayAdapter;
  let paymentsService: PaymentsService;
  let cashService: CashPaymentService;
  let transferService: TransferService;
  let refundService: RefundService;
  let paymentsController: PaymentsController;
  let webhookController: WebhookController;
  const webhookSecret = 'test_webhook_secret_12345';

  beforeEach(() => {
    mockPaymentRepo = {
      getIdempotencyKey: mockFn().mockResolvedValue(null),
      saveIdempotencyKey: mockFn().mockResolvedValue(undefined),
      findPaymentById: mockFn().mockResolvedValue(null),
      findPaymentByOrderId: mockFn().mockResolvedValue(null),
      createPayment: mockFn().mockImplementation((...args: unknown[]) => {
        const data = args[0] as {
          orderId: string;
          customerId: string;
          method: 'card' | 'cash' | 'transfer';
          amountCents: number;
          idempotencyKey?: string;
        };
        return Promise.resolve({
          id: 'pay-uuid-1',
          orderId: data.orderId,
          customerId: data.customerId,
          method: data.method,
          status: 'pending',
          amountCents: data.amountCents,
          currency: 'USD',
          externalReference: null,
          idempotencyKey: data.idempotencyKey ?? null,
          failureReason: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as PaymentEntity);
      }),
      updatePaymentStatus: mockFn().mockImplementation((...args: unknown[]) => {
        const id = args[0] as string;
        const next = args[2] as 'pending' | 'approved' | 'rejected' | 'refunded';
        const opts = args[3] as { externalReference?: string; failureReason?: string } | undefined;
        return Promise.resolve({
          id,
          orderId: 'order-uuid-1',
          customerId: 'cust-uuid-1',
          method: 'transfer',
          status: next,
          amountCents: 2000,
          currency: 'USD',
          externalReference: opts?.externalReference ?? null,
          idempotencyKey: null,
          failureReason: opts?.failureReason ?? null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as PaymentEntity);
      }),
      countPendingCashOrdersByCustomer: mockFn().mockResolvedValue(0),
      saveTransferReceipt: mockFn().mockImplementation((...args: unknown[]) => {
        const data = args[0] as {
          paymentId: string;
          fileName: string;
          originalName: string;
          mimeType: string;
          fileSizeBytes: number;
        };
        return Promise.resolve({
          id: 'rec-uuid-1',
          paymentId: data.paymentId,
          fileName: data.fileName,
          originalName: data.originalName,
          mimeType: data.mimeType,
          fileSizeBytes: data.fileSizeBytes,
          status: 'pending_verification',
          verifiedBy: null,
          rejectionReason: null,
          verifiedAt: null,
          createdAt: new Date().toISOString(),
          retentionUntil: new Date(Date.now() + 90 * 24 * 3600 * 1000).toISOString(),
        } as TransferReceiptEntity);
      }),
      findTransferReceiptByPaymentId: mockFn().mockResolvedValue(null),
      updateTransferReceiptStatus: mockFn().mockResolvedValue(undefined),
      createRefund: mockFn().mockImplementation((...args: unknown[]) => {
        const data = args[0] as {
          paymentId: string;
          amountCents: number;
          status: 'pending' | 'completed' | 'failed';
          method: 'card_gateway' | 'manual_transfer' | 'cash_desk';
          externalRefundId?: string;
          reason: string;
          requestedBy: string;
        };
        return Promise.resolve({
          id: 'ref-uuid-1',
          paymentId: data.paymentId,
          amountCents: data.amountCents,
          status: data.status,
          method: data.method,
          externalRefundId: data.externalRefundId ?? null,
          reason: data.reason,
          requestedBy: data.requestedBy,
          createdAt: new Date().toISOString(),
          completedAt: data.status === 'completed' ? new Date().toISOString() : null,
        } as RefundEntity);
      }),
      recordAuditLog: mockFn().mockResolvedValue(undefined),
    } as unknown as { [K in keyof PaymentRepository]: MockAsyncFn };

    mockOutboxRepo = {
      saveEvent: mockFn().mockResolvedValue('outbox-uuid-1'),
      fetchPendingEvents: mockFn().mockResolvedValue([]),
      markEventPublished: mockFn().mockResolvedValue(undefined),
      markEventFailed: mockFn().mockResolvedValue(undefined),
    } as unknown as { [K in keyof OutboxRepository]: MockAsyncFn };

    gateway = new MockPaymentGatewayAdapter();
    const config = { gatewayProvider: 'mock' as const, webhookSecret, maxPendingCashOrders: 2 };

    paymentsService = new PaymentsService(
      mockPaymentRepo as unknown as PaymentRepository,
      mockOutboxRepo as unknown as OutboxRepository,
      gateway,
      config,
      new CircuitBreaker({ callTimeoutMs: 1000 }),
    );

    cashService = new CashPaymentService(
      mockPaymentRepo as unknown as PaymentRepository,
      mockOutboxRepo as unknown as OutboxRepository,
      config,
    );

    transferService = new TransferService(
      mockPaymentRepo as unknown as PaymentRepository,
      mockOutboxRepo as unknown as OutboxRepository,
    );

    refundService = new RefundService(
      mockPaymentRepo as unknown as PaymentRepository,
      mockOutboxRepo as unknown as OutboxRepository,
      gateway,
    );

    paymentsController = new PaymentsController(
      paymentsService,
      cashService,
      transferService,
      refundService,
    );

    webhookController = new WebhookController(paymentsService);
  });

  describe('US1: Tarjeta de crédito', () => {
    it('crea intención de pago y retorna sesión de pasarela', async () => {
      const result = await paymentsService.createPaymentIntent({
        orderId: 'order-1',
        customerId: 'cust-1',
        method: 'card',
        amountCents: 1500,
        currency: 'USD',
        idempotencyKey: 'idem-1',
      });

      expect(result.status).toBe('pending');
      expect(result.gatewaySession?.redirectUrl).toContain('gateway-sandbox');
      expect(mockPaymentRepo.saveIdempotencyKey).toHaveBeenCalledTimes(1);
    });

    it('procesa webhook firmado y emite outbox pago.confirmado', async () => {
      const payload = {
        eventId: 'evt-1',
        eventType: 'payment.succeeded' as const,
        transactionId: 'tx-1',
        orderReference: 'order-1',
        amountCents: 1500,
        currency: 'USD',
        signature: '',
        timestamp: new Date().toISOString(),
      };
      const raw = JSON.stringify(payload);
      const signature = gateway.generateSignature(raw, webhookSecret);

      mockPaymentRepo.findPaymentByOrderId.mockResolvedValueOnce({
        id: 'pay-uuid-1',
        orderId: 'order-1',
        customerId: 'cust-1',
        status: 'pending',
        amountCents: 1500,
      });

      mockPaymentRepo.updatePaymentStatus.mockResolvedValueOnce({
        id: 'pay-uuid-1',
        orderId: 'order-1',
        customerId: 'cust-1',
        method: 'card',
        status: 'approved',
        amountCents: 1500,
        currency: 'USD',
      });

      const res = await paymentsService.handleGatewayWebhook(raw, signature, payload);
      expect(res.received).toBe(true);
      expect(res.status).toBe('approved');
      expect(mockOutboxRepo.saveEvent).toHaveBeenCalledWith(
        'pago.confirmado',
        'pay-uuid-1',
        expect.objectContaining({ method: 'card', amountCents: 1500 }),
      );
    });

    it('procesa webhook de rechazo de pago', async () => {
      const payload = {
        eventId: 'evt-fail',
        eventType: 'payment.failed' as const,
        transactionId: 'tx-fail',
        orderReference: 'order-1',
        amountCents: 1500,
        currency: 'USD',
        signature: '',
        timestamp: new Date().toISOString(),
      };
      const raw = JSON.stringify(payload);
      const signature = gateway.generateSignature(raw, webhookSecret);

      mockPaymentRepo.findPaymentByOrderId.mockResolvedValueOnce({
        id: 'pay-uuid-1',
        orderId: 'order-1',
        customerId: 'cust-1',
        status: 'pending',
        amountCents: 1500,
      });

      mockPaymentRepo.updatePaymentStatus.mockResolvedValueOnce({
        id: 'pay-uuid-1',
        orderId: 'order-1',
        customerId: 'cust-1',
        method: 'card',
        status: 'rejected',
        amountCents: 1500,
        currency: 'USD',
      });

      const res = await paymentsService.handleGatewayWebhook(raw, signature, payload);
      expect(res.received).toBe(true);
      expect(res.status).toBe('rejected');
      expect(mockOutboxRepo.saveEvent).toHaveBeenCalledWith(
        'pago.rechazado',
        'pay-uuid-1',
        expect.objectContaining({ method: 'card' }),
      );
    });

    it('es idempotente ante webhook repetido', async () => {
      const payload = {
        eventId: 'evt-dup',
        eventType: 'payment.succeeded' as const,
        transactionId: 'tx-dup',
        orderReference: 'order-1',
        amountCents: 1500,
        currency: 'USD',
      };
      const raw = JSON.stringify(payload);
      const signature = gateway.generateSignature(raw, webhookSecret);

      mockPaymentRepo.getIdempotencyKey.mockResolvedValueOnce({
        key: 'evt-dup',
        responseBody: { received: true, status: 'approved' },
      });

      const res = await paymentsService.handleGatewayWebhook(raw, signature, payload);
      expect(res.received).toBe(true);
      expect(mockPaymentRepo.updatePaymentStatus).not.toHaveBeenCalled();
    });

    it('rechaza webhook no firmado', async () => {
      await expect(paymentsService.handleGatewayWebhook('{}', 'bad_sig', {})).rejects.toThrow(
        InvalidSignatureError,
      );
    });

    it('lanza PaymentNotFoundError si el pedido referenciado en webhook no existe', async () => {
      const payload = {
        eventId: 'evt-404',
        eventType: 'payment.succeeded' as const,
        transactionId: 'tx-404',
        orderReference: 'non-existent-order',
        amountCents: 1000,
        currency: 'USD',
      };
      const raw = JSON.stringify(payload);
      const signature = gateway.generateSignature(raw, webhookSecret);

      mockPaymentRepo.findPaymentByOrderId.mockResolvedValueOnce(null);

      await expect(paymentsService.handleGatewayWebhook(raw, signature, payload)).rejects.toThrow(
        PaymentNotFoundError,
      );
    });

    it('webhook recibido para un pago que ya estaba approved retorna status approved idempotentemente', async () => {
      const payload = {
        eventId: 'evt-already-approved',
        eventType: 'payment.succeeded' as const,
        transactionId: 'tx-2',
        orderReference: 'order-already-approved',
        amountCents: 1500,
        currency: 'USD',
      };
      const raw = JSON.stringify(payload);
      const signature = gateway.generateSignature(raw, webhookSecret);

      mockPaymentRepo.findPaymentByOrderId.mockResolvedValueOnce({
        id: 'pay-approved-already',
        status: 'approved',
      });

      const res = await paymentsService.handleGatewayWebhook(raw, signature, payload);
      expect(res.received).toBe(true);
      expect(res.status).toBe('approved');
      expect(mockPaymentRepo.updatePaymentStatus).not.toHaveBeenCalled();
    });
  });

  describe('US2: Efectivo', () => {
    it('registra cobro en mostrador y calcula cambio con exactitud', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-cash',
        orderId: 'order-cash',
        customerId: 'cust-1',
        method: 'cash',
        status: 'pending',
        amountCents: 750,
      });

      const res = await cashService.collectCash('pay-cash', {
        amountReceivedCents: 1000,
        staffUserId: 'staff-1',
      });

      expect(res.status).toBe('approved');
      expect(res.changeCents).toBe(250);
      expect(mockOutboxRepo.saveEvent).toHaveBeenCalledWith(
        'pago.confirmado',
        'pay-cash',
        expect.objectContaining({ method: 'cash', changeCents: 250 }),
      );
    });

    it('rechaza monto recibido insuficiente', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-cash',
        method: 'cash',
        status: 'pending',
        amountCents: 1000,
      });

      await expect(
        cashService.collectCash('pay-cash', {
          amountReceivedCents: 900,
          staffUserId: 'staff-1',
        }),
      ).rejects.toThrow(InsufficientAmountReceivedError);
    });

    it('rechaza cobrar un pedido que no es efectivo o no está pendiente', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-card',
        method: 'card',
        status: 'pending',
      });

      await expect(
        cashService.collectCash('pay-card', {
          amountReceivedCents: 1000,
          staffUserId: 'staff-1',
        }),
      ).rejects.toThrow('El método de pago de este pedido no es efectivo');

      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-approved',
        method: 'cash',
        status: 'approved',
      });

      await expect(
        cashService.collectCash('pay-approved', {
          amountReceivedCents: 1000,
          staffUserId: 'staff-1',
        }),
      ).rejects.toThrow(InvalidPaymentStateError);
    });

    it('valida límite de pedidos en efectivo pendientes por cliente', async () => {
      mockPaymentRepo.countPendingCashOrdersByCustomer.mockResolvedValueOnce(2);

      await expect(cashService.validateCanPayCash('cust-1')).rejects.toThrow(
        CashLimitExceededError,
      );
    });
  });

  describe('US3: Transferencia', () => {
    it('sube comprobante con retención LOPDP de 90 días', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-trf',
        method: 'transfer',
        customerId: 'cust-1',
      });

      const res = await transferService.uploadReceipt('pay-trf', {
        fileName: 'rec.png',
        originalName: 'rec.png',
        mimeType: 'image/png',
        fileSizeBytes: 1000,
      });

      expect(res.status).toBe('pending_verification');
      expect(res.retentionUntil).toBeDefined();
    });

    it('rechaza archivos mayores a 5 MB o tipo MIME no permitido', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValue({
        id: 'pay-trf',
        method: 'transfer',
      });

      await expect(
        transferService.uploadReceipt('pay-trf', {
          fileName: 'rec.exe',
          originalName: 'rec.exe',
          mimeType: 'application/x-msdownload',
          fileSizeBytes: 100,
        }),
      ).rejects.toThrow(UnsupportedMediaTypeError);

      await expect(
        transferService.uploadReceipt('pay-trf', {
          fileName: 'rec.pdf',
          originalName: 'rec.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 6 * 1024 * 1024,
        }),
      ).rejects.toThrow(PayloadTooLargeError);
    });

    it('personal aprueba transferencia', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-trf',
        orderId: 'order-trf',
        customerId: 'cust-1',
        method: 'transfer',
        status: 'pending',
        amountCents: 2000,
      });
      mockPaymentRepo.findTransferReceiptByPaymentId.mockResolvedValueOnce({
        id: 'rec-1',
      });

      const res = await transferService.verifyTransfer('pay-trf', {
        action: 'approve',
        staffUserId: 'staff-1',
      });

      expect(res.status).toBe('approved');
      expect(mockOutboxRepo.saveEvent).toHaveBeenCalledWith(
        'pago.confirmado',
        'pay-trf',
        expect.objectContaining({ method: 'transfer', amountCents: 2000 }),
      );
    });

    it('personal rechaza transferencia con motivo', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-trf',
        orderId: 'order-trf',
        customerId: 'cust-1',
        method: 'transfer',
        status: 'pending',
        amountCents: 2000,
      });
      mockPaymentRepo.findTransferReceiptByPaymentId.mockResolvedValueOnce({
        id: 'rec-1',
      });

      const res = await transferService.verifyTransfer('pay-trf', {
        action: 'reject',
        staffUserId: 'staff-1',
        rejectionReason: 'Comprobante ilegible',
      });

      expect(res.status).toBe('rejected');
      expect(mockOutboxRepo.saveEvent).toHaveBeenCalledWith(
        'pago.rechazado',
        'pay-trf',
        expect.objectContaining({ reason: 'Comprobante ilegible' }),
      );
    });
  });

  describe('US4: Reembolsos', () => {
    it('reembolsa pago de tarjeta de forma automática e idempotente', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-card',
        orderId: 'order-1',
        method: 'card',
        status: 'approved',
        amountCents: 1500,
        externalReference: 'tx-1',
      });

      const res = await refundService.requestRefund('pay-card', {
        amountCents: 1500,
        reason: 'Cancelado',
        requestedBy: 'admin-1',
        idempotencyKey: 'idem-ref-1',
      });

      expect(res.status).toBe('completed');
      expect(res.method).toBe('card_gateway');
      expect(mockOutboxRepo.saveEvent).toHaveBeenCalledWith(
        'pago.reembolsado',
        'pay-card',
        expect.objectContaining({ amountCents: 1500 }),
      );
    });

    it('reembolso de transferencia queda en estado pending para tesorería', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-trf',
        orderId: 'order-2',
        method: 'transfer',
        status: 'approved',
        amountCents: 2500,
      });

      const res = await refundService.requestRefund('pay-trf', {
        amountCents: 2500,
        reason: 'Cancelado',
        requestedBy: 'admin-1',
        idempotencyKey: 'idem-ref-2',
      });

      expect(res.status).toBe('pending');
      expect(res.method).toBe('manual_transfer');
    });

    it('reembolsa pago en efectivo en mostrador', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-cash',
        orderId: 'order-3',
        method: 'cash',
        status: 'approved',
        amountCents: 1200,
      });

      const res = await refundService.requestRefund('pay-cash', {
        amountCents: 1200,
        reason: 'Cancelación en mostrador',
        requestedBy: 'staff-1',
        idempotencyKey: 'idem-ref-cash',
      });

      expect(res.status).toBe('completed');
      expect(res.method).toBe('cash_desk');
    });

    it('rechaza reembolsar si el estado no es approved o monto es inválido', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-pend',
        status: 'pending',
        amountCents: 1000,
      });

      await expect(
        refundService.requestRefund('pay-pend', {
          amountCents: 1000,
          reason: 'Error',
          requestedBy: 'admin-1',
          idempotencyKey: 'idem-fail',
        }),
      ).rejects.toThrow(PaymentNotRefundableError);

      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-app',
        status: 'approved',
        amountCents: 1000,
      });

      await expect(
        refundService.requestRefund('pay-app', {
          amountCents: 2000,
          reason: 'Error',
          requestedBy: 'admin-1',
          idempotencyKey: 'idem-fail-2',
        }),
      ).rejects.toThrow(InvalidRefundAmountError);
    });
  });

  describe('CircuitBreaker', () => {
    it('abre el circuito tras umbral de fallos y recupera en HALF_OPEN', async () => {
      const cb = new CircuitBreaker({
        failureThreshold: 2,
        resetTimeoutMs: 50,
        callTimeoutMs: 100,
      });
      let shouldFail = true;

      const op = () => (shouldFail ? Promise.reject(new Error('fail')) : Promise.resolve('ok'));

      await expect(cb.execute(op)).rejects.toThrow('fail');
      await expect(cb.execute(op)).rejects.toThrow('fail');
      expect(cb.getState()).toBe('OPEN');

      await expect(cb.execute(op)).rejects.toThrow(CircuitBreakerOpenError);

      // Esperar resetTimeoutMs
      await new Promise((r) => setTimeout(r, 60));
      expect(cb.getState()).toBe('HALF_OPEN');

      shouldFail = false;
      const res = await cb.execute(op);
      expect(res).toBe('ok');
      expect(cb.getState()).toBe('CLOSED');
    });
  });

  describe('PaymentRepository & OutboxRepository con DbClient mock', () => {
    it('PaymentRepository ejecuta todas las operaciones SQL', async () => {
      const fakeRow = {
        id: 'pay-1',
        orderId: 'order-1',
        customerId: 'cust-1',
        method: 'card',
        status: 'pending',
        amountCents: 1000,
        currency: 'USD',
        externalReference: null,
        idempotencyKey: 'key-1',
        failureReason: null,
        createdAt: '2026-11-18',
        updatedAt: '2026-11-18',
        count: 1,
      };
      const mockDb: DbClient = {
        query: mockFn().mockResolvedValue({
          rows: [fakeRow],
          rowCount: 1,
        }) as unknown as DbClient['query'],
      };

      const repo = new PaymentRepository(mockDb);

      await repo.createPayment({
        orderId: 'order-1',
        customerId: 'cust-1',
        method: 'card',
        amountCents: 1000,
      });
      await repo.findPaymentById('pay-1');
      await repo.findPaymentByOrderId('order-1');
      await repo.updatePaymentStatus('pay-1', 'pending', 'approved', {
        externalReference: 'ref-1',
      });
      await repo.countPendingCashOrdersByCustomer('cust-1');
      await repo.saveIdempotencyKey({
        key: 'k-1',
        action: 'test',
        responseStatus: 200,
        responseBody: {},
      });
      await repo.getIdempotencyKey('k-1');
      await repo.saveTransferReceipt({
        paymentId: 'pay-1',
        fileName: 'file.png',
        originalName: 'file.png',
        mimeType: 'image/png',
        fileSizeBytes: 100,
      });
      await repo.findTransferReceiptByPaymentId('pay-1');
      await repo.updateTransferReceiptStatus('rec-1', 'verified', 'staff-1');
      await repo.createRefund({
        paymentId: 'pay-1',
        amountCents: 1000,
        method: 'card_gateway',
        reason: 'test',
        requestedBy: 'admin-1',
      });
      await repo.recordAuditLog({
        paymentId: 'pay-1',
        action: 'test',
        actorId: 'admin-1',
        actorRole: 'admin',
      });

      expect(mockDb.query).toHaveBeenCalledTimes(12);
    });

    it('OutboxRepository guarda y actualiza eventos', async () => {
      const mockDb: DbClient = {
        query: mockFn().mockResolvedValue({
          rows: [{ id: 'evt-1', eventName: 'pago.confirmado', status: 'pending' }],
          rowCount: 1,
        }) as unknown as DbClient['query'],
      };

      const repo = new OutboxRepository(mockDb);
      const id = await repo.saveEvent('pago.confirmado', 'agg-1', { foo: 'bar' });
      expect(id).toBe('evt-1');

      const events = await repo.fetchPendingEvents();
      expect(events).toHaveLength(1);

      await repo.markEventPublished('evt-1');
      await repo.markEventFailed('evt-1');
      expect(mockDb.query).toHaveBeenCalledTimes(4);
    });
  });

  describe('Controladores HTTP y PagosModule', () => {
    it('PaymentsController maneja creación de intención y 422 en exceso de efectivo', async () => {
      mockPaymentRepo.createPayment.mockResolvedValueOnce({
        id: 'pay-ctrl-1',
        orderId: 'order-1',
        customerId: 'cust-1',
        method: 'card',
        status: 'pending',
        amountCents: 1000,
        currency: 'USD',
        createdAt: new Date().toISOString(),
      });

      const res = await paymentsController.createIntent(
        'idem-ctrl',
        {
          orderId: 'order-1',
          method: 'card',
          amountCents: 1000,
          currency: 'USD',
        },
        makeReq('cliente', 'cust-1'),
      );
      expect(res.paymentId).toBe('pay-ctrl-1');

      mockPaymentRepo.countPendingCashOrdersByCustomer.mockResolvedValueOnce(5);
      await expect(
        paymentsController.createIntent(
          'idem-ctrl-2',
          {
            orderId: 'order-2',
            customerId: 'cust-1',
            method: 'cash',
            amountCents: 1000,
            currency: 'USD',
          },
          makeReq('cliente', 'cust-1'),
        ),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('PaymentsController exige sesión y aísla pagos por propietario y rol', async () => {
      // Sin sesión -> 401
      await expect(
        paymentsController.createIntent(
          'idem-anon',
          { orderId: 'o1', method: 'cash', amountCents: 500, currency: 'USD' },
          anonReq(),
        ),
      ).rejects.toThrow(UnauthorizedException);
      await expect(paymentsController.getPayment('pay-1', anonReq())).rejects.toThrow(
        UnauthorizedException,
      );

      // Cliente intentando crear pago para otro cliente -> 403
      await expect(
        paymentsController.createIntent(
          'idem-other',
          {
            orderId: 'o1',
            customerId: 'cust-otro',
            method: 'cash',
            amountCents: 500,
            currency: 'USD',
          },
          makeReq('cliente', 'cust-1'),
        ),
      ).rejects.toThrow(ForbiddenException);

      // Cliente intentando ver pago de otro cliente -> 403
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-ajeno',
        customerId: 'cust-otro',
        method: 'card',
        status: 'pending',
      });
      await expect(
        paymentsController.getPayment('pay-ajeno', makeReq('cliente', 'cust-1')),
      ).rejects.toThrow(ForbiddenException);

      // Cliente intentando subir comprobante a pago ajeno -> 403 y pago inexistente -> 404
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-ajeno',
        customerId: 'cust-otro',
        method: 'transfer',
      });
      await expect(
        paymentsController.uploadReceipt(
          'pay-ajeno',
          { fileName: 'a.png', originalName: 'a.png', mimeType: 'image/png', fileSizeBytes: 100 },
          makeReq('cliente', 'cust-1'),
        ),
      ).rejects.toThrow(ForbiddenException);

      mockPaymentRepo.findPaymentById.mockResolvedValueOnce(null);
      await expect(
        paymentsController.uploadReceipt(
          'pay-404',
          { fileName: 'a.png', originalName: 'a.png', mimeType: 'image/png', fileSizeBytes: 100 },
          makeReq('cliente', 'cust-1'),
        ),
      ).rejects.toThrow(NotFoundException);

      // Cliente intentando cobrar efectivo, verificar transferencia o reembolsar -> 403
      await expect(
        paymentsController.collectCash(
          'pay-1',
          { amountReceivedCents: 1000 },
          makeReq('cliente', 'cust-1'),
        ),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        paymentsController.verifyTransfer(
          'pay-1',
          { action: 'approve' },
          makeReq('cliente', 'cust-1'),
        ),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        paymentsController.requestRefund(
          'pay-1',
          'k-ref',
          { amountCents: 500, reason: 'r' },
          makeReq('cliente', 'cust-1'),
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('PaymentsController consulta pago y lanza 404 si no existe', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-own',
        customerId: 'cust-1',
        status: 'pending',
      });
      const own = await paymentsController.getPayment('pay-own', makeReq('cliente', 'cust-1'));
      expect(own.id).toBe('pay-own');

      mockPaymentRepo.findPaymentById.mockResolvedValueOnce(null);
      await expect(
        paymentsController.getPayment('non-existent', makeReq('cliente', 'cust-1')),
      ).rejects.toThrow(NotFoundException);
    });

    it('PaymentsController maneja cobro en efectivo derivando staffUserId de la sesión y errores', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-cash',
        orderId: 'order-1',
        customerId: 'cust-1',
        method: 'cash',
        status: 'pending',
        amountCents: 500,
      });

      const res = await paymentsController.collectCash(
        'pay-cash',
        {
          amountReceivedCents: 1000,
          staffUserId: 'suplantado',
        },
        makeReq('personal', 'staff-real-1'),
      );
      expect(res.changeCents).toBe(500);
      expect(res.collectedBy).toBe('staff-real-1');

      mockPaymentRepo.findPaymentById.mockResolvedValueOnce(null);
      await expect(
        paymentsController.collectCash(
          'pay-404',
          {
            amountReceivedCents: 1000,
          },
          makeReq('personal', 'staff-real-1'),
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('PaymentsController sube comprobante del propietario y verifica transferencia con sesión de personal', async () => {
      const trfPayment = {
        id: 'pay-trf',
        method: 'transfer',
        customerId: 'cust-1',
      };
      mockPaymentRepo.findPaymentById
        .mockResolvedValueOnce(trfPayment)
        .mockResolvedValueOnce(trfPayment);

      const receipt = await paymentsController.uploadReceipt(
        'pay-trf',
        {
          fileName: 'safe.png',
          originalName: 'orig.png',
          mimeType: 'image/png',
          fileSizeBytes: 500,
        },
        makeReq('cliente', 'cust-1'),
      );
      expect(receipt.status).toBe('pending_verification');

      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-trf',
        orderId: 'order-1',
        customerId: 'cust-1',
        method: 'transfer',
        status: 'pending',
        amountCents: 1000,
      });
      mockPaymentRepo.findTransferReceiptByPaymentId.mockResolvedValueOnce({
        id: 'rec-1',
      });

      const verified = await paymentsController.verifyTransfer(
        'pay-trf',
        {
          action: 'approve',
          staffUserId: 'suplantado',
        },
        makeReq('personal', 'staff-real-2'),
      );
      expect(verified.status).toBe('approved');
      expect(verified.verifiedBy).toBe('staff-real-2');
    });

    it('PaymentsController solicita reembolso con sesión de admin y maneja errores', async () => {
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'pay-card',
        orderId: 'order-1',
        method: 'card',
        status: 'approved',
        amountCents: 1000,
      });

      const res = await paymentsController.requestRefund(
        'pay-card',
        'idem-ref',
        {
          amountCents: 1000,
          reason: 'Cancelado',
          requestedBy: 'suplantado',
        },
        makeReq('admin', 'admin-real-1'),
      );
      expect(res.status).toBe('completed');
      expect(mockPaymentRepo.createRefund).toHaveBeenCalledWith(
        expect.objectContaining({ requestedBy: 'admin-real-1' }),
      );

      mockPaymentRepo.findPaymentById.mockResolvedValueOnce(null);
      await expect(
        paymentsController.requestRefund(
          'pay-none',
          'idem-ref',
          {
            amountCents: 1000,
            reason: 'Cancelado',
          },
          makeReq('admin', 'admin-real-1'),
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('WebhookController lanza 401 si falta encabezado de firma o es inválida', async () => {
      await expect(webhookController.handleWebhook(undefined, {})).rejects.toThrow(
        UnauthorizedException,
      );

      await expect(webhookController.handleWebhook('bad-sig', {})).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('PaymentsController mapea todos los errores de validación y de negocio', async () => {
      const staffReq = makeReq('personal', 'staff-1');
      const adminReq = makeReq('admin', 'admin-1');

      // uploadReceipt con errores
      jest
        .spyOn(transferService, 'uploadReceipt')
        .mockRejectedValueOnce(new PayloadTooLargeError());
      await expect(
        paymentsController.uploadReceipt(
          'pay-1',
          {
            fileName: 'f',
            originalName: 'f',
            mimeType: 'image/png',
            fileSizeBytes: 100,
          },
          staffReq,
        ),
      ).rejects.toThrow(BadRequestException);

      jest
        .spyOn(transferService, 'uploadReceipt')
        .mockRejectedValueOnce(new UnsupportedMediaTypeError());
      await expect(
        paymentsController.uploadReceipt(
          'pay-1',
          {
            fileName: 'f',
            originalName: 'f',
            mimeType: 'image/png',
            fileSizeBytes: 100,
          },
          staffReq,
        ),
      ).rejects.toThrow(BadRequestException);

      // verifyTransfer con errores
      jest
        .spyOn(transferService, 'verifyTransfer')
        .mockRejectedValueOnce(new ReceiptNotFoundError());
      await expect(
        paymentsController.verifyTransfer('pay-1', { action: 'approve' }, staffReq),
      ).rejects.toThrow(NotFoundException);

      // collectCash con InsufficientAmountReceivedError
      jest
        .spyOn(cashService, 'collectCash')
        .mockRejectedValueOnce(new InsufficientAmountReceivedError());
      await expect(
        paymentsController.collectCash('pay-1', { amountReceivedCents: 50 }, staffReq),
      ).rejects.toThrow(BadRequestException);

      // requestRefund con errores
      jest
        .spyOn(refundService, 'requestRefund')
        .mockRejectedValueOnce(new PaymentNotRefundableError());
      await expect(
        paymentsController.requestRefund(
          'pay-1',
          'key',
          { amountCents: 100, reason: 'r' },
          adminReq,
        ),
      ).rejects.toThrow(BadRequestException);

      jest
        .spyOn(refundService, 'requestRefund')
        .mockRejectedValueOnce(new InvalidRefundAmountError());
      await expect(
        paymentsController.requestRefund(
          'pay-1',
          'key',
          { amountCents: 100, reason: 'r' },
          adminReq,
        ),
      ).rejects.toThrow(BadRequestException);

      // WebhookController con error interno
      jest
        .spyOn(paymentsService, 'handleGatewayWebhook')
        .mockRejectedValueOnce(new Error('DB connection fail'));
      await expect(webhookController.handleWebhook('sig', {})).rejects.toThrow(BadRequestException);
    });

    it('MockPaymentGatewayAdapter cubre validaciones y consulta de estado', async () => {
      expect(gateway.verifyWebhookSignature('', '', '')).toBe(false);
      expect(gateway.verifyWebhookSignature('payload', 'bad-len', 'secret')).toBe(false);

      expect(() => gateway.parseWebhook('invalid-type')).toThrow();
      expect(() => gateway.parseWebhook({})).toThrow('Campos obligatorios');

      const status = await gateway.queryPaymentStatus('non-existent');
      expect(status.status).toBe('pending');
    });

    it('cubre ramas de validación directa en PaymentsService', async () => {
      // Importe no positivo o no entero
      await expect(
        paymentsService.createPaymentIntent({
          orderId: 'order-1',
          customerId: 'cust-1',
          method: 'card',
          amountCents: 0,
          currency: 'USD',
          idempotencyKey: 'k',
        }),
      ).rejects.toThrow();

      // Idempotencia encontrada en createPaymentIntent
      mockPaymentRepo.getIdempotencyKey.mockResolvedValueOnce({
        responseBody: { paymentId: 'cached-p' },
      });
      const cached = await paymentsService.createPaymentIntent({
        orderId: 'order-1',
        customerId: 'cust-1',
        method: 'card',
        amountCents: 1000,
        currency: 'USD',
        idempotencyKey: 'k',
      });
      expect(cached.paymentId).toBe('cached-p');

      // Pedido ya pagado previamente
      mockPaymentRepo.findPaymentByOrderId.mockResolvedValueOnce({
        id: 'p-prev',
        status: 'approved',
      });
      await expect(
        paymentsService.createPaymentIntent({
          orderId: 'order-1',
          customerId: 'cust-1',
          method: 'card',
          amountCents: 1000,
          currency: 'USD',
          idempotencyKey: 'k',
        }),
      ).rejects.toThrow(DuplicatePaymentError);

      // Límite de efectivo en PaymentsService
      mockPaymentRepo.countPendingCashOrdersByCustomer.mockResolvedValueOnce(5);
      await expect(
        paymentsService.createPaymentIntent({
          orderId: 'order-1',
          customerId: 'cust-1',
          method: 'cash',
          amountCents: 1000,
          currency: 'USD',
          idempotencyKey: 'k',
        }),
      ).rejects.toThrow(CashLimitExceededError);

      // getPaymentById
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({ id: 'p-found' });
      const found = await paymentsService.getPaymentById('p-found');
      expect(found?.id).toBe('p-found');
    });

    it('cubre ramas de validación en TransferService', async () => {
      // Método no es transfer
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({
        id: 'p-card',
        method: 'card',
      });
      await expect(
        transferService.uploadReceipt('p-card', {
          fileName: 'f.png',
          originalName: 'f.png',
          mimeType: 'image/png',
          fileSizeBytes: 100,
        }),
      ).rejects.toThrow('no corresponde al método de transferencia');

      // Pago no existe en verifyTransfer
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce(null);
      await expect(
        transferService.verifyTransfer('p-none', { action: 'approve', staffUserId: 'u' }),
      ).rejects.toThrow(PaymentNotFoundError);

      // Comprobante no existe en verifyTransfer
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({ id: 'p-ok' });
      mockPaymentRepo.findTransferReceiptByPaymentId.mockResolvedValueOnce(null);
      await expect(
        transferService.verifyTransfer('p-ok', { action: 'approve', staffUserId: 'u' }),
      ).rejects.toThrow(ReceiptNotFoundError);

      // Rechazo sin motivo
      mockPaymentRepo.findPaymentById.mockResolvedValueOnce({ id: 'p-ok' });
      mockPaymentRepo.findTransferReceiptByPaymentId.mockResolvedValueOnce({ id: 'r-ok' });
      await expect(
        transferService.verifyTransfer('p-ok', {
          action: 'reject',
          staffUserId: 'u',
          rejectionReason: ' ',
        }),
      ).rejects.toThrow('Se requiere un motivo explicativo');
    });

    it('PaymentsController cubre casos de error genéricos', async () => {
      const staffReq = makeReq('personal', 'staff-1');
      const adminReq = makeReq('admin', 'admin-1');

      // createIntent error genérico
      jest.spyOn(paymentsService, 'createPaymentIntent').mockRejectedValueOnce(new Error('fail'));
      await expect(
        paymentsController.createIntent(
          undefined,
          {
            orderId: 'o',
            customerId: 'c',
            method: 'card',
            amountCents: 100,
            currency: 'USD',
          },
          makeReq('cliente', 'c'),
        ),
      ).rejects.toThrow(BadRequestException);

      // collectCash error genérico
      jest.spyOn(cashService, 'collectCash').mockRejectedValueOnce(new Error('fail'));
      await expect(
        paymentsController.collectCash('p', { amountReceivedCents: 100 }, staffReq),
      ).rejects.toThrow(BadRequestException);

      // uploadReceipt PaymentNotFoundError y error genérico
      jest
        .spyOn(transferService, 'uploadReceipt')
        .mockRejectedValueOnce(new PaymentNotFoundError());
      await expect(
        paymentsController.uploadReceipt(
          'p',
          {
            fileName: 'f',
            originalName: 'f',
            mimeType: 'image/png',
            fileSizeBytes: 10,
          },
          staffReq,
        ),
      ).rejects.toThrow(NotFoundException);

      jest.spyOn(transferService, 'uploadReceipt').mockRejectedValueOnce(new Error('fail'));
      await expect(
        paymentsController.uploadReceipt(
          'p',
          {
            fileName: 'f',
            originalName: 'f',
            mimeType: 'image/png',
            fileSizeBytes: 10,
          },
          staffReq,
        ),
      ).rejects.toThrow(BadRequestException);

      // verifyTransfer error genérico
      jest.spyOn(transferService, 'verifyTransfer').mockRejectedValueOnce(new Error('fail'));
      await expect(
        paymentsController.verifyTransfer('p', { action: 'approve' }, staffReq),
      ).rejects.toThrow(BadRequestException);

      // requestRefund error genérico
      jest.spyOn(refundService, 'requestRefund').mockRejectedValueOnce(new Error('fail'));
      await expect(
        paymentsController.requestRefund(
          'p',
          undefined,
          { amountCents: 100, reason: 'r' },
          adminReq,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('PagosModule.register configura y exporta proveedores dinámicamente', () => {
      const mockDb: DbClient = {
        query: mockFn().mockResolvedValue({ rows: [] }) as unknown as DbClient['query'],
      };
      const dynModule = PagosModule.register({
        db: mockDb,
        config: {
          gatewayProvider: 'mock',
          webhookSecret: 's',
          maxPendingCashOrders: 2,
        },
      });

      expect(dynModule.module).toBe(PagosModule);
      expect(dynModule.controllers).toBeDefined();
      expect(dynModule.providers).toHaveLength(6);
      expect(dynModule.exports).toHaveLength(4);
    });

    it('readPaymentsConfig lee variables de entorno correctamente', () => {
      const config = readPaymentsConfig({
        envFile: null,
        environment: {
          PAYMENT_GATEWAY_PROVIDER: 'mock',
          PAYMENT_GATEWAY_WEBHOOK_SECRET: 'webhook_secret',
          MAX_PENDING_CASH_ORDERS: '5',
        },
      });
      expect(config.gatewayProvider).toBe('mock');
      expect(config.webhookSecret).toBe('webhook_secret');
      expect(config.maxPendingCashOrders).toBe(5);
    });
  });

  describe('HTTP real con IdentidadModule + PagosModule (sesión real, propiedad y roles)', () => {
    let app: INestApplication;
    let baseUrl: string;
    const storedPayments = new Map<string, PaymentEntity>();

    const sessionsByToken = new Map<string, NonNullable<GuardedRequest['sesion']>>([
      ['tok-cli-1', makeReq('cliente', 'cliente-1-uuid', true, 'csrf-cli-1').sesion!],
      ['tok-cli-2', makeReq('cliente', 'cliente-2-uuid', true, 'csrf-cli-2').sesion!],
      ['tok-staff', makeReq('personal', 'staff-real-uuid', true, 'csrf-staff').sesion!],
      ['tok-admin', makeReq('admin', 'admin-real-uuid', true, 'csrf-admin').sesion!],
    ]);

    beforeAll(async () => {
      const fakeDb: DbClient = {
        query: (async (sql: string, params?: unknown[]) => {
          const norm = sql.replace(/\s+/g, ' ');
          if (norm.includes('INSERT INTO payments.payment')) {
            const p: PaymentEntity = {
              id: `pay-http-${storedPayments.size + 1}`,
              orderId: String(params?.[0] ?? ''),
              customerId: String(params?.[1] ?? ''),
              method: (params?.[2] as PaymentEntity['method']) ?? 'cash',
              status: 'pending',
              amountCents: Number(params?.[3] ?? 0),
              currency: String(params?.[4] ?? 'USD'),
              externalReference: null,
              idempotencyKey: (params?.[5] as string | null) ?? null,
              failureReason: null,
              createdAt: '2026-11-18T10:00:00Z',
              updatedAt: '2026-11-18T10:00:00Z',
            };
            storedPayments.set(p.id, p);
            return { rows: [p] };
          }
          if (norm.includes('FROM payments.payment WHERE id = $1')) {
            const found = storedPayments.get(String(params?.[0] ?? ''));
            return { rows: found ? [found] : [] };
          }
          if (norm.includes('FROM payments.payment WHERE order_id = $1')) {
            const found = [...storedPayments.values()].find((p) => p.orderId === params?.[0]);
            return { rows: found ? [found] : [] };
          }
          if (norm.includes('SELECT COUNT(*)::int AS count')) {
            const count = [...storedPayments.values()].filter(
              (p) => p.customerId === params?.[0] && p.method === 'cash' && p.status === 'pending',
            ).length;
            return { rows: [{ count }] };
          }
          if (norm.includes('UPDATE payments.payment')) {
            const newStatus = params?.[0] as PaymentEntity['status'];
            const externalReference = (params?.[1] as string | null) ?? null;
            const id = String(params?.[3] ?? '');
            const currentStatus = params?.[4];
            const current = storedPayments.get(id);
            if (!current || current.status !== currentStatus) return { rows: [] };
            const updated: PaymentEntity = {
              ...current,
              status: newStatus,
              externalReference: externalReference ?? current.externalReference,
            };
            storedPayments.set(id, updated);
            return { rows: [updated] };
          }
          if (norm.includes('INSERT INTO payments.outbox')) {
            return { rows: [{ id: 'outbox-http-1' }] };
          }
          if (norm.includes('INSERT INTO payments.refund')) {
            return {
              rows: [
                {
                  id: 'ref-http-1',
                  paymentId: params?.[0],
                  amountCents: params?.[1],
                  method: params?.[2],
                  reason: params?.[3],
                  requestedBy: params?.[4],
                  externalRefundId: params?.[5],
                  status: params?.[6],
                  createdAt: '2026-11-18T10:05:00Z',
                  completedAt: params?.[7] ? '2026-11-18T10:05:00Z' : null,
                },
              ],
            };
          }
          return { rows: [] };
        }) as unknown as DbClient['query'],
      };

      const fakeSessions = {
        async get(token: string | undefined) {
          return token ? (sessionsByToken.get(token) ?? null) : null;
        },
        verifyCsrf(session: NonNullable<GuardedRequest['sesion']>, token: string | undefined) {
          return Boolean(token && token === session.csrf);
        },
      };

      const fakeEvents = {
        record: jest.fn<(...args: unknown[]) => Promise<void>>().mockResolvedValue(undefined),
      };

      const identidad = buildIdentidadModule({
        sessions: fakeSessions,
        events: fakeEvents,
        isEnabled: async () => true,
        cookieSecure: false,
      } as unknown as IdentidadDeps & { events: SecurityEvents });

      @Module({
        imports: [
          identidad,
          PagosModule.register({
            db: fakeDb,
            config: {
              gatewayProvider: 'mock',
              webhookSecret: 'http_test_secret',
              maxPendingCashOrders: 2,
            },
          }),
        ],
      })
      class PagosHttpTestModule {}

      app = await NestFactory.create(PagosHttpTestModule, { logger: false });
      await app.listen(0, '127.0.0.1');
      baseUrl = await app.getUrl();
    });

    afterAll(async () => {
      await app?.close();
    });

    it('rechaza con 401 todas las rutas de usuario sin cookie de sesión (y no devuelve 404)', async () => {
      const createRes = await fetch(`${baseUrl}/api/payments/intent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orderId: 'o1', method: 'cash', amountCents: 500, currency: 'USD' }),
      });
      expect(createRes.status).toBe(401);

      const getRes = await fetch(`${baseUrl}/api/payments/pay-http-1`);
      expect(getRes.status).toBe(401);

      const cashRes = await fetch(`${baseUrl}/api/payments/pay-http-1/collect-cash`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ amountReceivedCents: 1000 }),
      });
      expect(cashRes.status).toBe(401);
    });

    it('aísla pagos por cliente y restringe cobro en efectivo, transferencias y reembolsos a personal/admin', async () => {
      // Cliente 1 crea su propio pago en efectivo
      const created = await fetch(`${baseUrl}/api/payments/intent`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=tok-cli-1',
          'x-csrf-token': 'csrf-cli-1',
        },
        body: JSON.stringify({
          orderId: 'ord-http-1',
          method: 'cash',
          amountCents: 800,
          currency: 'USD',
        }),
      });
      expect(created.status).toBe(201);
      const intent = (await created.json()) as { paymentId: string; customerId: string };
      expect(intent.customerId).toBe('cliente-1-uuid');

      // Cliente 1 puede consultar su propio pago
      const ownGet = await fetch(`${baseUrl}/api/payments/${intent.paymentId}`, {
        headers: { cookie: 'sid=tok-cli-1' },
      });
      expect(ownGet.status).toBe(200);

      // Cliente 2 NO puede ver el pago de Cliente 1 -> 403
      const otherGet = await fetch(`${baseUrl}/api/payments/${intent.paymentId}`, {
        headers: { cookie: 'sid=tok-cli-2' },
      });
      expect(otherGet.status).toBe(403);

      // Cliente 1 NO puede cobrar en efectivo, verificar transferencia ni reembolsar -> 403
      const clientCash = await fetch(`${baseUrl}/api/payments/${intent.paymentId}/collect-cash`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=tok-cli-1',
          'x-csrf-token': 'csrf-cli-1',
        },
        body: JSON.stringify({ amountReceivedCents: 1000 }),
      });
      expect(clientCash.status).toBe(403);

      const clientVerify = await fetch(
        `${baseUrl}/api/payments/${intent.paymentId}/verify-transfer`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: 'sid=tok-cli-1',
            'x-csrf-token': 'csrf-cli-1',
          },
          body: JSON.stringify({ action: 'approve' }),
        },
      );
      expect(clientVerify.status).toBe(403);

      const clientRefund = await fetch(`${baseUrl}/api/payments/${intent.paymentId}/refund`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=tok-cli-1',
          'x-csrf-token': 'csrf-cli-1',
        },
        body: JSON.stringify({ amountCents: 800, reason: 'r' }),
      });
      expect(clientRefund.status).toBe(403);

      // Personal sí puede cobrar en efectivo y el actor sale de la sesión (ignora staffUserId del body)
      const staffCash = await fetch(`${baseUrl}/api/payments/${intent.paymentId}/collect-cash`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=tok-staff',
          'x-csrf-token': 'csrf-staff',
        },
        body: JSON.stringify({ amountReceivedCents: 1000, staffUserId: 'impostor' }),
      });
      expect(staffCash.status).toBe(200);
      const cashBody = (await staffCash.json()) as { collectedBy: string; changeCents: number };
      expect(cashBody.collectedBy).toBe('staff-real-uuid');
      expect(cashBody.changeCents).toBe(200);

      // Admin sí puede reembolsar
      const adminRefund = await fetch(`${baseUrl}/api/payments/${intent.paymentId}/refund`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=tok-admin',
          'x-csrf-token': 'csrf-admin',
        },
        body: JSON.stringify({ amountCents: 800, reason: 'Cancelación', requestedBy: 'impostor' }),
      });
      expect(adminRefund.status).toBe(200);
    });

    it('expone consulta por pedido, lista operativa de caja y simulación sandbox de tarjeta', async () => {
      // Cliente no puede ver la cola operativa de caja
      const clientPending = await fetch(`${baseUrl}/api/payments/pending`, {
        headers: { cookie: 'sid=tok-cli-1' },
      });
      expect(clientPending.status).toBe(403);

      // Personal sí puede consultar pendientes
      const staffPending = await fetch(`${baseUrl}/api/payments/pending`, {
        headers: { cookie: 'sid=tok-staff' },
      });
      expect(staffPending.status).toBe(200);

      // Crear pago con tarjeta y consultar por orderId
      const cardOrderId = 'order-card-sim-1';
      const cardIntentRes = await fetch(`${baseUrl}/api/payments/intent`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=tok-cli-1',
          'x-csrf-token': 'csrf-cli-1',
        },
        body: JSON.stringify({
          orderId: cardOrderId,
          method: 'card',
          amountCents: 950,
          currency: 'USD',
        }),
      });
      expect(cardIntentRes.status).toBe(201);
      const cardIntent = (await cardIntentRes.json()) as { paymentId: string };

      // Otro cliente no puede leer el pago por orderId ni simularlo
      const otherByOrder = await fetch(`${baseUrl}/api/payments/order/${cardOrderId}`, {
        headers: { cookie: 'sid=tok-cli-2' },
      });
      expect(otherByOrder.status).toBe(403);

      const otherSim = await fetch(
        `${baseUrl}/api/payments/${cardIntent.paymentId}/simulate-card`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: 'sid=tok-cli-2',
            'x-csrf-token': 'csrf-cli-2',
          },
          body: JSON.stringify({ outcome: 'approved' }),
        },
      );
      expect(otherSim.status).toBe(403);

      // Titular consulta por orderId y aprueba en sandbox
      const ownerByOrder = await fetch(`${baseUrl}/api/payments/order/${cardOrderId}`, {
        headers: { cookie: 'sid=tok-cli-1' },
      });
      expect(ownerByOrder.status).toBe(200);

      const simOk = await fetch(`${baseUrl}/api/payments/${cardIntent.paymentId}/simulate-card`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=tok-cli-1',
          'x-csrf-token': 'csrf-cli-1',
        },
        body: JSON.stringify({ outcome: 'approved' }),
      });
      expect(simOk.status).toBe(200);
      expect((await simOk.json()) as { status: string }).toMatchObject({ status: 'approved' });
    });
  });
});
