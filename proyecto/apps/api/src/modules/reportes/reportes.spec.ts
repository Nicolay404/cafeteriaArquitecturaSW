import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  BadRequestException,
  ForbiddenException,
  Module,
  NotFoundException,
  UnauthorizedException,
  type ExecutionContext,
  type INestApplication,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AdminGuard } from './guards/admin.guard.js';
import { ReportsRepository, type DbClient } from './repositories/reports.repository.js';
import { AuditRepository } from './repositories/audit.repository.js';
import { SalesReportService } from './services/sales-report.service.js';
import { AuditService } from './services/audit.service.js';
import { AdminConfigService } from './services/admin-config.service.js';
import { CsvExporterService } from './services/csv-exporter.service.js';
import { OrderProjectionService } from './services/order-projection.service.js';
import { ReportsController, type HttpResponseLike } from './controllers/reports.controller.js';
import { AuditController } from './controllers/audit.controller.js';
import { AdminConfigController } from './controllers/admin-config.controller.js';
import { ReportesModule } from './reportes.module.js';
import type { ActorRole } from '../../../../../packages/contracts/src/index.js';
import {
  buildIdentidadModule,
  type GuardedRequest,
  type IdentidadDeps,
  type SecurityEvents,
} from '../identidad/index.js';

const makeSession = (
  cuentaId: string,
  rol: 'cliente' | 'personal' | 'admin' = 'admin',
  mfaVerificado = true,
  csrf = 'csrf-token',
): NonNullable<GuardedRequest['sesion']> => ({
  cuentaId,
  rol,
  mfaVerificado,
  csrf,
  creadaEn: Date.now(),
  autenticadoEn: Date.now(),
});

const makeAdminRequest = (
  cuentaId = 'admin-session-1',
  headers: Record<string, string> = {},
): GuardedRequest => ({
  method: 'POST',
  headers,
  sesion: makeSession(cuentaId),
});

type MockAsyncFn = jest.Mock<(...args: unknown[]) => Promise<unknown>>;
const mockFn = (): MockAsyncFn => jest.fn<(...args: unknown[]) => Promise<unknown>>();

