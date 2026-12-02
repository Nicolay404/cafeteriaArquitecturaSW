import { describe, expect, jest, test } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { AuthError } from '../identidad/index.js';
import { DominioPedidoError } from './dominio/tipos.js';
import type { PedidoColaDto, PedidoDetalleDto } from './dominio/tipos.js';
import { PublicadorTiempoRealMemoria } from './infraestructura/tiempo-real.js';
import { PedidosClienteController } from './pedidos-cliente.controller.js';
import { PedidosError, PedidosErrorFilter } from './pedidos.deps.js';
import type { PedidosDeps } from './pedidos.deps.js';
import { buildPedidosModule, PedidosModule } from './pedidos.module.js';
import { PedidosPersonalController } from './pedidos-personal.controller.js';
import type { ConfirmarPedidoService } from './aplicacion/confirmar.service.js';
import type { EstadoPedidoService } from './aplicacion/estado.service.js';

const PEDIDO_ID = '11111111-1111-4111-8111-111111111111';
const KEY_1 = '22222222-2222-4222-8222-222222222222';
const CUENTA_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const DETALLE: PedidoDetalleDto = {
  id: PEDIDO_ID,
  numero: 'P-000001',
  codigoRetiro: 'ACDE34',
  estado: 'pendiente_pago',
  estadoTexto: 'Pendiente de pago',
  version: 1,
  lineas: [],
  subtotalCentavos: 350,
  descuentoCentavos: 0,
  totalCentavos: 350,
  moneda: 'USD',
  cupon: null,
  creadoEn: '2026-12-02T12:00:00.000Z',
  cancelable: true,
  historial: [],
};

const COLA: PedidoColaDto = {
  id: PEDIDO_ID,
  numero: 'P-000001',
  estado: 'pagado',
  estadoTexto: 'Pagado',
  version: 2,
  pagadoEn: '2026-12-02T12:01:00.000Z',
  lineas: [{ nombre: 'Latte', cantidad: 1 }],
};

function crearDeps(enabled = true) {
  const tiempoReal = new PublicadorTiempoRealMemoria();
  const confirmar = {
    confirmar: jest.fn(async () => ({ creado: true, detalle: DETALLE })),
  } as unknown as ConfirmarPedidoService;
  const estado = {
    obtenerParaCliente: jest.fn(async () => DETALLE),
    listarParaCliente: jest.fn(async () => ({ pedidos: [], siguiente: null })),
    cancelarPorCliente: jest.fn(async () => ({ ...DETALLE, estado: 'cancelado' as const })),
    listarColaPersonal: jest.fn(async () => [COLA]),
    cambiarEstadoPorPersonal: jest.fn(async () => ({ ...COLA, estado: 'en_preparacion' as const })),
    entregarPorPersonal: jest.fn(async () => ({ ...COLA, estado: 'entregado' as const })),
  } as unknown as EstadoPedidoService;

  const deps: PedidosDeps = {
    confirmar,
    estado,
    tiempoReal,
    isEnabled: async () => enabled,
    latidoSseMs: 60_000,
  };
  return { deps, confirmar, estado, tiempoReal };
}

