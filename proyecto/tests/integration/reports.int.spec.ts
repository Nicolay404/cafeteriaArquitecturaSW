import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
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
import { startInfrastructure, type Infrastructure } from './infrastructure.fixture.js';
import { ReportsRepository } from '../../apps/api/src/modules/reportes/repositories/reports.repository.js';
import { AuditRepository } from '../../apps/api/src/modules/reportes/repositories/audit.repository.js';
import { OrderProjectionService } from '../../apps/api/src/modules/reportes/index.js';

const migration070Path = fileURLToPath(
  new URL('../../infra/migrations/070_reports_schema.sql', import.meta.url),
);

describe('Spec #8: Administración, reportes y auditoría (Integration Tests)', () => {
  let infrastructure: Infrastructure;
  let client: Client;
  let reportsRepo: ReportsRepository;
  let auditRepo: AuditRepository;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    client = new Client({ connectionString: infrastructure.databaseUrl });
    await client.connect();

    // Aplicar esquema técnico 001 y migración 070_reports_schema.sql
    const migration070 = readFileSync(migration070Path, 'utf-8');
    await client.query(migration070);

    reportsRepo = new ReportsRepository(client);
    auditRepo = new AuditRepository(client);
  }, 60_000);

  afterAll(async () => {
    await client?.end();
    await infrastructure?.stop();
  });

  describe('Persistencia analítica y consultas de ventas', () => {
    it('ingesta proyecciones sintéticas de pedidos y calcula métricas exactas al centavo', async () => {
      const now = new Date().toISOString();

      await reportsRepo.saveOrderProjection({
        id: 'ord-int-1',
        customerId: 'cust-anon-1',
        paymentMethod: 'card',
        orderStatus: 'delivered',
        totalCents: 1500,
        discountCents: 0,
        promotionId: null,
        holidayName: null,
        createdAt: now,
        deliveredAt: now,
      });

      await reportsRepo.saveOrderProjection({
        id: 'ord-int-2',
        customerId: 'cust-anon-2',
        paymentMethod: 'cash',
        orderStatus: 'delivered',
        totalCents: 2500,
        discountCents: 500,
        promotionId: 'promo-navidad',
        holidayName: 'Navidad',
        createdAt: now,
        deliveredAt: now,
      });

      // Pedido cancelado que DEBE ser excluido de las ventas
      await reportsRepo.saveOrderProjection({
        id: 'ord-int-cancelled',
        customerId: 'cust-anon-3',
        paymentMethod: 'card',
        orderStatus: 'cancelled',
        totalCents: 5000,
        discountCents: 0,
        promotionId: null,
        holidayName: null,
        createdAt: now,
        deliveredAt: now,
      });

      const today = now.slice(0, 10);
      const metrics = await reportsRepo.getSalesMetrics(today, today);

      expect(metrics.totalSalesCents).toBe(4000); // 1500 + 2500
      expect(metrics.totalOrders).toBe(2);
      expect(metrics.averageTicketCents).toBe(2000); // 4000 / 2
      expect(metrics.salesByPaymentMethod).toHaveLength(2);
    });

    it('calcula ranking de productos más vendidos en base a ítems proyectados', async () => {
      const now = new Date().toISOString();

      await reportsRepo.saveOrderItemProjections([
        {
          orderId: 'ord-int-1',
          productId: 'prod-cafe',
          productName: 'Café Americano',
          quantity: 2,
          unitPriceCents: 750,
          totalCents: 1500,
          createdAt: now,
        },
        {
          orderId: 'ord-int-2',
          productId: 'prod-latte',
          productName: 'Café Latte',
          quantity: 3,
          unitPriceCents: 1000,
          totalCents: 3000,
          createdAt: now,
        },
      ]);

      const today = now.slice(0, 10);
      const ranking = await reportsRepo.getTopProducts(today, today, 5);

      expect(ranking).toHaveLength(2);
      expect(ranking[0]?.productId).toBe('prod-latte');
      expect(ranking[0]?.unitsSold).toBe(3);
      expect(ranking[0]?.rankingByUnits).toBe(1);
    });

    it('T032: proyecta eventos públicos de Pedidos idempotentemente en Postgres', async () => {
      const projectionService = new OrderProjectionService(reportsRepo);
      const deliveredAt = '2026-10-15T15:00:00.000Z';

      await projectionService.handleOrderEvent({
        eventId: 'evt-int-created-1',
        eventName: 'pedido.creado',
        payload: {
          orderId: 'ord-evt-1',
          customerId: 'cust-evt-1',
          paymentMethod: 'transfer',
          totalCents: 1800,
          discountCents: 200,
          promotionId: 'promo-otono',
          holidayName: 'Otoño',
          createdAt: '2026-10-15T14:30:00.000Z',
        },
      });
      await projectionService.handleOrderEvent({
        eventId: 'evt-int-paid-1',
        eventName: 'pedido.pagado',
        payload: { orderId: 'ord-evt-1', paymentMethod: 'transfer' },
      });
      await projectionService.handleOrderEvent({
        eventId: 'evt-int-delivered-1',
        eventName: 'pedido.entregado',
        payload: {
          orderId: 'ord-evt-1',
          customerId: 'cust-evt-1',
          paymentMethod: 'transfer',
          totalCents: 1800,
          discountCents: 200,
          deliveredAt,
          items: [
            {
              productId: 'prod-mocca',
              productName: 'Mocca artesanal',
              quantity: 2,
              unitPriceCents: 1000,
              discountCents: 200,
            },
          ],
        },
      });
      // Re-entrega con distinto eventId no duplica ítems ni montos
      await projectionService.handleOrderEvent({
        eventId: 'evt-int-delivered-1-retry',
        eventName: 'pedido.entregado',
        payload: {
          orderId: 'ord-evt-1',
          customerId: 'cust-evt-1',
          paymentMethod: 'transfer',
          totalCents: 1800,
          discountCents: 200,
          deliveredAt,
          items: [
            {
              productId: 'prod-mocca',
              productName: 'Mocca artesanal',
              quantity: 2,
              unitPriceCents: 1000,
              discountCents: 200,
            },
          ],
        },
      });

      const sales = await reportsRepo.getSalesMetrics('2026-10-15', '2026-10-15');
      expect(sales.totalOrders).toBe(1);
      expect(sales.totalSalesCents).toBe(1800);

      const top = await reportsRepo.getTopProducts('2026-10-15', '2026-10-15', 5);
      expect(top).toHaveLength(1);
      expect(top[0]?.unitsSold).toBe(2);
      expect(top[0]?.productName).toBe('Mocca artesanal');
    });
  });

  describe('Auditoría inmutable', () => {
    it('registra evento en reports.audit_log e impide modificación o borrado mediante trigger', async () => {
      const id = await auditRepo.recordAuditLog({
        actorId: 'admin-integration',
        actorRole: 'admin',
        action: 'PRICE_UPDATE',
        entityType: 'product',
        entityId: 'prod-cafe',
        beforeState: { priceCents: 700 },
        afterState: { priceCents: 750 },
        metadata: { source: 'integration_test' },
      });

      expect(id).toBeDefined();

      const queryRes = await auditRepo.queryAuditLogs({
        actorId: 'admin-integration',
        action: 'PRICE_UPDATE',
      });
      expect(queryRes.totalCount).toBeGreaterThanOrEqual(1);

      // Intento de UPDATE DEBE ser rechazado por el trigger PostgreSQL
      await expect(
        client.query(`UPDATE reports.audit_log SET action = 'ALTERED' WHERE id = $1`, [id]),
      ).rejects.toThrow('Audit log entries are immutable and cannot be updated or deleted');

      // Intento de DELETE DEBE ser rechazado por el trigger PostgreSQL
      await expect(
        client.query(`DELETE FROM reports.audit_log WHERE id = $1`, [id]),
      ).rejects.toThrow('Audit log entries are immutable and cannot be updated or deleted');
    });
  });

  describe('Configuración operativa', () => {
    it('permite consultar y actualizar parámetros operativos en caliente', async () => {
      const updated = await auditRepo.updateOperationalConfig(
        'payments.cash.max_pending_orders',
        5,
        'Límite para temporada alta',
        'admin-integration',
      );

      expect(updated.configKey).toBe('payments.cash.max_pending_orders');
      expect(updated.configValue).toBe(5);

      const retrieved = await auditRepo.getOperationalConfigByKey(
        'payments.cash.max_pending_orders',
      );
      expect(retrieved?.configValue).toBe(5);
    });
  });

  describe('T023-T026: Seguridad por sesión real y registro en app.ts', () => {
    const TEST_PII_KEY = 'solo_pruebas_locales_clave_pii_version_1';
    const TEST_PII_INDEX = 'solo_pruebas_locales_clave_indice_correo';
    const TEST_SESSION_SECRET = 'solo_pruebas_locales_secreto_de_sesion';
    const ADMIN_PASS = 'taza caliente con aroma de sierra azul';
    const STAFF_PASS = 'tostado medio para jornada matutina';
    const CLIENT_PASS = 'grano suave de altura con canela fresca';

    let baseUrl: string;
    let closeApp: () => Promise<void>;
    let adminCookie: string;
    let adminCsrf: string;
    let adminCuentaId: string;
    let adminNoMfaCookie: string;
    let staffCookie: string;
    let staffCsrf: string;
    let clientCookie: string;
    let clientCsrf: string;

    async function httpReq(
      path: string,
      opts: {
        method?: string;
        body?: unknown;
        headers?: Record<string, string>;
      } = {},
    ) {
      const res = await fetch(`${baseUrl}${path}`, {
        method: opts.method ?? 'GET',
        headers: {
          ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(opts.headers ?? {}),
        },
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      });
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        json = {};
      }
      return { status: res.status, headers: res.headers, text, json };
    }

    beforeAll(async () => {
      const { pool, databaseUrl } = await freshMigratedDatabase(infrastructure);
      const flagsPrefix = `cafeteria:test:rep:${randomUUID()}:flags`;

      const created = await createApp({
        appEnv: 'local',
        version: 'rep-sec-test',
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
      });
      await created.app.listen(0, '127.0.0.1');
      baseUrl = await created.app.getUrl();
      closeApp = async () => {
        await created.app.close();
        await pool.end();
      };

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

      const loginAndMfa = async (correo: string, contrasena: string, activateMfa: boolean) => {
        const login = await httpReq('/api/auth/acceso', {
          method: 'POST',
          body: { correo, contrasena },
        });
        expect(login.status).toBe(200);
        const cookie = /(sid=[^;]+)/.exec(login.headers.get('set-cookie') ?? '')![1]!;
        const csrf = login.json['csrf'] as string;

        if (activateMfa) {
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

      // 1. Admin con MFA verificado
      const adminEmail = 'admin-rep@cafeteria.test';
      await seedAdmin(
        { db, personas, cipher, policy },
        { nombre: 'Admin Reportes', correo: adminEmail, contrasena: ADMIN_PASS },
      );
      const adminAuth = await loginAndMfa(adminEmail, ADMIN_PASS, true);
      adminCookie = adminAuth.cookie;
      adminCsrf = adminAuth.csrf;
      adminCuentaId = adminAuth.cuentaId;

      // 2. Admin sin MFA verificado
      const adminNoMfaEmail = 'admin-nomfa@cafeteria.test';
      await seedAdmin(
        { db, personas, cipher, policy },
        { nombre: 'Admin Sin MFA', correo: adminNoMfaEmail, contrasena: ADMIN_PASS },
      );
      const adminNoMfaAuth = await loginAndMfa(adminNoMfaEmail, ADMIN_PASS, false);
      adminNoMfaCookie = adminNoMfaAuth.cookie;

      // 3. Personal con MFA verificado
      const staffEmail = 'personal-rep@cafeteria.test';
      await seedAdmin(
        { db, personas, cipher, policy },
        { nombre: 'Personal Reportes', correo: staffEmail, contrasena: STAFF_PASS },
      );
      await pool.query(`UPDATE identity.cuenta SET rol = 'personal' WHERE indice_correo = $1`, [
        cipher.blindIndex(staffEmail),
      ]);
      const staffAuth = await loginAndMfa(staffEmail, STAFF_PASS, true);
      staffCookie = staffAuth.cookie;
      staffCsrf = staffAuth.csrf;

      // 4. Cliente autenticado
      const clientEmail = 'cliente-rep@cafeteria.test';
      await seedAdmin(
        { db, personas, cipher, policy },
        { nombre: 'Cliente Reportes', correo: clientEmail, contrasena: CLIENT_PASS },
      );
      await pool.query(`UPDATE identity.cuenta SET rol = 'cliente' WHERE indice_correo = $1`, [
        cipher.blindIndex(clientEmail),
      ]);
      const clientAuth = await loginAndMfa(clientEmail, CLIENT_PASS, false);
      clientCookie = clientAuth.cookie;
      clientCsrf = clientAuth.csrf;
    }, 60_000);

    afterAll(async () => {
      await closeApp?.();
    });

    it('rechaza con 401 sin cookie de sesión incluso si se envía x-user-role: admin (y nunca responde 404)', async () => {
      const spoofHeaders = { 'x-user-role': 'admin', 'x-actor-id': 'impostor' };

      const routes: Array<{ method: string; path: string; body?: unknown }> = [
        { method: 'GET', path: '/api/admin/overview' },
        { method: 'GET', path: '/api/admin/reports/sales?from=2026-11-01&to=2026-11-07' },
        { method: 'GET', path: '/api/admin/reports/top-products?from=2026-11-01&to=2026-11-07' },
        { method: 'GET', path: '/api/admin/reports/promotions?from=2026-11-01&to=2026-11-07' },
        {
          method: 'GET',
          path: '/api/admin/reports/export?type=sales&from=2026-11-01&to=2026-11-07&format=csv',
        },
        { method: 'GET', path: '/api/admin/audit' },
        {
          method: 'POST',
          path: '/api/admin/audit',
          body: { action: 'SPOOF', entityType: 'config', entityId: 'k1' },
        },
        { method: 'GET', path: '/api/admin/config' },
        {
          method: 'PUT',
          path: '/api/admin/config/payments.cash.max_pending_orders',
          body: { value: 99 },
        },
      ];

      for (const route of routes) {
        const res = await httpReq(route.path, {
          method: route.method,
          body: route.body,
          headers: spoofHeaders,
        });
        expect(res.status).toBe(401);
      }
    });

    it('rechaza con 403 a admin sin MFA, a personal y a cliente aunque envíen x-user-role: admin', async () => {
      const noMfaRes = await httpReq('/api/admin/overview', {
        headers: { cookie: adminNoMfaCookie, 'x-user-role': 'admin' },
      });
      expect(noMfaRes.status).toBe(403);
      expect(noMfaRes.json['codigo']).toBe('mfa_requerido');

      const staffRes = await httpReq('/api/admin/overview', {
        headers: { cookie: staffCookie, 'x-csrf-token': staffCsrf, 'x-user-role': 'admin' },
      });
      expect(staffRes.status).toBe(403);
      expect(staffRes.json['codigo']).toBe('rol_no_permitido');

      const clientRes = await httpReq('/api/admin/audit', {
        headers: { cookie: clientCookie, 'x-csrf-token': clientCsrf, 'x-user-role': 'admin' },
      });
      expect(clientRes.status).toBe(403);
      expect(clientRes.json['codigo']).toBe('rol_no_permitido');
    });

    it('permite acceso real a todas las rutas con sesión de admin con MFA y deriva el autor desde la sesión', async () => {
      const adminHeaders = {
        cookie: adminCookie,
        'x-csrf-token': adminCsrf,
        'x-actor-id': 'impostor-header',
        'x-user-role': 'system',
      };

      // Rutas de lectura montadas en app.ts
      const overview = await httpReq('/api/admin/overview', { headers: adminHeaders });
      expect(overview.status).toBe(200);

      const sales = await httpReq('/api/admin/reports/sales?from=2026-11-01&to=2026-11-07', {
        headers: adminHeaders,
      });
      expect(sales.status).toBe(200);

      const csvRes = await httpReq(
        '/api/admin/reports/export?type=sales&from=2026-11-01&to=2026-11-07&format=csv',
        { headers: adminHeaders },
      );
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get('content-type')).toContain('text/csv');
      expect(csvRes.headers.get('x-content-type-options')).toBe('nosniff');

      // POST /api/admin/audit: ignora x-actor-id y body.actorId; usa cuentaId de la sesión
      const createAudit = await httpReq('/api/admin/audit', {
        method: 'POST',
        headers: adminHeaders,
        body: {
          actorId: 'impostor-body',
          actorRole: 'system',
          action: 'MANUAL_REVIEW',
          entityType: 'order',
          entityId: 'ord-sec-1',
        },
      });
      expect(createAudit.status).toBe(201);

      const auditList = await httpReq('/api/admin/audit?action=MANUAL_REVIEW', {
        headers: adminHeaders,
      });
      expect(auditList.status).toBe(200);
      const entries = auditList.json['entries'] as Array<{
        actorId: string;
        actorRole: string;
        entityId: string;
      }>;
      expect(entries.length).toBeGreaterThanOrEqual(1);
      expect(entries[0]?.actorId).toBe(adminCuentaId);
      expect(entries[0]?.actorRole).toBe('admin');

      // PUT /api/admin/config/:key: ignora x-actor-id y registra autor real de la sesión
      const updateCfg = await httpReq('/api/admin/config/payments.cash.max_pending_orders', {
        method: 'PUT',
        headers: adminHeaders,
        body: { value: 6, description: 'Actualizado con sesión real' },
      });
      expect(updateCfg.status).toBe(200);
      expect(updateCfg.json['updatedBy']).toBe(adminCuentaId);

      const cfgAudit = await httpReq('/api/admin/audit?action=CONFIG_UPDATE', {
        headers: adminHeaders,
      });
      expect(cfgAudit.status).toBe(200);
      const cfgEntries = cfgAudit.json['entries'] as Array<{
        actorId: string;
        actorRole: string;
      }>;
      expect(cfgEntries[0]?.actorId).toBe(adminCuentaId);
      expect(cfgEntries[0]?.actorRole).toBe('admin');
    });
  });
});