describe('Módulo Reportes y Administración - Spec #8 (Comprehensive Unit Tests)', () => {
  let mockReportsRepo: { [K in keyof ReportsRepository]: MockAsyncFn };
  let mockAuditRepo: { [K in keyof AuditRepository]: MockAsyncFn };
  let csvExporter: CsvExporterService;
  let salesReportService: SalesReportService;
  let auditService: AuditService;
  let configService: AdminConfigService;
  let reportsController: ReportsController;
  let auditController: AuditController;
  let configController: AdminConfigController;
  let adminGuard: AdminGuard;

  beforeEach(() => {
    mockReportsRepo = {
      getSalesMetrics: mockFn().mockResolvedValue({
        from: '2026-11-01',
        to: '2026-11-07',
        totalSalesCents: 50000,
        totalOrders: 20,
        averageTicketCents: 2500,
        salesByDay: [
          { date: '2026-11-01', totalCents: 50000, totalOrders: 20, averageTicketCents: 2500 },
        ],
        salesByPaymentMethod: [
          { method: 'card', totalCents: 30000, totalOrders: 12, percentage: 60.0 },
          { method: 'cash', totalCents: 20000, totalOrders: 8, percentage: 40.0 },
        ],
      }),
      getTopProducts: mockFn().mockResolvedValue([
        {
          productId: 'prod-1',
          productName: 'Café Latte',
          unitsSold: 80,
          totalCents: 24000,
          rankingByUnits: 1,
          rankingByRevenue: 1,
        },
      ]),
      getPromotionMetrics: mockFn().mockResolvedValue([
        {
          promotionId: 'promo-1',
          promotionName: 'Promoción promo-1',
          holidayName: 'Navidad',
          timesUsed: 15,
          totalDiscountCents: 3000,
          associatedSalesCents: 15000,
          couponLimit: null,
          remainingUses: null,
        },
      ]),
      getTodayOverview: mockFn().mockResolvedValue({
        todaySalesCents: 15000,
        todayOrdersDelivered: 10,
        ordersInProgress: 4,
        pendingTransferVerifications: 2,
      }),
      saveOrderProjection: mockFn().mockResolvedValue(undefined),
      updateOrderProjectionStatus: mockFn().mockResolvedValue(undefined),
      replaceOrderItemProjections: mockFn().mockResolvedValue(undefined),
      saveOrderItemProjections: mockFn().mockResolvedValue(undefined),
    } as unknown as { [K in keyof ReportsRepository]: MockAsyncFn };

    mockAuditRepo = {
      recordAuditLog: mockFn().mockResolvedValue('audit-uuid-1'),
      queryAuditLogs: mockFn().mockResolvedValue({
        totalCount: 1,
        entries: [
          {
            id: 'audit-uuid-1',
            timestamp: '2026-11-18T10:00:00Z',
            actorId: 'admin-1',
            actorRole: 'admin',
            action: 'CONFIG_UPDATE',
            entityType: 'config',
            entityId: 'payments.cash.max_pending_orders',
            beforeState: { value: 2 },
            afterState: { value: 3 },
            metadata: null,
          },
        ],
      }),
      getOperationalConfig: mockFn().mockResolvedValue([
        {
          configKey: 'payments.cash.max_pending_orders',
          configValue: 2,
          description: 'Límite',
          updatedBy: 'system',
          updatedAt: '2026-11-18T10:00:00Z',
        },
      ]),
      getOperationalConfigByKey: mockFn().mockImplementation((...args: unknown[]) => {
        const key = args[0] as string;
        if (key === 'payments.cash.max_pending_orders') {
          return Promise.resolve({
            configKey: key,
            configValue: 2,
            description: 'Límite',
            updatedBy: 'system',
            updatedAt: '2026-11-18T10:00:00Z',
          });
        }
        return Promise.resolve(null);
      }),
      updateOperationalConfig: mockFn().mockImplementation((...args: unknown[]) => {
        const key = args[0] as string;
        const value = args[1];
        const description = args[2] as string;
        const updatedBy = args[3] as string;
        return Promise.resolve({
          configKey: key,
          configValue: value,
          description,
          updatedBy,
          updatedAt: new Date().toISOString(),
        });
      }),
    } as unknown as { [K in keyof AuditRepository]: MockAsyncFn };

    csvExporter = new CsvExporterService();
    salesReportService = new SalesReportService(
      mockReportsRepo as unknown as ReportsRepository,
      csvExporter,
    );
    auditService = new AuditService(mockAuditRepo as unknown as AuditRepository);
    configService = new AdminConfigService(
      mockAuditRepo as unknown as AuditRepository,
      auditService,
    );

    reportsController = new ReportsController(salesReportService);
    auditController = new AuditController(auditService);
    configController = new AdminConfigController(configService);
    adminGuard = new AdminGuard();
  });

  describe('AdminGuard (RBAC & Control de acceso por sesión real)', () => {
    const makeContext = (
      sesion?: GuardedRequest['sesion'],
      headers: Record<string, string> = {},
    ): ExecutionContext =>
      ({
        switchToHttp: () => ({
          getRequest: (): GuardedRequest => ({
            method: 'GET',
            headers,
            ...(sesion ? { sesion } : {}),
          }),
        }),
      }) as unknown as ExecutionContext;

    it('permite el acceso cuando la sesión real tiene rol admin y MFA verificado', () => {
      const ctx = makeContext(makeAdminRequest().sesion);
      expect(adminGuard.canActivate(ctx)).toBe(true);
    });

    it('rechaza con UnauthorizedException aunque se envíe x-user-role: admin sin sesión', () => {
      const ctx = makeContext(undefined, { 'x-user-role': 'admin' });
      expect(() => adminGuard.canActivate(ctx)).toThrow(UnauthorizedException);
    });

    it('lanza UnauthorizedException si no existe sesión autenticada', () => {
      const ctx = makeContext(undefined, {});
      expect(() => adminGuard.canActivate(ctx)).toThrow(UnauthorizedException);
    });

    it('lanza ForbiddenException si el rol de sesión es personal o cliente', () => {
      const personalCtx = makeContext(makeSession('staff-1', 'personal', true, 'c'), {
        'x-user-role': 'admin',
      });
      expect(() => adminGuard.canActivate(personalCtx)).toThrow(ForbiddenException);

      const clienteCtx = makeContext(makeSession('cliente-1', 'cliente', true, 'c'));
      expect(() => adminGuard.canActivate(clienteCtx)).toThrow(ForbiddenException);
    });

    it('lanza ForbiddenException si el administrador no tiene MFA verificado', () => {
      const ctx = makeContext(makeSession('admin-sin-mfa', 'admin', false, 'c'));
      expect(() => adminGuard.canActivate(ctx)).toThrow(ForbiddenException);
    });
  });

  describe('US1: Reportes de Ventas y Productos', () => {
    it('consulta ventas y retorna métricas agregadas', async () => {
      const res = await reportsController.getSalesReport('2026-11-01', '2026-11-07', 'card');
      expect(res.totalSalesCents).toBe(50000);
      expect(res.totalOrders).toBe(20);
      expect(res.averageTicketCents).toBe(2500);
      expect(mockReportsRepo.getSalesMetrics).toHaveBeenCalledWith(
        '2026-11-01',
        '2026-11-07',
        'card',
      );
    });

    it('consulta ranking de productos más vendidos', async () => {
      const res = await reportsController.getTopProducts('2026-11-01', '2026-11-07', '10');
      expect(res.products).toHaveLength(1);
      expect(res.products[0]?.productName).toBe('Café Latte');
    });

    it('exporta reporte de ventas a CSV mediante respuesta HTTP', async () => {
      const mockRes: HttpResponseLike = {
        setHeader: jest.fn<(...args: unknown[]) => void>(),
        status: jest
          .fn<(...args: unknown[]) => { send(body: string | Buffer): void }>()
          .mockReturnValue({
            send: jest.fn<(...args: unknown[]) => void>(),
          }),
      };

      await reportsController.exportReport('sales', '2026-11-01', '2026-11-07', 'csv', mockRes);

      expect(mockRes.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv; charset=utf-8');
      expect(mockRes.status).toHaveBeenCalledWith(200);
    });

    it('valida límites de ranking de productos', async () => {
      await expect(
        salesReportService.getTopProducts({ from: '2026-11-01', to: '2026-11-07', limit: 0 }),
      ).rejects.toThrow(BadRequestException);
    });

    it('SalesReportService valida parámetros de fecha en getSalesReport', async () => {
      await expect(
        salesReportService.getSalesReport({ from: '', to: '2026-11-07' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        salesReportService.getSalesReport({ from: 'inv', to: '2026-11-07' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        salesReportService.getSalesReport({ from: '2026-11-10', to: '2026-11-01' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('SalesReportService exporta top-products y promotions, y rechaza formatos inválidos', async () => {
      const topCsv = await salesReportService.exportReport({
        type: 'top-products',
        from: '2026-11-01',
        to: '2026-11-07',
        format: 'csv',
      });
      expect(topCsv.filename).toContain('top-products');
      expect(topCsv.csvContent).toContain('RANKING DE PRODUCTOS MAS VENDIDOS');

      const promoCsv = await salesReportService.exportReport({
        type: 'promotions',
        from: '2026-11-01',
        to: '2026-11-07',
        format: 'csv',
      });
      expect(promoCsv.filename).toContain('promotions');
      expect(promoCsv.csvContent).toContain('REPORTE DE USO DE PROMOCIONES');

      await expect(
        salesReportService.exportReport({
          type: 'sales',
          from: '2026-11-01',
          to: '2026-11-07',
          format: 'json' as unknown as 'csv',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        salesReportService.exportReport({
          type: 'otro' as unknown as 'sales',
          from: '2026-11-01',
          to: '2026-11-07',
          format: 'csv',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('US2: Reportes de Promociones', () => {
    it('consulta efectividad de promociones por festividad', async () => {
      const res = await reportsController.getPromotionsReport(
        '2026-11-01',
        '2026-11-07',
        'Navidad',
      );
      expect(res.promotions).toHaveLength(1);
      expect(res.promotions[0]?.holidayName).toBe('Navidad');
    });
  });

  describe('US3: Auditoría inmutable', () => {
    it('consulta logs de auditoría mediante AuditController', async () => {
      const res = await auditController.queryAudit(
        '2026-11-01',
        '2026-11-18',
        'admin-1',
        'config',
        'CONFIG_UPDATE',
        '10',
        '0',
      );
      expect(res.totalCount).toBe(1);
      expect(res.entries[0]?.action).toBe('CONFIG_UPDATE');
    });

    it('registra evento de auditoría usando el autor real de la sesión e ignorando x-actor-id o body.actorId', async () => {
      const res = await auditController.recordAudit(
        {
          actorId: 'suplantado-body',
          actorRole: 'system',
          action: 'PRICE_UPDATE',
          entityType: 'product',
          entityId: 'prod-1',
          beforeState: { priceCents: 200 },
          afterState: { priceCents: 250 },
        },
        makeAdminRequest('admin-real-42', {
          'x-actor-id': 'suplantado-header',
          'x-user-role': 'system',
        }),
      );
      expect(res.id).toBe('audit-uuid-1');
      expect(mockAuditRepo.recordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 'admin-real-42',
          actorRole: 'admin',
          action: 'PRICE_UPDATE',
        }),
      );
    });

    it('rechaza registrar auditoría sin sesión autenticada', async () => {
      await expect(
        auditController.recordAudit(
          {
            action: 'PRICE_UPDATE',
            entityType: 'product',
            entityId: 'prod-1',
          },
          { method: 'POST', headers: { 'x-actor-id': 'impostor' } },
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('AuditService valida campos obligatorios y roles', async () => {
      await expect(
        auditService.recordEvent({
          actorId: '',
          actorRole: 'admin',
          action: 'ACT',
          entityType: 'ent',
          entityId: 'id',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        auditService.recordEvent({
          actorId: 'user',
          actorRole: 'otro' as unknown as ActorRole,
          action: 'ACT',
          entityType: 'ent',
          entityId: 'id',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('AuditService valida rangos de fecha y límites en queryAuditLogs', async () => {
      await expect(
        auditService.queryAuditLogs({ from: '2026-11-20', to: '2026-11-10' }),
      ).rejects.toThrow(BadRequestException);
      await expect(auditService.queryAuditLogs({ limit: 0 })).rejects.toThrow(BadRequestException);
      await expect(auditService.queryAuditLogs({ limit: 300 })).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('US4: Configuración operativa y Resumen diario', () => {
    it('lista y obtiene parámetros operativos', async () => {
      const list = await configController.listConfig();
      expect(list).toHaveLength(1);

      const item = await configController.getConfig('payments.cash.max_pending_orders');
      expect(item.configKey).toBe('payments.cash.max_pending_orders');
    });

    it('actualiza parámetro y audita la acción usando el autor real de la sesión', async () => {
      const updated = await configController.updateConfig(
        'payments.cash.max_pending_orders',
        { value: 4, description: 'Límite nuevo' },
        makeAdminRequest('admin-real-99', {
          'x-actor-id': 'suplantado-header',
          'x-user-role': 'system',
        }),
      );
      expect(updated.configValue).toBe(4);
      expect(updated.updatedBy).toBe('admin-real-99');
      expect(mockAuditRepo.recordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 'admin-real-99',
          actorRole: 'admin',
          action: 'CONFIG_UPDATE',
        }),
      );
    });

    it('rechaza actualizar configuración sin sesión autenticada', async () => {
      await expect(
        configController.updateConfig(
          'payments.cash.max_pending_orders',
          { value: 4, description: 'Sin sesión' },
          { method: 'PUT', headers: { 'x-actor-id': 'impostor' } },
        ),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('obtiene resumen del día mediante overview', async () => {
      const overview = await reportsController.getOverview();
      expect(overview.todaySalesCents).toBe(15000);
      expect(overview.todayOrdersDelivered).toBe(10);
      expect(overview.ordersInProgress).toBe(4);
      expect(overview.pendingTransferVerifications).toBe(2);
    });

    it('AdminConfigService valida existencia y parámetros', async () => {
      await expect(configService.getConfigByKey('inexistente')).rejects.toThrow(NotFoundException);
      await expect(configService.updateConfig('', 5, 'd', 'u')).rejects.toThrow(
        BadRequestException,
      );
      await expect(configService.updateConfig('k', undefined, 'd', 'u')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('CsvExporterService (Cobertura de ramas)', () => {
    it('sanitiza celdas con caracteres de fórmula y especiales', () => {
      expect(csvExporter.sanitizeField('=2+2')).toBe("'=2+2");
      expect(csvExporter.sanitizeField('+593')).toBe("'+593");
      expect(csvExporter.sanitizeField('-10')).toBe("'-10");
      expect(csvExporter.sanitizeField('@mention')).toBe("'@mention");
      expect(csvExporter.sanitizeField('\tindent')).toBe("'\tindent");
      expect(csvExporter.sanitizeField(null)).toBe('');
      expect(csvExporter.sanitizeField(undefined)).toBe('');
      expect(csvExporter.sanitizeField(123)).toBe('123');
      expect(csvExporter.sanitizeField('texto con, coma')).toBe('"texto con, coma"');
      expect(csvExporter.sanitizeField('texto con "comillas"')).toBe('"texto con ""comillas"""');
    });

    it('exporta ventas con totalSalesCents igual a cero', () => {
      const csv = csvExporter.exportSales({
        from: '2026-11-01',
        to: '2026-11-01',
        totalSalesCents: 0,
        totalOrders: 0,
        averageTicketCents: 0,
        salesByDay: [],
        salesByPaymentMethod: [{ method: 'card', totalCents: 0, totalOrders: 0, percentage: 0 }],
      });
      expect(csv).toContain('Ventas Totales (USD),0.00');
    });
  });

  describe('ReportsRepository & AuditRepository con DbClient mock', () => {
    it('ReportsRepository ejecuta consultas SQL de métricas, rankings y proyecciones', async () => {
      const mockDb: DbClient = {
        query: mockFn().mockImplementation((...args: unknown[]) => {
          const text = args[0] as string;
          if (
            text.includes('COALESCE(SUM(total_cents), 0)::BIGINT AS "totalSalesCents"') ||
            text.includes('todaySalesCents')
          ) {
            return Promise.resolve({
              rows: [
                {
                  totalSalesCents: '10000',
                  todaySalesCents: '10000',
                  totalOrders: 5,
                  todayOrdersDelivered: 5,
                },
              ],
              rowCount: 1,
            });
          }
          if (text.includes('TO_CHAR(delivered_at')) {
            return Promise.resolve({
              rows: [{ date: '2026-11-01', totalCents: '10000', totalOrders: 5 }],
              rowCount: 1,
            });
          }
          if (text.includes('payment_method AS "method"')) {
            return Promise.resolve({
              rows: [{ method: 'card', totalCents: '10000', totalOrders: 5 }],
              rowCount: 1,
            });
          }
          if (text.includes('reports.order_item_projection i')) {
            return Promise.resolve({
              rows: [
                { productId: 'p1', productName: 'Prod 1', unitsSold: 10, totalCents: '2000' },
                { productId: 'p2', productName: 'Prod 2', unitsSold: 5, totalCents: '3000' },
              ],
              rowCount: 2,
            });
          }
          if (text.includes("COALESCE(promotion_id, 'sin_promo')")) {
            return Promise.resolve({
              rows: [
                {
                  promotionId: 'p1',
                  holidayName: 'Navidad',
                  timesUsed: 4,
                  totalDiscountCents: '800',
                  associatedSalesCents: '4000',
                },
              ],
              rowCount: 1,
            });
          }
          if (text.includes('COUNT(*) FILTER')) {
            return Promise.resolve({
              rows: [{ inProgress: 2, pendingVerif: 1 }],
              rowCount: 1,
            });
          }
          return Promise.resolve({ rows: [], rowCount: 0 });
        }) as unknown as DbClient['query'],
      };

      const repo = new ReportsRepository(mockDb);

      const sales = await repo.getSalesMetrics('2026-11-01', '2026-11-07', 'card');
      expect(sales.totalSalesCents).toBe(10000);
      expect(sales.totalOrders).toBe(5);

      const top = await repo.getTopProducts('2026-11-01', '2026-11-07', 5);
      expect(top).toHaveLength(2);
      expect(top[0]?.rankingByUnits).toBe(1);

      const promos = await repo.getPromotionMetrics('2026-11-01', '2026-11-07', 'Navidad');
      expect(promos).toHaveLength(1);

      const overview = await repo.getTodayOverview();
      expect(overview.todaySalesCents).toBe(10000);

      await repo.saveOrderProjection({
        id: 'ord-1',
        customerId: 'cust-1',
        paymentMethod: 'card',
        orderStatus: 'delivered',
        totalCents: 2000,
        discountCents: 0,
        promotionId: null,
        holidayName: null,
        createdAt: '2026-11-18',
        deliveredAt: '2026-11-18',
      });

      await repo.saveOrderItemProjections([
        {
          orderId: 'ord-1',
          productId: 'prod-1',
          productName: 'Café',
          quantity: 1,
          unitPriceCents: 2000,
          totalCents: 2000,
          createdAt: '2026-11-18',
        },
      ]);
    });

    it('AuditRepository ejecuta consultas SQL de auditoría y configuración', async () => {
      const mockDb: DbClient = {
        query: mockFn().mockImplementation((...args: unknown[]) => {
          const text = args[0] as string;
          if (text.includes('INSERT INTO reports.audit_log')) {
            return Promise.resolve({ rows: [{ id: 'audit-generated-id' }], rowCount: 1 });
          }
          if (text.includes('SELECT COUNT(*)::INT AS "total" FROM reports.audit_log')) {
            return Promise.resolve({ rows: [{ total: 1 }], rowCount: 1 });
          }
          if (text.includes('SELECT') && text.includes('FROM reports.audit_log')) {
            return Promise.resolve({
              rows: [
                {
                  id: 'audit-1',
                  timestamp: '2026-11-18',
                  actorId: 'adm',
                  actorRole: 'admin',
                  action: 'PRICE_UPDATE',
                  entityType: 'product',
                  entityId: 'p1',
                  beforeState: null,
                  afterState: null,
                  metadata: null,
                },
              ],
              rowCount: 1,
            });
          }
          if (text.includes('reports.operational_config')) {
            return Promise.resolve({
              rows: [
                {
                  configKey: 'k',
                  configValue: 'v',
                  description: 'd',
                  updatedBy: 'u',
                  updatedAt: '2026',
                },
              ],
              rowCount: 1,
            });
          }
          return Promise.resolve({ rows: [], rowCount: 0 });
        }) as unknown as DbClient['query'],
      };

      const repo = new AuditRepository(mockDb);

      const id = await repo.recordAuditLog({
        actorId: 'adm',
        actorRole: 'admin',
        action: 'PRICE_UPDATE',
        entityType: 'product',
        entityId: 'p1',
        beforeState: { price: 100 },
        afterState: { price: 150 },
        metadata: { ip: '127.0.0.1' },
      });
      expect(id).toBe('audit-generated-id');

      const logs = await repo.queryAuditLogs({
        from: '2026-11-01',
        to: '2026-11-18',
        actorId: 'adm',
        entityType: 'product',
        action: 'PRICE_UPDATE',
        limit: 10,
        offset: 0,
      });
      expect(logs.totalCount).toBe(1);

      const allConfig = await repo.getOperationalConfig();
      expect(allConfig).toHaveLength(1);

      const oneConfig = await repo.getOperationalConfigByKey('k');
      expect(oneConfig?.configKey).toBe('k');

      const updated = await repo.updateOperationalConfig('k', 'v2', 'd2', 'adm');
      expect(updated.configKey).toBe('k');
    });
  });

  describe('ReportesModule.register', () => {
    it('registra el módulo dinámicamente con controladores y proveedores exportados', () => {
      const mockDb: DbClient = {
        query: mockFn().mockResolvedValue({ rows: [] }) as unknown as DbClient['query'],
      };
      const dynModule = ReportesModule.register({ db: mockDb });

      expect(dynModule.module).toBe(ReportesModule);
      expect(dynModule.controllers).toBeDefined();
      expect(dynModule.providers).toHaveLength(8);
      expect(dynModule.exports).toHaveLength(6);
    });
  });

  describe('HTTP real con IdentidadModule + ReportesModule (cableado y sesión real)', () => {
    let app: INestApplication;
    let baseUrl: string;
    const insertedAudit: Array<unknown[]> = [];

    const sessionsByToken = new Map<string, NonNullable<GuardedRequest['sesion']>>([
      ['tok-admin', makeSession('admin-real-uuid', 'admin', true, 'csrf-admin')],
      ['tok-admin-nomfa', makeSession('admin-nomfa-uuid', 'admin', false, 'csrf-nomfa')],
      ['tok-personal', makeSession('staff-uuid', 'personal', true, 'csrf-staff')],
    ]);

    beforeAll(async () => {
      const fakeDb: DbClient = {
        query: (async (sql: string, params?: unknown[]) => {
          if (sql.includes('INSERT INTO reports.audit_log')) {
            insertedAudit.push(params ?? []);
            return { rows: [{ id: 'audit-http-1' }] };
          }
          if (sql.includes('FROM reports.operational_config WHERE config_key')) {
            return {
              rows: [
                {
                  configKey: 'payments.cash.max_pending_orders',
                  configValue: 2,
                  description: 'Límite',
                  updatedBy: 'system',
                  updatedAt: '2026-11-18T10:00:00Z',
                },
              ],
            };
          }
          if (sql.includes('INSERT INTO reports.operational_config')) {
            return {
              rows: [
                {
                  configKey: params?.[0],
                  configValue: JSON.parse(String(params?.[1] ?? 'null')),
                  description: params?.[2],
                  updatedBy: params?.[3],
                  updatedAt: '2026-11-18T11:00:00Z',
                },
              ],
            };
          }
          if (sql.includes('FROM reports.order_projection')) {
            return {
              rows: [
                {
                  today_sales_cents: '1500',
                  today_orders_delivered: '1',
                  orders_in_progress: '0',
                  pending_transfer_verifications: '0',
                },
              ],
            };
          }
          return { rows: [] };
        }) as unknown as DbClient['query'],
      };

      const identidad = buildIdentidadModule({
        cookieSecure: false,
        isEnabled: async () => true,
        events: { record: async () => undefined },
        sessions: {
          get: async (token?: string) => (token ? (sessionsByToken.get(token) ?? null) : null),
          verifyCsrf: (s: NonNullable<GuardedRequest['sesion']>, token?: string) =>
            token !== undefined && token === s.csrf,
        },
      } as unknown as IdentidadDeps & { events: SecurityEvents });

      @Module({ imports: [identidad, ReportesModule.register({ db: fakeDb })] })
      class ReportsHttpModule {}

      app = await NestFactory.create(ReportsHttpModule, { logger: false });
      await app.listen(0, '127.0.0.1');
      baseUrl = await app.getUrl();
    });

    afterAll(async () => {
      await app?.close();
    });

    it('rechaza con 401 sin cookie sid aunque envíe x-user-role: admin (sin responder 404)', async () => {
      const res = await fetch(`${baseUrl}/api/admin/overview`, {
        headers: { 'x-user-role': 'admin', 'x-actor-id': 'impostor' },
      });
      expect(res.status).toBe(401);
    });

    it('rechaza con 403 a personal o admin sin MFA aunque envíen x-user-role: admin', async () => {
      const staffRes = await fetch(`${baseUrl}/api/admin/overview`, {
        headers: { cookie: 'sid=tok-personal', 'x-user-role': 'admin' },
      });
      expect(staffRes.status).toBe(403);

      const noMfaRes = await fetch(`${baseUrl}/api/admin/overview`, {
        headers: { cookie: 'sid=tok-admin-nomfa', 'x-user-role': 'admin' },
      });
      expect(noMfaRes.status).toBe(403);
    });

    it('permite admin con cookie sid + MFA + CSRF y deriva autor desde la sesión en auditoría y configuración', async () => {
      insertedAudit.length = 0;

      const overview = await fetch(`${baseUrl}/api/admin/overview`, {
        headers: { cookie: 'sid=tok-admin' },
      });
      expect(overview.status).toBe(200);

      const postAudit = await fetch(`${baseUrl}/api/admin/audit`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=tok-admin',
          'x-csrf-token': 'csrf-admin',
          'x-actor-id': 'suplantado-header',
          'x-user-role': 'system',
        },
        body: JSON.stringify({
          actorId: 'suplantado-body',
          actorRole: 'system',
          action: 'MANUAL_CHECK',
          entityType: 'order',
          entityId: 'ord-1',
        }),
      });
      expect(postAudit.status).toBe(201);
      expect(insertedAudit[0]?.[0]).toBe('admin-real-uuid');
      expect(insertedAudit[0]?.[1]).toBe('admin');

      const putCfg = await fetch(`${baseUrl}/api/admin/config/payments.cash.max_pending_orders`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          cookie: 'sid=tok-admin',
          'x-csrf-token': 'csrf-admin',
          'x-actor-id': 'suplantado-header',
        },
        body: JSON.stringify({ value: 5, description: 'Actualizado por sesión' }),
      });
      expect(putCfg.status).toBe(200);
      const cfgBody = (await putCfg.json()) as { updatedBy: string };
      expect(cfgBody.updatedBy).toBe('admin-real-uuid');
      expect(insertedAudit[1]?.[0]).toBe('admin-real-uuid');
      expect(insertedAudit[1]?.[1]).toBe('admin');
    });
  });

  describe('T032: OrderProjectionService (ingesta de eventos de Pedidos)', () => {
    it('proyecta pedido.creado, pedido.pagado, en_preparacion, listo, entregado, cancelado e idempotencia', async () => {
      const projectionService = new OrderProjectionService(
        mockReportsRepo as unknown as ReportsRepository,
      );

      // Inválido sin eventId u orderId
      expect(
        await projectionService.handleOrderEvent({
          eventId: '',
          eventName: 'pedido.creado',
          payload: {},
        }),
      ).toEqual({ applied: false, reason: 'invalid_payload' });
      expect(
        await projectionService.handleOrderEvent({
          eventId: 'evt-no-order',
          eventName: 'pedido.creado',
          payload: {},
        }),
      ).toEqual({ applied: false, reason: 'invalid_payload' });

      // pedido.creado
      const created = await projectionService.handleOrderEvent({
        eventId: 'evt-1',
        eventName: 'pedido.creado',
        aggregateId: 'ord-sync-1',
        timestamp: '2026-11-10T10:00:00Z',
        payload: {
          orderId: 'ord-sync-1',
          customerId: 'cust-1',
          totalCents: 1200,
          discountCents: 200,
          paymentMethod: 'transfer',
          promotionId: 'promo-1',
          holidayName: 'Navidad',
        },
      });
      expect(created).toEqual({ applied: true });
      expect(mockReportsRepo.saveOrderProjection).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'ord-sync-1',
          orderStatus: 'confirmed',
          paymentMethod: 'transfer',
          totalCents: 1200,
          discountCents: 200,
        }),
      );

      // Re-entrega del mismo eventId -> duplicado
      expect(
        await projectionService.handleOrderEvent({
          eventId: 'evt-1',
          eventName: 'pedido.creado',
          payload: { orderId: 'ord-sync-1' },
        }),
      ).toEqual({ applied: false, reason: 'duplicate_event' });

      // pedido.pagado, en_preparacion, listo
      expect(
        await projectionService.handleOrderEvent({
          eventId: 'evt-2',
          eventName: 'pedido.pagado',
          payload: { orderId: 'ord-sync-1', paymentMethod: 'cash' },
        }),
      ).toEqual({ applied: true });
      expect(mockReportsRepo.updateOrderProjectionStatus).toHaveBeenCalledWith(
        'ord-sync-1',
        'paid',
        'cash',
      );

      expect(
        await projectionService.handleOrderEvent({
          eventId: 'evt-3',
          eventName: 'pedido.en_preparacion',
          payload: { orderId: 'ord-sync-1' },
        }),
      ).toEqual({ applied: true });

      expect(
        await projectionService.handleOrderEvent({
          eventId: 'evt-4',
          eventName: 'pedido.listo',
          payload: { orderId: 'ord-sync-1' },
        }),
      ).toEqual({ applied: true });

      // pedido.entregado con ítems válidos e inválidos
      const delivered = await projectionService.handleOrderEvent({
        eventId: 'evt-5',
        eventName: 'pedido.entregado',
        payload: {
          orderId: 'ord-sync-1',
          customerId: 'cust-1',
          paymentMethod: 'unknown_fallback',
          totalCents: 1200,
          discountCents: 200,
          deliveredAt: '2026-11-10T10:25:00Z',
          items: [
            null,
            { productId: '', quantity: 1 },
            {
              productId: 'prod-latte',
              productName: 'Café Latte',
              quantity: 2,
              unitPriceCents: 700,
              discountCents: 200,
            },
          ],
        },
      });
      expect(delivered).toEqual({ applied: true });
      expect(mockReportsRepo.replaceOrderItemProjections).toHaveBeenCalledWith('ord-sync-1', [
        expect.objectContaining({
          orderId: 'ord-sync-1',
          productId: 'prod-latte',
          productName: 'Café Latte',
          quantity: 2,
          totalCents: 1200,
        }),
      ]);

      // pedido.cancelado y evento ignorado
      expect(
        await projectionService.handleOrderEvent({
          eventId: 'evt-6',
          eventName: 'pedido.cancelado',
          payload: { orderId: 'ord-sync-2' },
        }),
      ).toEqual({ applied: true });
      expect(mockReportsRepo.updateOrderProjectionStatus).toHaveBeenCalledWith(
        'ord-sync-2',
        'cancelled',
      );

      expect(
        await projectionService.handleOrderEvent({
          eventId: 'evt-7',
          eventName: 'evento.otro',
          payload: { orderId: 'ord-sync-2' },
        }),
      ).toEqual({ applied: false, reason: 'ignored_event' });
    });

    it('ReportsRepository ejecuta updateOrderProjectionStatus y replaceOrderItemProjections', async () => {
      const queries: string[] = [];
      const fakeDb: DbClient = {
        query: async (text: string) => {
          queries.push(text);
          return { rows: [], rowCount: 1 };
        },
      };
      const repo = new ReportsRepository(fakeDb);
      await repo.updateOrderProjectionStatus('ord-1', 'paid', 'cash');
      await repo.updateOrderProjectionStatus('ord-1', 'cancelled');
      await repo.replaceOrderItemProjections('ord-1', [
        {
          orderId: 'ord-1',
          productId: 'p1',
          productName: 'Espresso',
          quantity: 1,
          unitPriceCents: 250,
          totalCents: 250,
          createdAt: '2026-11-10T10:00:00Z',
        },
      ]);
      expect(queries.some((q) => q.includes('SET order_status = $2, payment_method = $3'))).toBe(
        true,
      );
      expect(queries.some((q) => q.includes('DELETE FROM reports.order_item_projection'))).toBe(
        true,
      );
    });
  });
});
