import { describe, expect, jest, test } from '@jest/globals';
import { EstadoPedidoService } from './estado.service.js';
import type {
  CatalogoParaPedidos,
  PedidoConHistorial,
  PedidosRepositoryPort,
  TransicionPersistenciaInput,
  UsosCuponParaPedidos,
} from './puertos.js';
import type { EstadoPedido, Pedido } from '../dominio/tipos.js';
import {
  LimitadorCodigoRetiroMemoria,
  PublicadorTiempoRealMemoria,
} from '../infraestructura/tiempo-real.js';

const PEDIDO_ID = '11111111-1111-4111-8111-111111111111';
const CUENTA_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CUENTA_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const STAFF_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PROD_1 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function crearPedidoBase(estado: EstadoPedido, extra: Partial<Pedido> = {}): PedidoConHistorial {
  const ahora = new Date('2026-12-02T12:00:00.000Z');
  const pedido: Pedido = {
    id: PEDIDO_ID,
    numero: 'P-000001',
    codigoRetiro: 'ACDE34',
    cuentaId: CUENTA_1,
    estado,
    version: 1,
    subtotalCentavos: 500,
    descuentoCentavos: 0,
    totalCentavos: 500,
    moneda: 'USD',
    cupon: null,
    formaPago: estado === 'pendiente_pago' ? null : 'card',
    pagoId: estado === 'pendiente_pago' ? null : 'pay-1',
    motivoCancelacion: null,
    anonimizarAlTerminar: false,
    creadoEn: ahora,
    actualizadoEn: ahora,
    pagadoEn: estado === 'pendiente_pago' ? null : ahora,
    anonimizadoEn: null,
    lineas: [
      {
        productoId: PROD_1,
        nombre: 'Capuchino',
        descripcion: 'Con espuma cremosa',
        cantidad: 1,
        precioUnitarioCentavos: 500,
        descuentoCentavos: 0,
        totalCentavos: 500,
        menuVersion: 1,
        promociones: [],
      },
    ],
    ...extra,
  };
  return {
    pedido,
    historial: [
      {
        id: 1,
        desde: null,
        hacia: estado,
        autorTipo: 'cliente',
        autorId: CUENTA_1,
        motivo: null,
        ocurridoEn: ahora,
      },
    ],
  };
}

function crearEntornoEstado(inicial: PedidoConHistorial, opts: { stockTardioOk?: boolean } = {}) {
  const store = new Map<string, PedidoConHistorial>([[inicial.pedido.id, inicial]]);
  const eventosProcesados = new Set<string>();
  const outbox: Array<{ eventName: string; payload: Record<string, unknown> }> = [];
  let devolverLlamadas = 0;
  let liberarCuponLlamadas = 0;

  const repo = {
    obtenerPorId: jest.fn(async (id: string) => store.get(id) ?? null),
    listarPorCuenta: jest.fn(async (cuentaId: string) => ({
      pedidos: [...store.values()].map((r) => r.pedido).filter((p) => p.cuentaId === cuentaId),
      siguiente: null,
    })),
    listarCola: jest.fn(async (estados: readonly EstadoPedido[]) =>
      [...store.values()].map((r) => r.pedido).filter((p) => estados.includes(p.estado)),
    ),
    eventoYaProcesado: jest.fn(async (eventId: string) => eventosProcesados.has(eventId)),
    aplicarTransicion: jest.fn(async (input: TransicionPersistenciaInput) => {
      if (input.eventIdProcesado) {
        if (eventosProcesados.has(input.eventIdProcesado.eventId)) return null;
        eventosProcesados.add(input.eventIdProcesado.eventId);
      }
      const cur = store.get(input.pedidoId);
      if (
        !cur ||
        cur.pedido.version !== input.versionEsperada ||
        cur.pedido.estado !== input.desde
      ) {
        return null;
      }
      const ahora = new Date('2026-12-02T12:05:00.000Z');
      const updated: PedidoConHistorial = {
        pedido: {
          ...cur.pedido,
          estado: input.hacia,
          version: cur.pedido.version + 1,
          actualizadoEn: ahora,
          formaPago: input.formaPago ?? cur.pedido.formaPago,
          pagoId: input.pagoId ?? cur.pedido.pagoId,
          pagadoEn: input.pagadoEn ?? cur.pedido.pagadoEn,
          motivoCancelacion:
            input.hacia === 'cancelado'
              ? (input.motivoCancelacion ?? input.motivo ?? null)
              : cur.pedido.motivoCancelacion,
        },
        historial: [
          ...cur.historial,
          {
            id: cur.historial.length + 1,
            desde: input.desde,
            hacia: input.hacia,
            autorTipo: input.autorTipo,
            autorId: input.autorId,
            motivo: input.motivo,
            ocurridoEn: ahora,
          },
        ],
      };
      store.set(input.pedidoId, updated);
      outbox.push({ eventName: input.eventoOutbox.eventName, payload: input.eventoOutbox.payload });
      return updated;
    }),
    registrarEventoOutboxSinCambio: jest.fn<
      PedidosRepositoryPort['registrarEventoOutboxSinCambio']
    >(async (input) => {
      if (input.eventIdProcesado) {
        if (eventosProcesados.has(input.eventIdProcesado.eventId)) return false;
        eventosProcesados.add(input.eventIdProcesado.eventId);
      }
      outbox.push({ eventName: input.evento.eventName, payload: input.evento.payload });
      return true;
    }),
    cancelarCaducados: jest.fn(async ({ antesDe, ahora }) => {
      const cancelados: Pedido[] = [];
      for (const [id, reg] of store.entries()) {
        if (reg.pedido.estado === 'pendiente_pago' && reg.pedido.creadoEn < antesDe) {
          const nuevo: Pedido = {
            ...reg.pedido,
            estado: 'cancelado',
            version: reg.pedido.version + 1,
            motivoCancelacion: 'caducidad',
            actualizadoEn: ahora,
          };
          store.set(id, { ...reg, pedido: nuevo });
          cancelados.push(nuevo);
        }
      }
      return cancelados;
    }),
    anonimizarPorCuenta: jest.fn(async () => ({ anonimizados: 1, marcados: 0 })),
  } as unknown as PedidosRepositoryPort;

  const catalogo: CatalogoParaPedidos = {
    productosVigentes: jest.fn(async () => new Map()),
    descontar: jest.fn(async () =>
      (opts.stockTardioOk ?? true)
        ? { ok: true as const }
        : { ok: false as const, faltantes: [{ productoId: PROD_1, disponibles: 0 }] },
    ),
    devolverPorCancelacion: jest.fn(async () => {
      devolverLlamadas += 1;
    }),
  };

  const usosCupon: UsosCuponParaPedidos = {
    registrar: jest.fn<UsosCuponParaPedidos['registrar']>(async () => 'ok'),
    liberar: jest.fn(async () => {
      liberarCuponLlamadas += 1;
    }),
  };

  const tiempoReal = new PublicadorTiempoRealMemoria();
  const limitadorCodigo = new LimitadorCodigoRetiroMemoria();
  const service = new EstadoPedidoService(
    { repo, catalogo, usosCupon, tiempoReal, limitadorCodigo },
    { plazoPagoMinutos: 30, now: () => Date.parse('2026-12-02T12:40:00.000Z') },
  );

  return {
    service,
    repo,
    outbox,
    tiempoReal,
    get devolverLlamadas() {
      return devolverLlamadas;
    },
    get liberarCuponLlamadas() {
      return liberarCuponLlamadas;
    },
  };
}

