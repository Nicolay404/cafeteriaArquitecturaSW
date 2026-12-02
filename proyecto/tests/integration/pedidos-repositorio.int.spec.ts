import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { runMigrate } from '../../scripts/db/migrate.js';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.js';
import {
  ConfirmarPedidoService,
  CotizadorPedidosAdapter,
  EstadoPedidoService,
  LimitadorCodigoRetiroRedis,
  PedidosRepository,
  PublicadorTiempoRealRedis,
  UsosCuponMemoriaAdapter,
} from '../../apps/api/src/modules/pedidos/index.js';
import type {
  CarritoParaPedidos,
  CatalogoParaPedidos,
} from '../../apps/api/src/modules/pedidos/index.js';

// T007, T010, T018, T020, T025, T031 — Integración real contra Postgres + Redis con Testcontainers.
describe('Pedidos — integración real (Postgres + Redis)', () => {
  let infrastructure: Infrastructure;
  let pool: Pool;
  let db: PgDatabase;
  let repo: PedidosRepository;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    const code = await runMigrate(
      [],
      () => ({ APP_ENV: 'local', DATABASE_URL: infrastructure.databaseUrl }),
      () => {},
    );
    expect(code).toBe(0);
    pool = new Pool({ connectionString: infrastructure.databaseUrl, max: 12 });
    db = new PgDatabase(pool);
    repo = new PedidosRepository(db);
  });

  afterAll(async () => {
    await pool?.end();
    await infrastructure?.stop();
  });

  const prodId = randomUUID();
  const crearCatalogoFake = (): CatalogoParaPedidos => ({
    productosVigentes: async () =>
      new Map([
        [
          prodId,
          {
            productoId: prodId,
            nombre: 'Flat White',
            descripcion: 'Doble espresso con microespuma',
            precioCentavos: 380,
            disponible: true,
            categoriaIds: [],
            menuIds: [randomUUID()],
            menuVersion: 1,
          },
        ],
      ]),
    descontar: async () => ({ ok: true }),
  });

  test('T007 + T010: 20 confirmaciones concurrentes con la misma Idempotency-Key crean exactamente 1 pedido y 1 outbox', async () => {
    const cuentaId = randomUUID();
    const key = randomUUID();
    const tiempoReal = new PublicadorTiempoRealRedis({
      redisUrl: infrastructure.redisUrl,
      channel: `pedidos:test:${randomUUID()}`,
    });
    const carrito: CarritoParaPedidos = {
      paraConfirmar: async () => ({
        revision: 1,
        cupon: null,
        lineas: [{ productoId: prodId, cantidad: 2 }],
      }),
      vaciarTrasPedido: async () => {},
    };
    const service = new ConfirmarPedidoService({
      repo,
      carrito,
      catalogo: crearCatalogoFake(),
      cotizador: new CotizadorPedidosAdapter(),
      usosCupon: new UsosCuponMemoriaAdapter(),
      tiempoReal,
    });

    const resultados = await Promise.allSettled(
      Array.from({ length: 20 }, () => service.confirmar(cuentaId, key)),
    );
    const creados = resultados.filter((r) => r.status === 'fulfilled');
    expect(creados.length).toBeGreaterThanOrEqual(1);

    const { rows: countOrders } = await pool.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM orders.orders WHERE cuenta_id = $1`,
      [cuentaId],
    );
    expect(Number(countOrders[0]?.total)).toBe(1);

    const { rows: outboxRows } = await pool.query<{ event_name: string }>(
      `SELECT event_name FROM orders.outbox WHERE aggregate_id = $1`,
      [creados[0]!.status === 'fulfilled' ? creados[0]!.value.detalle.id : ''],
    );
    expect(outboxRows.map((r) => r.event_name)).toEqual(['pedido.creado']);

    await tiempoReal.close();
  });

  test('T018 + T020: dos transiciones simultáneas (una aplica y otra 409) y pub/sub Redis entre dos instancias', async () => {
    const cuentaId = randomUUID();
    const staffA = randomUUID();
    const staffB = randomUUID();
    const canal = `pedidos:test:${randomUUID()}`;
    const pubA = new PublicadorTiempoRealRedis({
      redisUrl: infrastructure.redisUrl,
      channel: canal,
    });
    const pubB = new PublicadorTiempoRealRedis({
      redisUrl: infrastructure.redisUrl,
      channel: canal,
    });
    const lim = new LimitadorCodigoRetiroRedis({
      redisUrl: infrastructure.redisUrl,
      prefix: `test:${randomUUID()}`,
    });

    const recibidosEnB: string[] = [];
    const offB = pubB.suscribir((ev) => recibidosEnB.push(`${ev.pedidoId}:${ev.estado}`));

    const pedidoId = randomUUID();
    await repo.reservarIdempotencia({ cuentaId, clave: randomUUID(), pedidoId, huella: 'h1' });
    await repo.crearPedidoTransaccional({
      id: pedidoId,
      codigoRetiro: 'ACDE34',
      cuentaId,
      claveIdempotencia: 'k',
      subtotalCentavos: 380,
      descuentoCentavos: 0,
      totalCentavos: 380,
      cupon: null,
      lineas: [
        {
          productoId: prodId,
          nombre: 'Flat White',
          descripcion: 'Doble espresso',
          cantidad: 1,
          precioUnitarioCentavos: 380,
          descuentoCentavos: 0,
          totalCentavos: 380,
          menuVersion: 1,
          promociones: [],
        },
      ],
      eventoOutbox: { eventName: 'pedido.creado', aggregateId: pedidoId, payload: {} },
    });

    const estadoService = new EstadoPedidoService({
      repo,
      catalogo: crearCatalogoFake(),
      usosCupon: new UsosCuponMemoriaAdapter(),
      tiempoReal: pubA,
      limitadorCodigo: lim,
    });

    await estadoService.registrarPago({
      eventId: randomUUID(),
      orderId: pedidoId,
      paymentId: randomUUID(),
      method: 'card',
      amountCents: 380,
      confirmedAt: new Date().toISOString(),
    });

    const [t1, t2] = await Promise.allSettled([
      estadoService.cambiarEstadoPorPersonal(pedidoId, staffA, {
        hacia: 'en_preparacion',
        versionEsperada: 2,
      }),
      estadoService.cambiarEstadoPorPersonal(pedidoId, staffB, {
        hacia: 'en_preparacion',
        versionEsperada: 2,
      }),
    ]);

    const ok = [t1, t2].filter((r) => r.status === 'fulfilled');
    const conflict = [t1, t2].filter((r) => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(conflict).toHaveLength(1);

    await new Promise((r) => setTimeout(r, 150));
    expect(recibidosEnB.some((m) => m === `${pedidoId}:en_preparacion`)).toBe(true);

    offB();
    await Promise.all([pubA.close(), pubB.close(), lim.close()]);
  });

  test('T025 + T031: caducidad concurrente con FOR UPDATE SKIP LOCKED y anonimización LOPDP', async () => {
    const cuentaId = randomUUID();
    const pedidoId = randomUUID();
    await repo.reservarIdempotencia({ cuentaId, clave: randomUUID(), pedidoId, huella: 'h2' });
    await repo.crearPedidoTransaccional({
      id: pedidoId,
      codigoRetiro: 'ACDE34',
      cuentaId,
      claveIdempotencia: 'k2',
      subtotalCentavos: 380,
      descuentoCentavos: 0,
      totalCentavos: 380,
      cupon: null,
      lineas: [
        {
          productoId: prodId,
          nombre: 'Flat White',
          descripcion: 'Doble espresso',
          cantidad: 1,
          precioUnitarioCentavos: 380,
          descuentoCentavos: 0,
          totalCentavos: 380,
          menuVersion: 1,
          promociones: [],
        },
      ],
      eventoOutbox: { eventName: 'pedido.creado', aggregateId: pedidoId, payload: {} },
    });

    // Retrocedemos creado_en 45 minutos para simular pedido caducado.
    await pool.query(
      `UPDATE orders.orders SET creado_en = now() - interval '45 minutes' WHERE id = $1`,
      [pedidoId],
    );

    const ahora = new Date();
    const antesDe = new Date(ahora.getTime() - 30 * 60_000);
    const [c1, c2] = await Promise.all([
      repo.cancelarCaducados({ antesDe, lote: 10, ahora }),
      repo.cancelarCaducados({ antesDe, lote: 10, ahora }),
    ]);
    expect(c1.length + c2.length).toBe(1);

    const anon = await repo.anonimizarPorCuenta({ eventId: randomUUID(), cuentaId, ahora });
    expect(anon.anonimizados).toBe(1);
    const refrescado = await repo.obtenerPorId(pedidoId);
    expect(refrescado?.pedido.cuentaId).toBeNull();
    expect(refrescado?.pedido.anonimizadoEn).not.toBeNull();
  });
});
