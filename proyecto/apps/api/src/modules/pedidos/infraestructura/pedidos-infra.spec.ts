import { describe, expect, jest, test } from '@jest/globals';
import type { TransactionalDb } from '../../../../../../packages/contracts/src/db.js';
import type { ConsultaCatalogo, DescuentoExistencias } from '../../catalogo/index.js';
import { CotizadorPromociones } from '../../promociones/index.js';
import {
  CarritoNoConectadoAdapter,
  CatalogoPedidosAdapter,
  CotizadorPedidosAdapter,
  PedidosPorClienteAdapter,
  UsosCuponMemoriaAdapter,
} from './adaptadores.js';
import { PedidosRepository } from './pedidos.repository.js';
import {
  LimitadorCodigoRetiroMemoria,
  LimitadorCodigoRetiroRedis,
  PublicadorTiempoRealMemoria,
  PublicadorTiempoRealRedis,
} from './tiempo-real.js';

const PEDIDO_ID = '11111111-1111-4111-8111-111111111111';
const CUENTA_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROD_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const ORDER_ROW = {
  id: PEDIDO_ID,
  numero: 'P-000001',
  codigo_retiro: 'ACDE34',
  cuenta_id: CUENTA_ID,
  estado: 'pendiente_pago',
  version: 1,
  subtotal_centavos: '500',
  descuento_centavos: '0',
  total_centavos: '500',
  moneda: 'USD',
  cupon: null,
  forma_pago: null,
  pago_id: null,
  motivo_cancelacion: null,
  anonimizar_al_terminar: false,
  creado_en: '2026-12-02T12:00:00.000Z',
  actualizado_en: '2026-12-02T12:00:00.000Z',
  pagado_en: null,
  anonimizado_en: null,
};

const LINE_ROW = {
  pedido_id: PEDIDO_ID,
  posicion: 0,
  producto_id: PROD_1,
  nombre: 'Espresso',
  descripcion: 'Shot simple',
  cantidad: 2,
  precio_unitario_centavos: '250',
  descuento_centavos: '0',
  total_centavos: '500',
  menu_version: 3,
  promociones: '[]',
};

const CHANGE_ROW = {
  id: '1',
  pedido_id: PEDIDO_ID,
  desde: null,
  hacia: 'pendiente_pago',
  autor_tipo: 'cliente',
  autor_id: CUENTA_ID,
  motivo: null,
  ocurrido_en: '2026-12-02T12:00:00.000Z',
};

function crearDbMock(respuestas: Array<{ rows: unknown[] }>) {
  let idx = 0;
  const query = jest.fn(async () => respuestas[idx++] ?? { rows: [] });
  const db = {
    query,
    transaction: async <T>(fn: (tx: { query: typeof query }) => Promise<T>) => fn({ query }),
  } as unknown as TransactionalDb;
  return { db, query };
}

