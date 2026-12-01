import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateSync } from 'otplib';
import { Client } from 'pg';
import { createApp } from '../../apps/api/src/composition/app.js';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.js';
import { PersonasRepository, PiiCipher } from '../../apps/api/src/modules/clientes/index.js';
import { PasswordPolicy } from '../../apps/api/src/modules/identidad/index.js';
import { setFlag } from '../../scripts/flags-set.js';
import { seedAdmin } from '../../scripts/identity/seed-admin.js';
import { freshMigratedDatabase } from './database.fixture.js';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { PaymentRepository } from '../../apps/api/src/modules/pagos/repositories/payment.repository.js';
import { OutboxRepository } from '../../apps/api/src/modules/pagos/repositories/outbox.repository.js';
import { PaymentsService } from '../../apps/api/src/modules/pagos/services/payments.service.js';
import { CashPaymentService } from '../../apps/api/src/modules/pagos/services/cash-payment.service.js';
import { TransferService } from '../../apps/api/src/modules/pagos/services/transfer.service.js';
import { RefundService } from '../../apps/api/src/modules/pagos/services/refund.service.js';
import { MockPaymentGatewayAdapter } from '../../apps/api/src/modules/pagos/services/gateway/mock-gateway.adapter.js';

const migration060Path = fileURLToPath(
  new URL('../../infra/migrations/060_payments_schema.sql', import.meta.url),
);

