import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  CollectCashDto,
  CreatePaymentIntentDto,
  RequestRefundDto,
  UploadTransferReceiptDto,
  VerifyTransferDto,
} from '../../../../../../packages/contracts/src/index.js';
import { Access, type GuardedRequest } from '../../identidad/index.js';
import {
  CashLimitExceededError,
  DuplicatePaymentError,
  PaymentNotFoundError,
  PaymentsService,
} from '../services/payments.service.js';
import {
  CashPaymentService,
  InsufficientAmountReceivedError,
  InvalidPaymentStateError,
} from '../services/cash-payment.service.js';
import {
  PayloadTooLargeError,
  ReceiptNotFoundError,
  TransferService,
  UnsupportedMediaTypeError,
} from '../services/transfer.service.js';
import {
  InvalidRefundAmountError,
  PaymentNotRefundableError,
  RefundService,
} from '../services/refund.service.js';

export type CreateIntentRequestDto = Omit<CreatePaymentIntentDto, 'idempotencyKey' | 'customerId'> &
  Partial<Pick<CreatePaymentIntentDto, 'customerId'>>;
export type CollectCashRequestDto = Omit<CollectCashDto, 'staffUserId'> &
  Partial<Pick<CollectCashDto, 'staffUserId'>>;
export type VerifyTransferRequestDto = Omit<VerifyTransferDto, 'staffUserId'> &
  Partial<Pick<VerifyTransferDto, 'staffUserId'>>;
export type RequestRefundRequestDto = Omit<RequestRefundDto, 'idempotencyKey' | 'requestedBy'> &
  Partial<Pick<RequestRefundDto, 'requestedBy'>>;

const PERSONAL_O_ADMIN = { roles: ['personal', 'admin'] as const };

function requireSession(request: GuardedRequest): NonNullable<GuardedRequest['sesion']> {
  if (!request.sesion) {
    throw new UnauthorizedException('Se requiere una sesión autenticada para operar con pagos');
  }
  return request.sesion;
}

function requireStaffOrAdmin(request: GuardedRequest): NonNullable<GuardedRequest['sesion']> {
  const session = requireSession(request);
  if (session.rol !== 'personal' && session.rol !== 'admin') {
    throw new ForbiddenException(
      'Acceso denegado: solo el personal o administrador puede realizar esta operación',
    );
  }
  return session;
}

@Controller('api/payments')
export class PaymentsController {
  constructor(
    @Inject(PaymentsService) private readonly paymentsService: PaymentsService,
    @Inject(CashPaymentService) private readonly cashService: CashPaymentService,
    @Inject(TransferService) private readonly transferService: TransferService,
    @Inject(RefundService) private readonly refundService: RefundService,
  ) {}

  @Post('intent')
  @HttpCode(201)
  @Access({})
  async createIntent(
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: CreateIntentRequestDto,
    @Req() request: GuardedRequest,
  ) {
    const session = requireSession(request);
    if (session.rol === 'cliente' && body.customerId && body.customerId !== session.cuentaId) {
      throw new ForbiddenException('Solo puedes crear pagos para tu propia cuenta');
    }

    const customerId =
      session.rol === 'cliente' ? session.cuentaId : (body.customerId ?? session.cuentaId);

    try {
      return await this.paymentsService.createPaymentIntent({
        ...body,
        customerId,
        idempotencyKey: idempotencyKey ?? '',
      });
    } catch (error) {
      if (error instanceof CashLimitExceededError) {
        throw new UnprocessableEntityException(error.message);
      }
      if (error instanceof DuplicatePaymentError) {
        throw new BadRequestException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Error al crear intento de pago',
      );
    }
  }

  @Get('pending')
  @Access(PERSONAL_O_ADMIN)
  async listPending(@Req() request: GuardedRequest) {
    requireStaffOrAdmin(request);
    const payments = await this.paymentsService.listPendingOperationalPayments();
    return { payments };
  }

  @Get('order/:orderId')
  @Access({})
  async getPaymentByOrder(@Param('orderId') orderId: string, @Req() request: GuardedRequest) {
    const session = requireSession(request);
    const payment = await this.paymentsService.getPaymentByOrderId(orderId);
    if (!payment) {
      throw new NotFoundException('Pago no encontrado para este pedido');
    }
    if (session.rol === 'cliente' && payment.customerId !== session.cuentaId) {
      throw new ForbiddenException('No tienes permiso para consultar este pago');
    }
    return payment;
  }