describe('EstadoPedidoService — consultas, cola, entrega, cancelación y worker', () => {
  test('aísla pedidos por propietario (404 si es de otro cliente) y lista historial', async () => {
    const env = crearEntornoEstado(crearPedidoBase('pagado'));
    const propio = await env.service.obtenerParaCliente(PEDIDO_ID, CUENTA_1);
    expect(propio.numero).toBe('P-000001');
    await expect(env.service.obtenerParaCliente(PEDIDO_ID, CUENTA_2)).rejects.toMatchObject({
      status: 404,
      codigo: 'no_encontrado',
    });

    const lista = await env.service.listarParaCliente(CUENTA_1);
    expect(lista.pedidos).toHaveLength(1);
  });

  test('cliente cancela pedido pagado (wasPaid=true) pero recibe 409 no_cancelable si está en preparación', async () => {
    const envPagado = crearEntornoEstado(crearPedidoBase('pagado'));
    const cancelado = await envPagado.service.cancelarPorCliente(PEDIDO_ID, CUENTA_1, 1);
    expect(cancelado.estado).toBe('cancelado');
    expect(envPagado.outbox[0]).toMatchObject({
      eventName: 'pedido.cancelado',
      payload: { orderId: PEDIDO_ID, wasPaid: true },
    });
    expect(envPagado.liberarCuponLlamadas).toBe(1);
    expect(envPagado.devolverLlamadas).toBe(1);

    const envPrep = crearEntornoEstado(crearPedidoBase('en_preparacion'));
    await expect(envPrep.service.cancelarPorCliente(PEDIDO_ID, CUENTA_1, 1)).rejects.toMatchObject({
      status: 409,
      codigo: 'no_cancelable',
      extras: { estado: 'en_preparacion' },
    });
  });

  test('personal lista cola, avanza estados con 1 acción y detecta conflicto de versión (409)', async () => {
    const env = crearEntornoEstado(crearPedidoBase('pagado'));
    const cola = await env.service.listarColaPersonal();
    expect(cola).toHaveLength(1);
    expect(cola[0]).not.toHaveProperty('codigoRetiro');

    const enPrep = await env.service.cambiarEstadoPorPersonal(PEDIDO_ID, STAFF_1, {
      hacia: 'en_preparacion',
      versionEsperada: 1,
    });
    expect(enPrep.estado).toBe('en_preparacion');
    expect(enPrep.version).toBe(2);

    // Intento concurrente con versión obsoleta devuelve 409 con estado actualizado.
    await expect(
      env.service.cambiarEstadoPorPersonal(PEDIDO_ID, STAFF_1, {
        hacia: 'listo',
        versionEsperada: 1,
      }),
    ).rejects.toMatchObject({ status: 409, codigo: 'conflicto' });

    const listo = await env.service.cambiarEstadoPorPersonal(PEDIDO_ID, STAFF_1, {
      hacia: 'listo',
      versionEsperada: 2,
    });
    expect(listo.estado).toBe('listo');
    expect(env.outbox.map((e) => e.eventName)).toEqual(['pedido.en_preparacion', 'pedido.listo']);
  });

  test('entrega verifica código de retiro con límite de 5 intentos y emite pedido.entregado', async () => {
    const env = crearEntornoEstado(crearPedidoBase('listo'));

    for (let intento = 1; intento <= 4; intento += 1) {
      await expect(
        env.service.entregarPorPersonal(PEDIDO_ID, STAFF_1, {
          codigoRetiro: 'ZZZZZZ',
          versionEsperada: 1,
        }),
      ).rejects.toMatchObject({
        status: 422,
        codigo: 'codigo_incorrecto',
        extras: { intentosRestantes: 5 - intento },
      });
    }

    // 5to fallo bloquea con 429
    await expect(
      env.service.entregarPorPersonal(PEDIDO_ID, STAFF_1, {
        codigoRetiro: 'ZZZZZZ',
        versionEsperada: 1,
      }),
    ).rejects.toMatchObject({ status: 429, codigo: 'demasiados_intentos' });

    // En otro pedido listo, el código correcto entrega inmediatamente
    const envOk = crearEntornoEstado(crearPedidoBase('listo'));
    const entregado = await envOk.service.entregarPorPersonal(PEDIDO_ID, STAFF_1, {
      codigoRetiro: ' ac-de 34 ',
      versionEsperada: 1,
    });
    expect(entregado.estado).toBe('entregado');
    expect(envOk.outbox[0]?.eventName).toBe('pedido.entregado');
  });

  test('importeAPagar devuelve monto solo para titular en pendiente_pago', async () => {
    const env = crearEntornoEstado(crearPedidoBase('pendiente_pago'));
    expect(await env.service.importeAPagar(PEDIDO_ID, CUENTA_1)).toEqual({
      amountCents: 500,
      currency: 'USD',
    });
    expect(await env.service.importeAPagar(PEDIDO_ID, CUENTA_2)).toBeNull();

    const pagado = crearEntornoEstado(crearPedidoBase('pagado'));
    expect(await pagado.service.importeAPagar(PEDIDO_ID, CUENTA_1)).toBeNull();
  });

  test('registrarPago es idempotente por eventId, detecta importe inconsistente y maneja pago tardío (R4)', async () => {
    const env = crearEntornoEstado(crearPedidoBase('pendiente_pago'));
    const evento = {
      eventId: 'ev-1',
      orderId: PEDIDO_ID,
      paymentId: 'pay-1',
      method: 'card',
      amountCents: 500,
      confirmedAt: '2026-12-02T12:05:00.000Z',
    };
    await env.service.registrarPago(evento);
    await env.service.registrarPago(evento); // duplicado ignorado
    expect(env.outbox).toHaveLength(1);
    expect(env.outbox[0]?.eventName).toBe('pedido.pagado');

    // Importe inconsistente
    const envInc = crearEntornoEstado(crearPedidoBase('pendiente_pago'));
    await envInc.service.registrarPago({ ...evento, eventId: 'ev-2', amountCents: 999 });
    expect(envInc.outbox[0]?.eventName).toBe('pedido.pago_inconsistente');

    // Pago tardío tras caducidad CON existencias → reactiva a pagado
    const envTardioOk = crearEntornoEstado(
      crearPedidoBase('cancelado', { motivoCancelacion: 'caducidad' }),
      { stockTardioOk: true },
    );
    await envTardioOk.service.registrarPago({ ...evento, eventId: 'ev-3' });
    expect(envTardioOk.outbox[0]?.eventName).toBe('pedido.pagado');

    // Pago tardío tras caducidad SIN existencias → emite pedido.cancelado para reembolso
    const envTardioSin = crearEntornoEstado(
      crearPedidoBase('cancelado', { motivoCancelacion: 'caducidad' }),
      { stockTardioOk: false },
    );
    await envTardioSin.service.registrarPago({ ...evento, eventId: 'ev-4' });
    expect(envTardioSin.outbox[0]).toMatchObject({
      eventName: 'pedido.cancelado',
      payload: { reason: 'pago_tardio_sin_existencias', wasPaid: true },
    });
  });

  test('cancelarCaducados y anonimizarCliente ejecutan sus flujos idempotentes', async () => {
    const env = crearEntornoEstado(crearPedidoBase('pendiente_pago'));
    const count = await env.service.cancelarCaducados(new Date('2026-12-02T12:40:00.000Z'));
    expect(count).toBe(1);
    expect(env.devolverLlamadas).toBe(1);

    await env.service.anonimizarCliente({ eventId: 'ev-del', cuentaId: CUENTA_1 });
    expect(env.repo.anonimizarPorCuenta).toHaveBeenCalledTimes(1);
  });
});