function crearResponseMock() {
  const headers = new Map<string, string>();
  const chunks: string[] = [];
  let statusCode = 200;
  let jsonBody: unknown = null;
  let ended = false;
  return {
    headers,
    chunks,
    get statusCode() {
      return statusCode;
    },
    get jsonBody() {
      return jsonBody;
    },
    get ended() {
      return ended;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
    flushHeaders() {},
    write(chunk: string) {
      chunks.push(chunk);
      return true;
    },
    end() {
      ended = true;
    },
    json(body: unknown) {
      jsonBody = body;
    },
  };
}

describe('Controladores HTTP, SSE y filtro de errores de Pedidos (T011, T017, T020)', () => {
  test('cliente confirma (201/200), lista, consulta detalle, cancela y respeta flag apagado (404)', async () => {
    const { deps, confirmar } = crearDeps(true);
    const ctrl = new PedidosClienteController(deps);
    const res = crearResponseMock();
    const req = {
      headers: { 'idempotency-key': KEY_1 },
      sesion: { cuentaId: CUENTA_ID, rol: 'cliente' as const },
    } as never;

    const creado = await ctrl.confirmar(req, res);
    expect(res.statusCode).toBe(201);
    expect(creado.numero).toBe('P-000001');

    (confirmar.confirmar as jest.Mock<ConfirmarPedidoService['confirmar']>).mockResolvedValueOnce({
      creado: false,
      detalle: DETALLE,
    });
    await ctrl.confirmar(req, res);
    expect(res.statusCode).toBe(200);

    expect(await ctrl.listar({ limite: '10' }, req, res)).toEqual({ pedidos: [], siguiente: null });
    expect((await ctrl.detalle(PEDIDO_ID, req, res)).id).toBe(PEDIDO_ID);
    await expect(ctrl.detalle('no-uuid', req, res)).rejects.toMatchObject({ status: 400 });

    const cancelado = await ctrl.cancelar(PEDIDO_ID, { versionEsperada: 1 }, req, res);
    expect(cancelado.estado).toBe('cancelado');

    const apagado = new PedidosClienteController(crearDeps(false).deps);
    await expect(apagado.detalle(PEDIDO_ID, req, res)).rejects.toBeInstanceOf(NotFoundException);
  });

  test('SSE de cliente y personal envían eventos en vivo y cierran suscripción al desconectar', async () => {
    const { deps, tiempoReal } = crearDeps(true);
    const clienteCtrl = new PedidosClienteController(deps);
    const personalCtrl = new PedidosPersonalController(deps);

    let closeCliente!: () => void;
    let closePersonal!: () => void;
    const resCli = crearResponseMock();
    const resPer = crearResponseMock();

    await clienteCtrl.eventos(
      PEDIDO_ID,
      {
        headers: {},
        sesion: { cuentaId: CUENTA_ID, rol: 'cliente' as const },
        on: (_e: 'close', cb: () => void) => {
          closeCliente = cb;
        },
      } as never,
      resCli,
    );
    await personalCtrl.eventos(
      {
        on: (_e: 'close', cb: () => void) => {
          closePersonal = cb;
        },
      } as never,
      resPer,
    );

    await tiempoReal.publicar({
      tipo: 'cola',
      pedidoId: PEDIDO_ID,
      cuentaId: CUENTA_ID,
      estado: 'en_preparacion',
      version: 2,
      ocurridoEn: '2026-12-02T12:02:00.000Z',
      cola: { ...COLA, estado: 'en_preparacion', version: 2 },
    });

    expect(resCli.headers.get('content-type')).toContain('text/event-stream');
    expect(resCli.chunks.some((c) => c.includes('en_preparacion'))).toBe(true);
    expect(resPer.chunks.some((c) => c.includes('event: pedido'))).toBe(true);

    closeCliente();
    closePersonal();
    expect(resCli.ended).toBe(true);
    expect(resPer.ended).toBe(true);
  });

  test('personal lista cola con filtro de estados, cambia estado y entrega con código', async () => {
    const { deps } = crearDeps(true);
    const ctrl = new PedidosPersonalController(deps);
    const res = crearResponseMock();
    const req = { sesion: { cuentaId: 'staff-1', rol: 'personal' as const } } as never;

    const cola = await ctrl.cola('pagado,listo', res);
    expect(cola.pedidos).toHaveLength(1);
    await expect(ctrl.cola('inventado', res)).rejects.toMatchObject({ status: 400 });

    const enPrep = await ctrl.cambiarEstado(
      PEDIDO_ID,
      { hacia: 'en_preparacion', versionEsperada: 2 },
      req,
      res,
    );
    expect(enPrep.estado).toBe('en_preparacion');

    const entregado = await ctrl.entregar(
      PEDIDO_ID,
      { codigoRetiro: 'ACDE34', versionEsperada: 3 },
      req,
      res,
    );
    expect(entregado.estado).toBe('entregado');
  });

  test('PedidosErrorFilter traduce PedidosError (con Retry-After), DominioPedidoError y AuthError', () => {
    const filter = new PedidosErrorFilter();
    const runFilter = (err: PedidosError | DominioPedidoError | AuthError) => {
      const res = crearResponseMock();
      const host = {
        switchToHttp: () => ({ getResponse: () => res }),
      } as unknown as ArgumentsHost;
      filter.catch(err, host);
      return res;
    };

    const r1 = runFilter(
      new PedidosError(503, 'saturado', 'Demasiados pedidos', {
        tiempoEsperaSegundos: 3,
        retryAfter: 3,
      }),
    );
    expect(r1.statusCode).toBe(503);
    expect(r1.headers.get('retry-after')).toBe('3');
    expect(r1.jsonBody).toMatchObject({ error: 'saturado', tiempoEsperaSegundos: 3 });

    const r2 = runFilter(new DominioPedidoError('transicion_no_permitida', 'No permitido'));
    expect(r2.statusCode).toBe(409);

    const r3 = runFilter(
      new AuthError(400, 'datos_invalidos', 'Inválido', {
        campos: [{ campo: 'versionEsperada', mensaje: 'Requerido' }],
      }),
    );
    expect(r3.statusCode).toBe(400);
    expect(r3.jsonBody).toMatchObject({
      campos: [{ campo: 'versionEsperada', mensaje: 'Requerido' }],
    });

    expect(PedidosModule).toBeDefined();
    expect(buildPedidosModule(crearDeps().deps)).toBeDefined();
  });
});
