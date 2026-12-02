import { describe, expect, test } from '@jest/globals';
import { esCancelablePorCliente, esFinal, textoEstado, validarTransicion } from './estados.js';
import { DominioPedidoError, ESTADOS_PEDIDO } from './tipos.js';
import type { Actor, EstadoPedido } from './tipos.js';

const CLIENTE: Actor = { tipo: 'cliente', cuentaId: 'cli-1' };
const PERSONAL: Actor = { tipo: 'personal', cuentaId: 'per-1' };
const SIS_PAGO: Actor = { tipo: 'sistema', motivo: 'pago' };
const SIS_CADUCIDAD: Actor = { tipo: 'sistema', motivo: 'caducidad' };
const SIS_PAGO_TARDIO: Actor = { tipo: 'sistema', motivo: 'pago_tardio' };

describe('Dominio — máquina de estados de Pedidos (FR-004, FR-005, R3, R4)', () => {
  test('cada estado tiene una etiqueta legible y los finales están bien clasificados', () => {
    for (const estado of ESTADOS_PEDIDO) {
      expect(textoEstado(estado).length).toBeGreaterThan(2);
    }
    expect(esFinal('entregado')).toBe(true);
    expect(esFinal('cancelado')).toBe(true);
    expect(esFinal('listo')).toBe(false);
    expect(esCancelablePorCliente('pendiente_pago')).toBe(true);
    expect(esCancelablePorCliente('pagado')).toBe(true);
    expect(esCancelablePorCliente('en_preparacion')).toBe(false);
  });

  test.each<[EstadoPedido, EstadoPedido, Actor, string | undefined, boolean]>([
    ['pendiente_pago', 'pagado', SIS_PAGO, undefined, false],
    ['pendiente_pago', 'cancelado', CLIENTE, undefined, false],
    ['pendiente_pago', 'cancelado', PERSONAL, 'Cliente solicitó cambio', false],
    ['pendiente_pago', 'cancelado', SIS_CADUCIDAD, undefined, false],
    ['pagado', 'en_preparacion', PERSONAL, undefined, false],
    ['pagado', 'cancelado', CLIENTE, 'Ya no alcanzo a pasar', true],
    ['pagado', 'cancelado', PERSONAL, 'Falta insumo de leche', true],
    ['en_preparacion', 'listo', PERSONAL, undefined, false],
    ['en_preparacion', 'cancelado', PERSONAL, 'Equipo averiado en barra', true],
    ['listo', 'entregado', PERSONAL, undefined, false],
  ])('permite %s → %s por %j (reembolso=%s)', (desde, hacia, actor, motivo, requiereReembolso) => {
    const res = validarTransicion({
      desde,
      hacia,
      actor,
      ...(motivo !== undefined ? { motivo } : {}),
    });
    expect(res.desde).toBe(desde);
    expect(res.hacia).toBe(hacia);
    expect(res.requiereReembolso).toBe(requiereReembolso);
  });

  test('permite reactivación controlada cancelado → pagado solo por pago tardío tras caducidad (R4)', () => {
    const res = validarTransicion({
      desde: 'cancelado',
      hacia: 'pagado',
      actor: SIS_PAGO_TARDIO,
      motivoCancelacionPrevio: 'caducidad',
    });
    expect(res).toEqual({
      desde: 'cancelado',
      hacia: 'pagado',
      motivoNormalizado: 'pago_tardio_reactivado',
      requiereReembolso: false,
    });

    expect(() =>
      validarTransicion({
        desde: 'cancelado',
        hacia: 'pagado',
        actor: SIS_PAGO_TARDIO,
        motivoCancelacionPrevio: 'Cancelado por cliente',
      }),
    ).toThrow(DominioPedidoError);
  });

  test.each<[EstadoPedido, EstadoPedido, Actor, string]>([
    ['pendiente_pago', 'listo', PERSONAL, 'transicion_no_permitida'],
    ['pendiente_pago', 'en_preparacion', PERSONAL, 'transicion_no_permitida'],
    ['pendiente_pago', 'pagado', PERSONAL, 'transicion_no_permitida'],
    ['pendiente_pago', 'pagado', CLIENTE, 'transicion_no_permitida'],
    ['pagado', 'listo', PERSONAL, 'transicion_no_permitida'],
    ['pagado', 'en_preparacion', CLIENTE, 'transicion_no_permitida'],
    ['en_preparacion', 'cancelado', CLIENTE, 'no_cancelable'],
    ['listo', 'cancelado', CLIENTE, 'no_cancelable'],
    ['listo', 'cancelado', PERSONAL, 'transicion_no_permitida'],
    ['entregado', 'cancelado', PERSONAL, 'transicion_no_permitida'],
    ['entregado', 'listo', PERSONAL, 'transicion_no_permitida'],
    ['cancelado', 'en_preparacion', PERSONAL, 'transicion_no_permitida'],
    ['pagado', 'cancelado', SIS_CADUCIDAD, 'transicion_no_permitida'],
  ])('rechaza %s → %s por %j con código %s', (desde, hacia, actor, codigoEsperado) => {
    try {
      validarTransicion({ desde, hacia, actor, motivo: 'Motivo de prueba' });
      throw new Error('Debió lanzar DominioPedidoError');
    } catch (error) {
      expect(error).toBeInstanceOf(DominioPedidoError);
      expect((error as DominioPedidoError).codigo).toBe(codigoEsperado);
    }
  });

  test('exige motivo de 3 a 200 caracteres cuando cancela el personal', () => {
    expect(() =>
      validarTransicion({
        desde: 'en_preparacion',
        hacia: 'cancelado',
        actor: PERSONAL,
        motivo: 'ab',
      }),
    ).toThrow(/motivo/i);

    expect(() =>
      validarTransicion({
        desde: 'en_preparacion',
        hacia: 'cancelado',
        actor: PERSONAL,
        motivo: 'x'.repeat(201),
      }),
    ).toThrow(/motivo/i);
  });
});
