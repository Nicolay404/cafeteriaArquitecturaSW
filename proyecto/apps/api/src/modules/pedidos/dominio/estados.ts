// Máquina de estados de Pedidos (FR-004, FR-005, US3.3, US4.1–US4.2, R3 y R4).

import { DominioPedidoError } from './tipos.js';
import type { Actor, EstadoPedido } from './tipos.js';

export const MOTIVO_MIN_LEN = 3;
export const MOTIVO_MAX_LEN = 200;

export const ETIQUETAS_ESTADO: Readonly<Record<EstadoPedido, string>> = {
  pendiente_pago: 'Pendiente de pago',
  pagado: 'Pagado',
  en_preparacion: 'En preparación',
  listo: 'Listo para retirar',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

export function textoEstado(estado: EstadoPedido): string {
  return ETIQUETAS_ESTADO[estado];
}

export function esFinal(estado: EstadoPedido): boolean {
  return estado === 'entregado' || estado === 'cancelado';
}

export function esCancelablePorCliente(estado: EstadoPedido): boolean {
  return estado === 'pendiente_pago' || estado === 'pagado';
}

export interface ContextoTransicion {
  readonly desde: EstadoPedido;
  readonly hacia: EstadoPedido;
  readonly actor: Actor;
  readonly motivo?: string | null;
  readonly motivoCancelacionPrevio?: string | null;
}

export interface ResultadoTransicion {
  readonly desde: EstadoPedido;
  readonly hacia: EstadoPedido;
  readonly motivoNormalizado: string | null;
  readonly requiereReembolso: boolean;
}

function normalizarMotivoObligatorio(motivo: string | null | undefined): string {
  const limpio = (motivo ?? '').trim();
  if (limpio.length < MOTIVO_MIN_LEN || limpio.length > MOTIVO_MAX_LEN) {
    throw new DominioPedidoError(
      'motivo_requerido',
      `Indica un motivo de entre ${MOTIVO_MIN_LEN} y ${MOTIVO_MAX_LEN} caracteres para cancelar el pedido.`,
    );
  }
  return limpio;
}

function validarCancelacion(ctx: ContextoTransicion): ResultadoTransicion {
  const { desde, actor, motivo } = ctx;

  if (actor.tipo === 'cliente') {
    if (!esCancelablePorCliente(desde)) {
      throw new DominioPedidoError(
        'no_cancelable',
        'El pedido ya está en preparación o finalizado y no puede cancelarse desde la aplicación.',
        { estado: desde },
      );
    }
    const limpio = motivo?.trim() || null;
    return {
      desde,
      hacia: 'cancelado',
      motivoNormalizado: limpio,
      requiereReembolso: desde === 'pagado',
    };
  }

  if (actor.tipo === 'personal') {
    if (desde !== 'pendiente_pago' && desde !== 'pagado' && desde !== 'en_preparacion') {
      throw new DominioPedidoError(
        'transicion_no_permitida',
        `No es posible cancelar un pedido en estado "${textoEstado(desde)}".`,
        { desde, hacia: 'cancelado' },
      );
    }
    const limpio = normalizarMotivoObligatorio(motivo);
    return {
      desde,
      hacia: 'cancelado',
      motivoNormalizado: limpio,
      requiereReembolso: desde === 'pagado' || desde === 'en_preparacion',
    };
  }

  // Sistema: solo caducidad desde pendiente_pago
  if (desde === 'pendiente_pago' && actor.motivo === 'caducidad') {
    return {
      desde,
      hacia: 'cancelado',
      motivoNormalizado: 'caducidad',
      requiereReembolso: false,
    };
  }

  throw new DominioPedidoError(
    'transicion_no_permitida',
    `El sistema no puede cancelar un pedido desde "${textoEstado(desde)}" con ese motivo.`,
    { desde, hacia: 'cancelado' },
  );
}

/**
 * Valida una transición según la tabla de R3 y la reactivación controlada de R4
 * (pago tardío únicamente cuando el pedido fue cancelado por caducidad).
 */
export function validarTransicion(ctx: ContextoTransicion): ResultadoTransicion {
  const { desde, hacia, actor, motivo, motivoCancelacionPrevio } = ctx;

  if (hacia === 'cancelado') {
    return validarCancelacion(ctx);
  }

  // Reactivación excepcional por pago tardío tras caducidad (R4, edge case spec.md)
  if (
    desde === 'cancelado' &&
    hacia === 'pagado' &&
    actor.tipo === 'sistema' &&
    actor.motivo === 'pago_tardio' &&
    motivoCancelacionPrevio === 'caducidad'
  ) {
    return {
      desde,
      hacia,
      motivoNormalizado: 'pago_tardio_reactivado',
      requiereReembolso: false,
    };
  }

  if (esFinal(desde)) {
    throw new DominioPedidoError(
      'transicion_no_permitida',
      `El pedido ya está en estado final "${textoEstado(desde)}" y no admite cambios.`,
      { desde, hacia },
    );
  }

  if (desde === 'pendiente_pago' && hacia === 'pagado') {
    if (actor.tipo !== 'sistema' || actor.motivo !== 'pago') {
      throw new DominioPedidoError(
        'transicion_no_permitida',
        'Solo la confirmación de pago puede marcar el pedido como pagado.',
        { desde, hacia },
      );
    }
    return { desde, hacia, motivoNormalizado: null, requiereReembolso: false };
  }

  const avancePersonal =
    (desde === 'pagado' && hacia === 'en_preparacion') ||
    (desde === 'en_preparacion' && hacia === 'listo') ||
    (desde === 'listo' && hacia === 'entregado');

  if (avancePersonal) {
    if (actor.tipo !== 'personal') {
      throw new DominioPedidoError(
        'transicion_no_permitida',
        'Solo el personal autorizado puede avanzar el estado del pedido.',
        { desde, hacia },
      );
    }
    return {
      desde,
      hacia,
      motivoNormalizado: motivo?.trim() || null,
      requiereReembolso: false,
    };
  }

  throw new DominioPedidoError(
    'transicion_no_permitida',
    `No se permite pasar de "${textoEstado(desde)}" a "${textoEstado(hacia)}".`,
    { desde, hacia },
  );
}