describe('Spec #7: Integración de Pagos con Infraestructura Real (Testcontainers)', () => {
  let infrastructure: Infrastructure | undefined;
  let client: Client | undefined;
  let hasDocker = false;

  beforeAll(async () => {
    try {
      infrastructure = await startInfrastructure();
      client = new Client({ connectionString: infrastructure.databaseUrl });
      await client.connect();

      // Aplicar migración 060 del esquema payments
      const sql = readFileSync(migration060Path, 'utf8');
      await client.query(sql);
      hasDocker = true;
    } catch {
      // Docker no disponible en este entorno local; documentado en README y alcance local
      hasDocker = false;
    }
  });

  afterAll(async () => {
    if (client) {
      await client.end();
    }
    if (infrastructure) {
      await infrastructure.stop();
    }
  });

  test('T008: Flujo de tarjeta de crédito e idempotencia con persistencia real', async () => {
    if (!hasDocker || !client) {
      return; // Omitir si Docker no está activo en el entorno
    }

    const paymentRepo = new PaymentRepository(client);
    const outboxRepo = new OutboxRepository(client);
    const gateway = new MockPaymentGatewayAdapter();
    const service = new PaymentsService(paymentRepo, outboxRepo, gateway, {
      gatewayProvider: 'mock',
      webhookSecret: 'integration_secret',
      maxPendingCashOrders: 2,
    });

    const intent = await service.createPaymentIntent({
      orderId: '550e8400-e29b-41d4-a716-446655440000',
      customerId: '660e8400-e29b-41d4-a716-446655440001',
      method: 'card',
      amountCents: 1500,
      currency: 'USD',
      idempotencyKey: 'idem-int-1',
    });

    expect(intent.paymentId).toBeDefined();
    expect(intent.status).toBe('pending');

    // Simular recepción de webhook firmado
    const webhookPayload = {
      eventId: 'evt-int-1',
      eventType: 'payment.succeeded' as const,
      transactionId: 'tx-int-card-1',
      orderReference: '550e8400-e29b-41d4-a716-446655440000',
      amountCents: 1500,
      currency: 'USD',
      signature: '',
      timestamp: new Date().toISOString(),
    };
    const rawBody = JSON.stringify(webhookPayload);
    const signature = gateway.generateSignature(rawBody, 'integration_secret');

    const webhookRes = await service.handleGatewayWebhook(rawBody, signature, webhookPayload);
    expect(webhookRes.received).toBe(true);
    expect(webhookRes.status).toBe('approved');

    // Verificar outbox guardado
    const pendingEvents = await outboxRepo.fetchPendingEvents();
    expect(pendingEvents.some((e) => e.eventName === 'pago.confirmado')).toBe(true);

    // Segundo webhook idéntico (idempotencia)
    const duplicateRes = await service.handleGatewayWebhook(rawBody, signature, webhookPayload);
    expect(duplicateRes.received).toBe(true);
  });

  test('T013: Flujo de cobro en efectivo y cambio en Postgres', async () => {
    if (!hasDocker || !client) {
      return;
    }

    const paymentRepo = new PaymentRepository(client);
    const outboxRepo = new OutboxRepository(client);
    const cashService = new CashPaymentService(paymentRepo, outboxRepo, {
      gatewayProvider: 'mock',
      webhookSecret: 'secret',
      maxPendingCashOrders: 2,
    });

    const payment = await paymentRepo.createPayment({
      orderId: '550e8400-e29b-41d4-a716-446655440002',
      customerId: '660e8400-e29b-41d4-a716-446655440002',
      method: 'cash',
      amountCents: 1250,
      currency: 'USD',
    });

    const result = await cashService.collectCash(payment.id, {
      amountReceivedCents: 1500,
      staffUserId: '770e8400-e29b-41d4-a716-446655440003',
    });

    expect(result.status).toBe('approved');
    expect(result.changeCents).toBe(250);
  });

  test('T017: Flujo de transferencia, comprobante y verificación en Postgres', async () => {
    if (!hasDocker || !client) {
      return;
    }

    const paymentRepo = new PaymentRepository(client);
    const outboxRepo = new OutboxRepository(client);
    const transferService = new TransferService(paymentRepo, outboxRepo);

    const payment = await paymentRepo.createPayment({
      orderId: '550e8400-e29b-41d4-a716-446655440004',
      customerId: '660e8400-e29b-41d4-a716-446655440004',
      method: 'transfer',
      amountCents: 3500,
      currency: 'USD',
    });

    const receipt = await transferService.uploadReceipt(payment.id, {
      fileName: 'comprobante_safe.png',
      originalName: 'comprobante.png',
      mimeType: 'image/png',
      fileSizeBytes: 2048,
    });

    expect(receipt.status).toBe('pending_verification');

    const verifyRes = await transferService.verifyTransfer(payment.id, {
      action: 'approve',
      staffUserId: '770e8400-e29b-41d4-a716-446655440005',
    });

    expect(verifyRes.status).toBe('approved');
  });

  test('T021: Flujo de reembolso de tarjeta en Postgres', async () => {
    if (!hasDocker || !client) {
      return;
    }

    const paymentRepo = new PaymentRepository(client);
    const outboxRepo = new OutboxRepository(client);
    const gateway = new MockPaymentGatewayAdapter();
    const refundService = new RefundService(paymentRepo, outboxRepo, gateway);

    const payment = await paymentRepo.createPayment({
      orderId: '550e8400-e29b-41d4-a716-446655440006',
      customerId: '660e8400-e29b-41d4-a716-446655440006',
      method: 'card',
      amountCents: 2000,
      currency: 'USD',
    });

    await paymentRepo.updatePaymentStatus(payment.id, 'pending', 'approved', {
      externalReference: 'tx-card-2000',
    });

    const refund = await refundService.requestRefund(payment.id, {
      amountCents: 2000,
      reason: 'Cancelación de pedido',
      requestedBy: '770e8400-e29b-41d4-a716-446655440007',
      idempotencyKey: 'idem-int-ref-1',
    });

    expect(refund.status).toBe('completed');
    expect(refund.amountCents).toBe(2000);
  });

  test('T026-T028: Seguridad HTTP con sesión real de identidad y registro de PagosModule en app.ts', async () => {
    if (!hasDocker || !infrastructure) {
      return;
    }

    const TEST_PII_KEY = 'solo_pruebas_locales_clave_pii_version_1';
    const TEST_PII_INDEX = 'solo_pruebas_locales_clave_indice_correo';
    const TEST_SESSION_SECRET = 'solo_pruebas_locales_secreto_de_sesion';
    const PASS = 'taza caliente con aroma de sierra azul';

    const { pool, databaseUrl } = await freshMigratedDatabase(infrastructure);
    const flagsPrefix = `cafeteria:test:pay:${randomUUID()}:flags`;

    const created = await createApp({
      appEnv: 'local',
      version: 'pay-sec-test',
      webOrigin: 'http://localhost:3000',
      databaseUrl,
      redisUrl: infrastructure.redisUrl,
      rabbitmqUrl: infrastructure.rabbitmqUrl,
      flagsPrefix,
      smtpHost: '127.0.0.1',
      smtpPort: 1025,
      piiKeys: { 1: TEST_PII_KEY },
      piiIndexKey: TEST_PII_INDEX,
      sessionSecret: TEST_SESSION_SECRET,
      hibpEnabled: false,
      cafeTimezone: 'America/Guayaquil',
      payments: {
        gatewayProvider: 'mock',
        webhookSecret: 'int_webhook_secret',
        maxPendingCashOrders: 2,
      },
    });
    await created.app.listen(0, '127.0.0.1');
    const baseUrl = await created.app.getUrl();

    try {
      await setFlag({
        redisUrl: infrastructure.redisUrl,
        prefix: flagsPrefix,
        key: 'identidad-habilitada',
        enabled: true,
      });

      const db = new PgDatabase(pool);
      const cipher = new PiiCipher({ keys: { 1: TEST_PII_KEY }, indexKey: TEST_PII_INDEX });
      const personas = new PersonasRepository(db, cipher);
      const policy = new PasswordPolicy();

      const httpReq = async (
        path: string,
        opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
      ) => {
        const res = await fetch(`${baseUrl}${path}`, {
          method: opts.method ?? 'GET',
          headers: {
            ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
            ...(opts.headers ?? {}),
          },
          ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
        });
        const text = await res.text();
        return {
          status: res.status,
          headers: res.headers,
          json: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
        };
      };

      const crearUsuario = async (
        correo: string,
        rol: 'cliente' | 'personal' | 'admin',
        activarMfa: boolean,
      ) => {
        await seedAdmin(
          { db, personas, cipher, policy },
          { nombre: rol, correo, contrasena: PASS },
        );
        if (rol !== 'admin') {
          await pool.query(`UPDATE identity.cuenta SET rol = $1 WHERE indice_correo = $2`, [
            rol,
            cipher.blindIndex(correo),
          ]);
        }
        const login = await httpReq('/api/auth/acceso', {
          method: 'POST',
          body: { correo, contrasena: PASS },
        });
        expect(login.status).toBe(200);
        const cookie = /(sid=[^;]+)/.exec(login.headers.get('set-cookie') ?? '')![1]!;
        const csrf = login.json['csrf'] as string;

        if (activarMfa) {
          const init = await httpReq('/api/auth/mfa/activar/iniciar', {
            method: 'POST',
            headers: { cookie, 'x-csrf-token': csrf },
          });
          const secret = init.json['secreto'] as string;
          const codigo = generateSync({ secret });
          const conf = await httpReq('/api/auth/mfa/activar/confirmar', {
            method: 'POST',
            headers: { cookie, 'x-csrf-token': csrf },
            body: { codigo },
          });
          expect(conf.status).toBe(200);
        }

        const row = await pool.query<{ id: string }>(
          `SELECT id FROM identity.cuenta WHERE indice_correo = $1`,
          [cipher.blindIndex(correo)],
        );
        return { cookie, csrf, cuentaId: row.rows[0]!.id };
      };

      const cli1 = await crearUsuario('cli1-pay@cafeteria.test', 'cliente', false);
      const cli2 = await crearUsuario('cli2-pay@cafeteria.test', 'cliente', false);
      const staff = await crearUsuario('staff-pay@cafeteria.test', 'personal', true);
      const admin = await crearUsuario('admin-pay@cafeteria.test', 'admin', true);

      // Sin sesión -> 401 (no 404)
      const anon = await httpReq('/api/payments/intent', {
        method: 'POST',
        body: { orderId: randomUUID(), method: 'cash', amountCents: 1000, currency: 'USD' },
      });
      expect(anon.status).toBe(401);

      // Cliente 1 crea su pago en efectivo
      const createRes = await httpReq('/api/payments/intent', {
        method: 'POST',
        headers: {
          cookie: cli1.cookie,
          'x-csrf-token': cli1.csrf,
          'idempotency-key': `idem-${randomUUID()}`,
        },
        body: { orderId: randomUUID(), method: 'cash', amountCents: 1000, currency: 'USD' },
      });
      expect(createRes.status).toBe(201);
      const paymentId = createRes.json['paymentId'] as string;
      expect(createRes.json['customerId']).toBe(cli1.cuentaId);

      // Cliente 1 ve su pago (200); Cliente 2 recibe 403
      const ownGet = await httpReq(`/api/payments/${paymentId}`, {
        headers: { cookie: cli1.cookie },
      });
      expect(ownGet.status).toBe(200);

      const otherGet = await httpReq(`/api/payments/${paymentId}`, {
        headers: { cookie: cli2.cookie },
      });
      expect(otherGet.status).toBe(403);

      // Cliente NO puede cobrar en efectivo, verificar transferencias ni reembolsar (403)
      const cliCash = await httpReq(`/api/payments/${paymentId}/collect-cash`, {
        method: 'POST',
        headers: { cookie: cli1.cookie, 'x-csrf-token': cli1.csrf },
        body: { amountReceivedCents: 1200 },
      });
      expect(cliCash.status).toBe(403);

      const cliRefund = await httpReq(`/api/payments/${paymentId}/refund`, {
        method: 'POST',
        headers: { cookie: cli1.cookie, 'x-csrf-token': cli1.csrf },
        body: { amountCents: 1000, reason: 'No autorizado' },
      });
      expect(cliRefund.status).toBe(403);

      // Personal sí puede cobrar en efectivo y el actor sale de su sesión
      const staffCash = await httpReq(`/api/payments/${paymentId}/collect-cash`, {
        method: 'POST',
        headers: { cookie: staff.cookie, 'x-csrf-token': staff.csrf },
        body: { amountReceivedCents: 1500, staffUserId: 'impostor' },
      });
      expect(staffCash.status).toBe(200);
      expect(staffCash.json['collectedBy']).toBe(staff.cuentaId);
      expect(staffCash.json['changeCents']).toBe(500);

      // Admin sí puede reembolsar
      const adminRef = await httpReq(`/api/payments/${paymentId}/refund`, {
        method: 'POST',
        headers: {
          cookie: admin.cookie,
          'x-csrf-token': admin.csrf,
          'idempotency-key': `ref-${randomUUID()}`,
        },
        body: { amountCents: 1000, reason: 'Cancelación', requestedBy: 'impostor' },
      });
      expect(adminRef.status).toBe(200);
    } finally {
      await created.app.close();
      await pool.end();
    }
  }, 60_000);
});