describe('Infraestructura de Pedidos — repositorio, adaptadores y utilidades', () => {
  test('PedidosRepository ejecuta reserva idempotente, creación transaccional, lecturas y transiciones', async () => {
    const idemRow = {
      cuenta_id: CUENTA_ID,
      clave: 'k-1',
      pedido_id: PEDIDO_ID,
      huella: 'abc',
      estado: 'en_curso',
      respuesta: null,
      creado_en: '2026-12-02T12:00:00.000Z',
    };
    const { db } = crearDbMock([
      { rows: [idemRow] }, // reservarIdempotencia nueva
      { rows: [] }, // reservarIdempotencia conflicto
      { rows: [idemRow] }, // select existente
      { rows: [] }, // marcarIdempotenciaFallida
      { rows: [{ clave: 'k-old' }] }, // purgarIdempotenciaExpirada
      { rows: [{ seq: '1' }] }, // nextval
      { rows: [ORDER_ROW] }, // insert order
      { rows: [] }, // insert line
      { rows: [CHANGE_ROW] }, // insert status_change
      { rows: [] }, // insert outbox
      { rows: [] }, // update idempotency_keys
      { rows: [ORDER_ROW] }, // obtenerPorId order
      { rows: [LINE_ROW] }, // obtenerPorId lines
      { rows: [CHANGE_ROW] }, // obtenerPorId changes
      { rows: [ORDER_ROW, { ...ORDER_ROW, id: 'p-2' }] }, // listarPorCuenta limite=1
      { rows: [LINE_ROW] }, // lines listarPorCuenta
      { rows: [{ existe: true }] }, // tieneEnCurso
      { rows: [ORDER_ROW] }, // listarCola
      { rows: [LINE_ROW] }, // lines listarCola
      { rows: [{ event_id: 'ev-1' }] }, // aplicarTransicion eventos_procesados
      { rows: [{ ...ORDER_ROW, estado: 'pagado', version: 2 }] }, // update order
      { rows: [] }, // insert status_change
      { rows: [] }, // insert outbox
      { rows: [LINE_ROW] }, // lines
      { rows: [CHANGE_ROW] }, // historial
      { rows: [{ event_id: 'ev-2' }] }, // registrarEventoOutboxSinCambio
      { rows: [] }, // insert outbox
      { rows: [{ existe: true }] }, // eventoYaProcesado
      { rows: [ORDER_ROW] }, // cancelarCaducados select
      { rows: [LINE_ROW] }, // lines
      { rows: [{ ...ORDER_ROW, estado: 'cancelado', version: 2 }] }, // update
      { rows: [] }, // status_change
      { rows: [] }, // outbox
      { rows: [{ event_id: 'ev-del' }] }, // anonimizarPorCuenta event
      { rows: [{ id: PEDIDO_ID }] }, // finales
      { rows: [] }, // enCurso
    ]);

    const repo = new PedidosRepository(db);
    const r1 = await repo.reservarIdempotencia({
      cuentaId: CUENTA_ID,
      clave: 'k-1',
      pedidoId: PEDIDO_ID,
      huella: 'abc',
    });
    expect(r1.reservada).toBe(true);
    const r2 = await repo.reservarIdempotencia({
      cuentaId: CUENTA_ID,
      clave: 'k-1',
      pedidoId: PEDIDO_ID,
      huella: 'abc',
    });
    expect(r2.reservada).toBe(false);
    await repo.marcarIdempotenciaFallida(CUENTA_ID, 'k-1', { error: 'x' });
    expect(await repo.purgarIdempotenciaExpirada(new Date())).toBe(1);

    const creado = await repo.crearPedidoTransaccional({
      id: PEDIDO_ID,
      codigoRetiro: 'ACDE34',
      cuentaId: CUENTA_ID,
      claveIdempotencia: 'k-1',
      subtotalCentavos: 500,
      descuentoCentavos: 0,
      totalCentavos: 500,
      cupon: null,
      lineas: [
        {
          productoId: PROD_1,
          nombre: 'Espresso',
          descripcion: 'Shot simple',
          cantidad: 2,
          precioUnitarioCentavos: 250,
          descuentoCentavos: 0,
          totalCentavos: 500,
          menuVersion: 3,
          promociones: [],
        },
      ],
      eventoOutbox: { eventName: 'pedido.creado', aggregateId: PEDIDO_ID, payload: {} },
    });
    expect(creado.pedido.numero).toBe('P-000001');

    expect((await repo.obtenerPorId(PEDIDO_ID))?.pedido.lineas).toHaveLength(1);
    const pag = await repo.listarPorCuenta(CUENTA_ID, { limite: 1 });
    expect(pag.pedidos).toHaveLength(1);
    expect(pag.siguiente).toBeTruthy();
    expect(await repo.tieneEnCurso(CUENTA_ID)).toBe(true);
    expect(await repo.listarCola(['pendiente_pago'])).toHaveLength(1);
    expect(await repo.listarCola([])).toEqual([]);

    const trans = await repo.aplicarTransicion({
      pedidoId: PEDIDO_ID,
      versionEsperada: 1,
      desde: 'pendiente_pago',
      hacia: 'pagado',
      autorTipo: 'sistema',
      autorId: null,
      motivo: null,
      eventoOutbox: { eventName: 'pedido.pagado', aggregateId: PEDIDO_ID, payload: {} },
      eventIdProcesado: { eventId: 'ev-1', eventName: 'pago.confirmado' },
    });
    expect(trans?.pedido.estado).toBe('pagado');

    expect(
      await repo.registrarEventoOutboxSinCambio({
        evento: { eventName: 'pedido.pago_inconsistente', aggregateId: PEDIDO_ID, payload: {} },
        eventIdProcesado: { eventId: 'ev-2', eventName: 'pago.confirmado' },
      }),
    ).toBe(true);
    expect(await repo.eventoYaProcesado('ev-1')).toBe(true);
    expect(
      await repo.cancelarCaducados({ antesDe: new Date(), lote: 10, ahora: new Date() }),
    ).toHaveLength(1);
    expect(
      await repo.anonimizarPorCuenta({ eventId: 'ev-del', cuentaId: CUENTA_ID, ahora: new Date() }),
    ).toEqual({ anonimizados: 1, marcados: 0 });
  });

  test('CatalogoPedidosAdapter resuelve categoriaIds por obtenerVersion y traduce faltantes', async () => {
    const consulta: ConsultaCatalogo = {
      obtenerProductoPublicado: jest.fn(async (id: string) =>
        id === PROD_1
          ? {
              productoId: PROD_1,
              menuId: 'menu-1',
              menuVersionId: 'mv-1',
              numeroVersion: 2,
              nombre: 'Mocha',
              descripcion: 'Chocolate y café',
              precioCentavos: 400,
              disponible: true,
              disponibilidad: 'disponible' as const,
              existencias: 1,
            }
          : null,
      ),
      obtenerVersion: jest.fn(async () => ({
        id: 'mv-1',
        menuId: 'menu-1',
        numero: 2,
        publicadaPor: 'admin',
        publicadaEn: '2026-12-01T00:00:00.000Z',
        restauradaDesdeVersion: null,
        instantanea: {
          menuId: 'menu-1',
          nombre: 'Principal',
          descripcion: 'Carta',
          horarios: [],
          categorias: [
            {
              id: 'cat-calientes',
              nombre: 'Calientes',
              orden: 1,
              productos: [
                {
                  id: PROD_1,
                  nombre: 'Mocha',
                  descripcion: 'Chocolate y café',
                  precioCentavos: 400,
                  imagenNombre: null,
                  textoAlternativo: 'Mocha',
                  alergenos: [],
                  orden: 1,
                },
              ],
            },
          ],
        },
      })),
    };
    const descuento: DescuentoExistencias = {
      descontarPorVenta: jest
        .fn<DescuentoExistencias['descontarPorVenta']>()
        .mockResolvedValueOnce({ aplicados: [] })
        .mockRejectedValueOnce({ status: 409, codigo: 'existencias_insuficientes' }),
    };

    const adapter = new CatalogoPedidosAdapter(consulta, descuento);
    const mapa = await adapter.productosVigentes([PROD_1, 'no-existe']);
    expect(mapa.get(PROD_1)?.categoriaIds).toEqual(['cat-calientes']);
    expect(mapa.has('no-existe')).toBe(false);

    expect(await adapter.descontar([{ productoId: PROD_1, cantidad: 1 }], PEDIDO_ID)).toEqual({
      ok: true,
    });
    expect(await adapter.descontar([{ productoId: PROD_1, cantidad: 3 }], PEDIDO_ID)).toEqual({
      ok: false,
      faltantes: [{ productoId: PROD_1, disponibles: 1 }],
    });
  });

  test('adaptadores de cotización, cupón, carrito, clientes y utilidades en memoria funcionan', async () => {
    const cotDirecto = new CotizadorPedidosAdapter();
    const rDirecto = await cotDirecto.cotizar({
      lineas: [
        {
          productoId: PROD_1,
          cantidad: 2,
          precioUnitarioCentavos: 300,
          categoriaIds: [],
          menuIds: ['m-1'],
        },
      ],
      cupon: null,
      sujeto: CUENTA_ID,
    });
    expect(rDirecto.totalCentavos).toBe(600);

    const cotPromo = new CotizadorPedidosAdapter(
      new CotizadorPromociones(
        { candidatas: async () => [] },
        { limitador: { estaBloqueado: async () => false, registrarFallo: async () => {} } },
      ),
    );
    const rPromo = await cotPromo.cotizar({
      lineas: [
        {
          productoId: PROD_1,
          cantidad: 1,
          precioUnitarioCentavos: 300,
          categoriaIds: [],
          menuIds: ['m-1'],
        },
      ],
      cupon: 'INEXISTENTE',
      sujeto: CUENTA_ID,
    });
    expect(rPromo.cuponInvalido).toBe('no_valido');

    const usos = new UsosCuponMemoriaAdapter();
    expect(await usos.registrar(PEDIDO_ID, CUENTA_ID, ['p-1'])).toBe('ok');
    await usos.liberar(PEDIDO_ID);

    const carrito = new CarritoNoConectadoAdapter();
    await expect(carrito.paraConfirmar()).rejects.toMatchObject({ status: 503 });
    await carrito.vaciarTrasPedido();

    const repoStub = {
      listarPorCuenta: jest.fn(async () => ({
        pedidos: [
          {
            id: PEDIDO_ID,
            creadoEn: new Date('2026-12-02T12:00:00.000Z'),
            totalCentavos: 500,
            estado: 'pagado' as const,
          },
        ],
        siguiente: null,
      })),
      tieneEnCurso: jest.fn(async () => true),
    } as unknown as PedidosRepository;

    const porCliente = new PedidosPorClienteAdapter(repoStub, async (pid) =>
      pid === 'per-1' ? CUENTA_ID : null,
    );
    expect(await porCliente.listar('per-1')).toEqual([
      {
        id: PEDIDO_ID,
        fecha: '2026-12-02T12:00:00.000Z',
        totalCentavos: 500,
        estado: 'pendiente',
      },
    ]);
    expect(await porCliente.hayEnCurso('per-1')).toBe(true);
    expect(await porCliente.listar('otro')).toEqual([]);
    expect(await porCliente.hayEnCurso('otro')).toBe(false);

    const pub = new PublicadorTiempoRealMemoria();
    const vistos: string[] = [];
    const off = pub.suscribir((e) => vistos.push(e.pedidoId));
    await pub.publicar({
      tipo: 'estado',
      pedidoId: PEDIDO_ID,
      cuentaId: CUENTA_ID,
      estado: 'pagado',
      version: 2,
      ocurridoEn: '2026-12-02T12:00:00.000Z',
    });
    off();
    expect(vistos).toEqual([PEDIDO_ID]);

    let t = 1000;
    const lim = new LimitadorCodigoRetiroMemoria(() => t);
    expect((await lim.verificarBloqueo(PEDIDO_ID)).bloqueado).toBe(false);
    for (let i = 0; i < 5; i += 1) await lim.registrarFallo(PEDIDO_ID);
    expect((await lim.verificarBloqueo(PEDIDO_ID)).bloqueado).toBe(true);
    t += 16 * 60 * 1000;
    expect((await lim.verificarBloqueo(PEDIDO_ID)).bloqueado).toBe(false);
    await lim.limpiar(PEDIDO_ID);
  });

  test('PublicadorTiempoRealRedis y LimitadorCodigoRetiroRedis operan con cliente Redis y degradan seguro', async () => {
    const callbacks = new Map<string, (msg: string) => void>();
    const kv = new Map<string, string>();
    const crearFakeRedis = () => {
      const client = {
        isOpen: false,
        on: jest.fn(),
        connect: jest.fn(async () => {
          client.isOpen = true;
        }),
        duplicate: jest.fn(() => crearFakeRedis()),
        subscribe: jest.fn(async (canal: string, cb: (msg: string) => void) => {
          callbacks.set(canal, cb);
        }),
        publish: jest.fn(async (canal: string, payload: string) => {
          callbacks.get(canal)?.(payload);
        }),
        get: jest.fn(async (k: string) => kv.get(k) ?? null),
        incr: jest.fn(async (k: string) => {
          const n = Number(kv.get(k) ?? '0') + 1;
          kv.set(k, String(n));
          return n;
        }),
        expire: jest.fn(async () => true),
        ttl: jest.fn(async () => 420),
        del: jest.fn(async (k: string) => {
          kv.delete(k);
          return 1;
        }),
        quit: jest.fn(async () => {
          client.isOpen = false;
        }),
      };
      return client;
    };

    const pub = new PublicadorTiempoRealRedis({
      redisUrl: 'redis://127.0.0.1:6379',
      channel: 'test:pedidos',
      clientFactory: crearFakeRedis as never,
    });
    const recibidos: string[] = [];
    const off = pub.suscribir((e) => recibidos.push(e.estado));
    await pub.publicar({
      tipo: 'estado',
      pedidoId: PEDIDO_ID,
      cuentaId: CUENTA_ID,
      estado: 'listo',
      version: 3,
      ocurridoEn: '2026-12-02T12:10:00.000Z',
    });
    // Mensaje corrupto no rompe el suscriptor
    callbacks.get('test:pedidos')?.('{no-json');
    expect(recibidos).toEqual(['listo']);
    off();
    await pub.close();

    // Fallback local cuando Redis falla al conectar
    const pubFallback = new PublicadorTiempoRealRedis({
      redisUrl: 'redis://127.0.0.1:6379',
      channel: 'test:caido',
      clientFactory: (() => ({
        isOpen: false,
        on: jest.fn(),
        connect: jest.fn(async () => {
          throw new Error('sin_redis');
        }),
        duplicate: jest.fn(() => ({ on: jest.fn(), connect: jest.fn() })),
      })) as never,
    });
    const locales: string[] = [];
    pubFallback.suscribir((e) => locales.push(e.pedidoId));
    await pubFallback.publicar({
      tipo: 'estado',
      pedidoId: PEDIDO_ID,
      cuentaId: CUENTA_ID,
      estado: 'pagado',
      version: 2,
      ocurridoEn: '2026-12-02T12:10:00.000Z',
    });
    expect(locales).toEqual([PEDIDO_ID]);

    const limRedis = new LimitadorCodigoRetiroRedis({
      redisUrl: 'redis://127.0.0.1:6379',
      prefix: 'test',
      clientFactory: crearFakeRedis as never,
    });
    expect((await limRedis.verificarBloqueo(PEDIDO_ID)).bloqueado).toBe(false);
    for (let i = 0; i < 4; i += 1) {
      const f = await limRedis.registrarFallo(PEDIDO_ID);
      expect(f.bloqueado).toBe(false);
    }
    const quinto = await limRedis.registrarFallo(PEDIDO_ID);
    expect(quinto.bloqueado).toBe(true);
    expect((await limRedis.verificarBloqueo(PEDIDO_ID)).reintentarEnSegundos).toBe(420);
    await limRedis.limpiar(PEDIDO_ID);
    expect((await limRedis.verificarBloqueo(PEDIDO_ID)).bloqueado).toBe(false);
    await limRedis.close();
  });
});