  @Get(':paymentId')
  @Access({})
  async getPayment(@Param('paymentId') paymentId: string, @Req() request: GuardedRequest) {
    const session = requireSession(request);
    const payment = await this.paymentsService.getPaymentById(paymentId);
    if (!payment) {
      throw new NotFoundException('Pago no encontrado');
    }
    if (session.rol === 'cliente' && payment.customerId !== session.cuentaId) {
      throw new ForbiddenException('No tienes permiso para consultar este pago');
    }
    return payment;
  }

  @Post(':paymentId/simulate-card')
  @HttpCode(200)
  @Access({})
  async simulateCard(
    @Param('paymentId') paymentId: string,
    @Body() body: { outcome?: 'approved' | 'rejected' },
    @Req() request: GuardedRequest,
  ) {
    const session = requireSession(request);
    const payment = await this.paymentsService.getPaymentById(paymentId);
    if (!payment) {
      throw new NotFoundException('Pago no encontrado');
    }
    if (session.rol === 'cliente' && payment.customerId !== session.cuentaId) {
      throw new ForbiddenException('No tienes permiso para operar este pago');
    }
    const outcome = body?.outcome === 'rejected' ? 'rejected' : 'approved';
    try {
      return await this.paymentsService.simulateMockCardOutcome(paymentId, outcome);
    } catch (error) {
      if (error instanceof PaymentNotFoundError) {
        throw new NotFoundException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Error al simular resultado de tarjeta',
      );
    }
  }

  @Post(':paymentId/collect-cash')
  @HttpCode(200)
  @Access(PERSONAL_O_ADMIN)
  async collectCash(
    @Param('paymentId') paymentId: string,
    @Body() dto: CollectCashRequestDto,
    @Req() request: GuardedRequest,
  ) {
    const session = requireStaffOrAdmin(request);
    try {
      return await this.cashService.collectCash(paymentId, {
        ...dto,
        staffUserId: session.cuentaId,
      });
    } catch (error) {
      if (error instanceof PaymentNotFoundError) {
        throw new NotFoundException(error.message);
      }
      if (
        error instanceof InsufficientAmountReceivedError ||
        error instanceof InvalidPaymentStateError
      ) {
        throw new BadRequestException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Error al registrar cobro',
      );
    }
  }

  @Post(':paymentId/receipt')
  @HttpCode(201)
  @Access({})
  async uploadReceipt(
    @Param('paymentId') paymentId: string,
    @Body() file: UploadTransferReceiptDto,
    @Req() request: GuardedRequest,
  ) {
    const session = requireSession(request);
    if (session.rol === 'cliente') {
      const payment = await this.paymentsService.getPaymentById(paymentId);
      if (!payment) {
        throw new NotFoundException('Pago no encontrado');
      }
      if (payment.customerId !== session.cuentaId) {
        throw new ForbiddenException('Solo puedes subir comprobantes a tus propios pagos');
      }
    }

    try {
      return await this.transferService.uploadReceipt(paymentId, file);
    } catch (error) {
      if (error instanceof PaymentNotFoundError) {
        throw new NotFoundException(error.message);
      }
      if (error instanceof PayloadTooLargeError) {
        throw new BadRequestException(error.message);
      }
      if (error instanceof UnsupportedMediaTypeError) {
        throw new BadRequestException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Error al subir comprobante',
      );
    }
  }

  @Post(':paymentId/verify-transfer')
  @HttpCode(200)
  @Access(PERSONAL_O_ADMIN)
  async verifyTransfer(
    @Param('paymentId') paymentId: string,
    @Body() dto: VerifyTransferRequestDto,
    @Req() request: GuardedRequest,
  ) {
    const session = requireStaffOrAdmin(request);
    try {
      return await this.transferService.verifyTransfer(paymentId, {
        ...dto,
        staffUserId: session.cuentaId,
      });
    } catch (error) {
      if (error instanceof PaymentNotFoundError || error instanceof ReceiptNotFoundError) {
        throw new NotFoundException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Error al verificar transferencia',
      );
    }
  }

  @Post(':paymentId/refund')
  @HttpCode(200)
  @Access(PERSONAL_O_ADMIN)
  async requestRefund(
    @Param('paymentId') paymentId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: RequestRefundRequestDto,
    @Req() request: GuardedRequest,
  ) {
    const session = requireStaffOrAdmin(request);
    try {
      return await this.refundService.requestRefund(paymentId, {
        ...dto,
        requestedBy: session.cuentaId,
        idempotencyKey: idempotencyKey ?? '',
      });
    } catch (error) {
      if (error instanceof PaymentNotFoundError) {
        throw new NotFoundException(error.message);
      }
      if (error instanceof PaymentNotRefundableError || error instanceof InvalidRefundAmountError) {
        throw new BadRequestException(error.message);
      }
      throw new BadRequestException(
        error instanceof Error ? error.message : 'Error al procesar reembolso',
      );
    }
  }
}
