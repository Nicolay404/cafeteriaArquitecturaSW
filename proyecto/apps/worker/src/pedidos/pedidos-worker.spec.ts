import { describe, expect, jest, test } from '@jest/globals';
import { PedidosWorker } from './pedidos-worker.js';
import type { PedidosWorkerPort } from './pedidos-worker.js';

describe('PedidosWorker — eventos y caducidad (T025, T027, T031)', () => {
  function crearWorker() {
    const api: PedidosWorkerPort = {
      registrarPago: jest.fn(async () => {}),
      cancelarCaducados: jest.fn(async () => 2),
      anonimizarCliente: jest.fn(async () => {}),
    };
    const errores: unknown[] = [];
    const worker = new PedidosWorker(api, {
      loteCaducidad: 25,
      now: () => new Date('2026-12-02T13:00:00.000Z'),
      onError: (e) => errores.push(e),
    });
    return { api, worker, errores };
  }

  test('despacha pago.confirmado, ignora pago.rechazado y procesa cliente.eliminado', async () => {
    const { api, worker } = crearWorker();

    expect(
      await worker.procesarEvento({
        eventId: 'ev-1',
        eventName: 'pago.confirmado',
        payload: {
          orderId: 'ord-1',
          paymentId: 'pay-1',
          method: 'card',
          amountCents: 650,
          confirmedAt: '2026-12-02T12:55:00.000Z',
        },
      }),
    ).toBe('procesado');
    expect(api.registrarPago).toHaveBeenCalledWith({
      eventId: 'ev-1',
      orderId: 'ord-1',
      paymentId: 'pay-1',
      method: 'card',
      amountCents: 650,
      confirmedAt: '2026-12-02T12:55:00.000Z',
    });

    expect(
      await worker.procesarEvento({
        eventId: 'ev-2',
        eventName: 'pago.rechazado',
        payload: { orderId: 'ord-1' },
      }),
    ).toBe('ignorado');

    expect(
      await worker.procesarEvento({
        eventId: 'ev-3',
        eventName: 'cliente.eliminado',
        payload: { cuentaId: 'cli-1' },
      }),
    ).toBe('procesado');
    expect(api.anonimizarCliente).toHaveBeenCalledWith({ eventId: 'ev-3', cuentaId: 'cli-1' });

    expect(
      await worker.procesarEvento({
        eventId: 'ev-4',
        eventName: 'evento.desconocido',
        payload: {},
      }),
    ).toBe('ignorado');
  });

  test('ejecuta ciclo de caducidad, captura errores sin caer y detiene el temporizador', async () => {
    const { api, worker, errores } = crearWorker();
    expect(await worker.ejecutarCicloCaducidad()).toBe(2);
    expect(api.cancelarCaducados).toHaveBeenCalledWith(new Date('2026-12-02T13:00:00.000Z'), 25);

    (
      api.cancelarCaducados as jest.Mock<PedidosWorkerPort['cancelarCaducados']>
    ).mockRejectedValueOnce(new Error('pg_timeout'));
    expect(await worker.ejecutarCicloCaducidad()).toBe(0);
    expect(errores).toHaveLength(1);

    const handle = worker.iniciarCaducidadPeriodica(60_000);
    handle.stop();
  });
});
