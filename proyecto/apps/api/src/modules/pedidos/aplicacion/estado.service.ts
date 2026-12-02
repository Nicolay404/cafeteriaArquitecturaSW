import { compararCodigoRetiro } from '../dominio/codigo-retiro.js';
import { validarTransicion } from '../dominio/estados.js';
import { DominioPedidoError } from '../dominio/tipos.js';
import type {
  EstadoPedido,
  NombreEventoPedido,
  Pedido,
  PedidoColaDto,
  PedidoDetalleDto,
  PedidoResumenDto,
} from '../dominio/tipos.js';
import {
  aPedidoCola,
  aPedidoDetalle,
  aPedidoResumen,
  CONTACTO_CAFETERIA_DEFAULT,
  PedidosError,
} from '../pedidos.deps.js';
import type {
  CatalogoParaPedidos,
  LimitadorCodigoRetiro,
  PedidosParaPagos,
  PedidosRepositoryPort,
  PedidosWorkerApi,
  PublicadorTiempoReal,
  UsosCuponParaPedidos,
} from './puertos.js';

export const ESTADOS_COLA_DEFAULT: readonly EstadoPedido[] = ['pagado', 'en_preparacion', 'listo'];

export interface EstadoPedidoConfig {
  readonly plazoPagoMinutos?: number;
  readonly contactoCafeteria?: string;
  readonly now?: () => number;
}

/**
 * T016, T024, T025, T027, T030, T031 — Consultas, transiciones de estado, cola del personal,
 * entrega con código de retiro, cancelación, caducidad, pago confirmado y anonimización.
 */
export class EstadoPedidoService implements PedidosParaPagos, PedidosWorkerApi {
  private readonly plazoPagoMinutos: number;
  private readonly contactoCafeteria: string;
  private readonly now: () => number;

  constructor(
    private readonly deps: {
      readonly repo: PedidosRepositoryPort;
      readonly catalogo: CatalogoParaPedidos;
      readonly usosCupon: UsosCuponParaPedidos;
      readonly tiempoReal: PublicadorTiempoReal;
      readonly limitadorCodigo: LimitadorCodigoRetiro;
    },
    config: EstadoPedidoConfig = {},
  ) {
    this.plazoPagoMinutos = Math.max(1, config.plazoPagoMinutos ?? 30);
    this.contactoCafeteria = config.contactoCafeteria ?? CONTACTO_CAFETERIA_DEFAULT;
    this.now = config.now ?? Date.now;
  }

  async obtenerParaCliente(pedidoId: string, cuentaId: string): Promise<PedidoDetalleDto> {
    const encontrado = await this.deps.repo.obtenerPorId(pedidoId);
    if (!encontrado || encontrado.pedido.cuentaId !== cuentaId) {
      throw new PedidosError(404, 'no_encontrado', 'No encontramos ese pedido.');
    }
    return aPedidoDetalle(encontrado.pedido, encontrado.historial);
  }

  async listarParaCliente(
    cuentaId: string,
    opciones: { cursor?: string | null; limite?: number } = {},
  ): Promise<{ pedidos: PedidoResumenDto[]; siguiente: string | null }> {
    const pagina = await this.deps.repo.listarPorCuenta(cuentaId, opciones);
    return {
      pedidos: pagina.pedidos.map(aPedidoResumen),
      siguiente: pagina.siguiente,
    };
  }

  async cancelarPorCliente(
    pedidoId: string,
    cuentaId: string,
    versionEsperada: number,
  ): Promise<PedidoDetalleDto> {
    const actual = await this.deps.repo.obtenerPorId(pedidoId);
    if (!actual || actual.pedido.cuentaId !== cuentaId) {
      throw new PedidosError(404, 'no_encontrado', 'No encontramos ese pedido.');
    }

    if (actual.pedido.version !== versionEsperada) {
      throw new PedidosError(
        409,
        'conflicto',
        'El pedido cambió mientras intentabas cancelarlo. Revisa su estado actual.',
        { pedido: aPedidoDetalle(actual.pedido, actual.historial) },
      );
    }

    let transicion;
    try {
      transicion = validarTransicion({
        desde: actual.pedido.estado,
        hacia: 'cancelado',
        actor: { tipo: 'cliente', cuentaId },
        motivo: 'Cancelado por el cliente',
      });
    } catch (error) {
      if (error instanceof DominioPedidoError && error.codigo === 'no_cancelable') {
        throw new PedidosError(409, 'no_cancelable', error.message, {
          estado: actual.pedido.estado,
          contacto: this.contactoCafeteria,
        });
      }
      throw error;
    }

    const cancelledAt = new Date(this.now()).toISOString();
    const actualizado = await this.deps.repo.aplicarTransicion({
      pedidoId,
      versionEsperada,
      desde: actual.pedido.estado,
      hacia: 'cancelado',
      autorTipo: 'cliente',
      autorId: cuentaId,
      motivo: transicion.motivoNormalizado,
      motivoCancelacion: 'cancelado_cliente',
      eventoOutbox: {
        eventName: 'pedido.cancelado',
        aggregateId: pedidoId,
        payload: {
          orderId: pedidoId,
          reason: transicion.motivoNormalizado ?? 'cancelado_cliente',
          cancelledAt,
          wasPaid: transicion.requiereReembolso,
          items: actual.pedido.lineas.map((l) => ({
            productId: l.productoId,
            quantity: l.cantidad,
          })),
        },
      },
    });

    if (!actualizado) {
      const refrescado = await this.deps.repo.obtenerPorId(pedidoId);
      throw new PedidosError(
        409,
        'conflicto',
        'El estado del pedido cambió al mismo tiempo. Revisa la versión actualizada.',
        refrescado
          ? { pedido: aPedidoDetalle(refrescado.pedido, refrescado.historial) }
          : undefined,
      );
    }

    await this.compensarTrasCancelacion(pedidoId);
    await this.notificarCambio(actualizado.pedido, true);
    return aPedidoDetalle(actualizado.pedido, actualizado.historial);
  }

  async listarColaPersonal(estados?: readonly EstadoPedido[]): Promise<PedidoColaDto[]> {
    const filtro = estados && estados.length > 0 ? estados : ESTADOS_COLA_DEFAULT;
    const pedidos = await this.deps.repo.listarCola(filtro);
    return pedidos.map(aPedidoCola);
  }

  async cambiarEstadoPorPersonal(
    pedidoId: string,
    personalCuentaId: string,
    input: {
      readonly hacia: 'en_preparacion' | 'listo' | 'cancelado';
      readonly versionEsperada: number;
      readonly motivo?: string | null;
    },
  ): Promise<PedidoColaDto> {
    const actual = await this.deps.repo.obtenerPorId(pedidoId);
    if (!actual) {
      throw new PedidosError(404, 'no_encontrado', 'No encontramos ese pedido.');
    }

    if (actual.pedido.version !== input.versionEsperada) {
      throw new PedidosError(
        409,
        'conflicto',
        'Otro miembro del personal actualizó este pedido. Revisa el estado actual.',
        { pedido: aPedidoCola(actual.pedido) },
      );
    }

    const transicion = validarTransicion({
      desde: actual.pedido.estado,
      hacia: input.hacia,
      actor: { tipo: 'personal', cuentaId: personalCuentaId },
      motivo: input.motivo ?? null,
    });

    const ahoraIso = new Date(this.now()).toISOString();
    const { eventName, payload } = this.construirEventoPersonal(
      actual.pedido,
      input.hacia,
      personalCuentaId,
      transicion.motivoNormalizado,
      transicion.requiereReembolso,
      ahoraIso,
    );

    const actualizado = await this.deps.repo.aplicarTransicion({
      pedidoId,
      versionEsperada: input.versionEsperada,
      desde: actual.pedido.estado,
      hacia: input.hacia,
      autorTipo: 'personal',
      autorId: personalCuentaId,
      motivo: transicion.motivoNormalizado,
      motivoCancelacion: input.hacia === 'cancelado' ? transicion.motivoNormalizado : null,
      eventoOutbox: { eventName, aggregateId: pedidoId, payload },
    });

    if (!actualizado) {
      const refrescado = await this.deps.repo.obtenerPorId(pedidoId);
      throw new PedidosError(
        409,
        'conflicto',
        'El pedido fue modificado en paralelo. Revisa el estado actualizado.',
        refrescado ? { pedido: aPedidoCola(refrescado.pedido) } : undefined,
      );
    }

    if (input.hacia === 'cancelado') {
      await this.compensarTrasCancelacion(pedidoId);
    }

    await this.notificarCambio(actualizado.pedido, true);
    return aPedidoCola(actualizado.pedido);
  }

  async entregarPorPersonal(
    pedidoId: string,
    personalCuentaId: string,
    input: { readonly codigoRetiro: string; readonly versionEsperada: number },
  ): Promise<PedidoColaDto> {
    const estadoBloqueo = await this.deps.limitadorCodigo.verificarBloqueo(pedidoId);
    if (estadoBloqueo.bloqueado) {
      throw new PedidosError(
        429,
        'demasiados_intentos',
        'Demasiados intentos fallidos con el código de retiro. Espera unos minutos antes de volver a intentarlo.',
        {
          intentosRestantes: 0,
          retryAfter: estadoBloqueo.reintentarEnSegundos ?? 900,
        },
      );
    }

    const actual = await this.deps.repo.obtenerPorId(pedidoId);
    if (!actual) {
      throw new PedidosError(404, 'no_encontrado', 'No encontramos ese pedido.');
    }

    if (actual.pedido.version !== input.versionEsperada) {
      throw new PedidosError(
        409,
        'conflicto',
        'El pedido cambió antes de confirmar la entrega. Revisa su estado actual.',
        { pedido: aPedidoCola(actual.pedido) },
      );
    }

    validarTransicion({
      desde: actual.pedido.estado,
      hacia: 'entregado',
      actor: { tipo: 'personal', cuentaId: personalCuentaId },
    });

    if (!compararCodigoRetiro(actual.pedido.codigoRetiro, input.codigoRetiro)) {
      const fallo = await this.deps.limitadorCodigo.registrarFallo(pedidoId);
      if (fallo.bloqueado) {
        throw new PedidosError(
          429,
          'demasiados_intentos',
          'Has agotado los 5 intentos para verificar el código de retiro. Intenta nuevamente en 15 minutos.',
          {
            intentosRestantes: 0,
            retryAfter: fallo.reintentarEnSegundos ?? 900,
          },
        );
      }
      throw new PedidosError(
        422,
        'codigo_incorrecto',
        `El código de retiro no coincide. Te quedan ${fallo.intentosRestantes} intentos.`,
        { intentosRestantes: fallo.intentosRestantes },
      );
    }

    const deliveredAt = new Date(this.now()).toISOString();
    const actualizado = await this.deps.repo.aplicarTransicion({
      pedidoId,
      versionEsperada: input.versionEsperada,
      desde: 'listo',
      hacia: 'entregado',
      autorTipo: 'personal',
      autorId: personalCuentaId,
      motivo: null,
      eventoOutbox: {
        eventName: 'pedido.entregado',
        aggregateId: pedidoId,
        payload: {
          orderId: pedidoId,
          customerId: actual.pedido.cuentaId,
          paymentMethod: actual.pedido.formaPago ?? 'card',
          totalCents: actual.pedido.totalCentavos,
          discountCents: actual.pedido.descuentoCentavos,
          items: actual.pedido.lineas.map((l) => ({
            productId: l.productoId,
            productName: l.nombre,
            quantity: l.cantidad,
            unitPriceCents: l.precioUnitarioCentavos,
            discountCents: l.descuentoCentavos,
            totalCents: l.totalCentavos,
          })),
          deliveredAt,
        },
      },
    });

    if (!actualizado) {
      const refrescado = await this.deps.repo.obtenerPorId(pedidoId);
      throw new PedidosError(
        409,
        'conflicto',
        'El pedido fue modificado en paralelo. Revisa su estado actual.',
        refrescado ? { pedido: aPedidoCola(refrescado.pedido) } : undefined,
      );
    }

    await this.deps.limitadorCodigo.limpiar(pedidoId).catch(() => {});
    await this.notificarCambio(actualizado.pedido, true);
    return aPedidoCola(actualizado.pedido);
  }

  /** T030 — `PedidosParaPagos`: devuelve importe oficial para que Pagos valide el cobro. */
  async importeAPagar(
    orderId: string,
    cuentaId: string,
  ): Promise<{ readonly amountCents: number; readonly currency: 'USD' } | null> {
    const encontrado = await this.deps.repo.obtenerPorId(orderId);
    if (
      !encontrado ||
      encontrado.pedido.cuentaId !== cuentaId ||
      encontrado.pedido.estado !== 'pendiente_pago'
    ) {
      return null;
    }
    return {
      amountCents: encontrado.pedido.totalCentavos,
      currency: encontrado.pedido.moneda,
    };
  }

  /**
   * T027 — Consumidor idempotente de `pago.confirmado` (R4):
   * - Deduplica por `eventId`.
   * - Verifica que `amountCents === pedido.totalCentavos`; si difiere, emite `pedido.pago_inconsistente`.
   * - Maneja pago tardío si el pedido caducó (`cancelado` con motivo `caducidad`).
   */
  async registrarPago(evento: {
    readonly eventId: string;
    readonly orderId: string;
    readonly paymentId: string;
    readonly method: string;
    readonly amountCents: number;
    readonly confirmedAt: string;
  }): Promise<void> {
    if (await this.deps.repo.eventoYaProcesado(evento.eventId)) return;

    const actual = await this.deps.repo.obtenerPorId(evento.orderId);
    if (!actual) return;

    const { pedido } = actual;
    const paidAtDate = new Date(evento.confirmedAt);

    // Importe inconsistente: no cambia el estado; solicita reembolso a Pagos (R4).
    if (evento.amountCents !== pedido.totalCentavos) {
      await this.deps.repo.registrarEventoOutboxSinCambio({
        eventIdProcesado: { eventId: evento.eventId, eventName: 'pago.confirmado' },
        evento: {
          eventName: 'pedido.pago_inconsistente',
          aggregateId: pedido.id,
          payload: {
            orderId: pedido.id,
            paymentId: evento.paymentId,
            expectedCents: pedido.totalCentavos,
            receivedCents: evento.amountCents,
          },
        },
      });
      return;
    }

    if (pedido.estado === 'pendiente_pago') {
      validarTransicion({
        desde: 'pendiente_pago',
        hacia: 'pagado',
        actor: { tipo: 'sistema', motivo: 'pago' },
      });
      const actualizado = await this.deps.repo.aplicarTransicion({
        pedidoId: pedido.id,
        versionEsperada: pedido.version,
        desde: 'pendiente_pago',
        hacia: 'pagado',
        autorTipo: 'sistema',
        autorId: null,
        motivo: null,
        formaPago: evento.method,
        pagoId: evento.paymentId,
        pagadoEn: paidAtDate,
        eventIdProcesado: { eventId: evento.eventId, eventName: 'pago.confirmado' },
        eventoOutbox: {
          eventName: 'pedido.pagado',
          aggregateId: pedido.id,
          payload: {
            orderId: pedido.id,
            paymentId: evento.paymentId,
            paidAt: evento.confirmedAt,
          },
        },
      });
      if (actualizado) {
        await this.notificarCambio(actualizado.pedido, true);
      }
      return;
    }

    // Pago tardío tras cancelación automática por caducidad (R4, edge case spec.md).
    if (pedido.estado === 'cancelado' && pedido.motivoCancelacion === 'caducidad') {
      const resStock = await this.deps.catalogo.descontar(
        pedido.lineas.map((l) => ({ productoId: l.productoId, cantidad: l.cantidad })),
        pedido.id,
      );
      if (resStock.ok) {
        validarTransicion({
          desde: 'cancelado',
          hacia: 'pagado',
          actor: { tipo: 'sistema', motivo: 'pago_tardio' },
          motivoCancelacionPrevio: pedido.motivoCancelacion,
        });
        const reactivado = await this.deps.repo.aplicarTransicion({
          pedidoId: pedido.id,
          versionEsperada: pedido.version,
          desde: 'cancelado',
          hacia: 'pagado',
          autorTipo: 'sistema',
          autorId: null,
          motivo: 'pago_tardio_reactivado',
          formaPago: evento.method,
          pagoId: evento.paymentId,
          pagadoEn: paidAtDate,
          eventIdProcesado: { eventId: evento.eventId, eventName: 'pago.confirmado' },
          eventoOutbox: {
            eventName: 'pedido.pagado',
            aggregateId: pedido.id,
            payload: {
              orderId: pedido.id,
              paymentId: evento.paymentId,
              paidAt: evento.confirmedAt,
            },
          },
        });
        if (reactivado) {
          await this.notificarCambio(reactivado.pedido, true);
        }
        return;
      }

      // Sin existencias al llegar pago tardío: pedir reembolso automático a Pagos.
      await this.deps.repo.registrarEventoOutboxSinCambio({
        eventIdProcesado: { eventId: evento.eventId, eventName: 'pago.confirmado' },
        evento: {
          eventName: 'pedido.cancelado',
          aggregateId: pedido.id,
          payload: {
            orderId: pedido.id,
            reason: 'pago_tardio_sin_existencias',
            cancelledAt: new Date(this.now()).toISOString(),
            wasPaid: true,
            items: pedido.lineas.map((l) => ({
              productId: l.productoId,
              quantity: l.cantidad,
            })),
          },
        },
      });
    }
  }

  /** T025 — Cancelación automática de pedidos `pendiente_pago` tras plazo configurable (R5). */
  async cancelarCaducados(ahora: Date = new Date(this.now()), lote = 50): Promise<number> {
    const antesDe = new Date(ahora.getTime() - this.plazoPagoMinutos * 60_000);
    const cancelados = await this.deps.repo.cancelarCaducados({ antesDe, lote, ahora });
    for (const pedido of cancelados) {
      await this.compensarTrasCancelacion(pedido.id);
      await this.notificarCambio(pedido, false);
    }
    return cancelados.length;
  }

  /** T031 — Anonimiza pedidos de una cuenta eliminada (R9, LOPDP). */
  async anonimizarCliente(evento: {
    readonly eventId: string;
    readonly cuentaId: string;
  }): Promise<void> {
    await this.deps.repo.anonimizarPorCuenta({
      eventId: evento.eventId,
      cuentaId: evento.cuentaId,
      ahora: new Date(this.now()),
    });
  }

  private construirEventoPersonal(
    pedido: Pedido,
    hacia: 'en_preparacion' | 'listo' | 'cancelado',
    actorId: string,
    motivo: string | null,
    wasPaid: boolean,
    ahoraIso: string,
  ): { eventName: NombreEventoPedido; payload: Record<string, unknown> } {
    if (hacia === 'en_preparacion') {
      return {
        eventName: 'pedido.en_preparacion',
        payload: { orderId: pedido.id, changedAt: ahoraIso, actorId },
      };
    }
    if (hacia === 'listo') {
      return {
        eventName: 'pedido.listo',
        payload: {
          orderId: pedido.id,
          numero: pedido.numero,
          customerId: pedido.cuentaId,
          readyAt: ahoraIso,
        },
      };
    }
    return {
      eventName: 'pedido.cancelado',
      payload: {
        orderId: pedido.id,
        reason: motivo ?? 'cancelado_personal',
        cancelledAt: ahoraIso,
        wasPaid,
        items: pedido.lineas.map((l) => ({
          productId: l.productoId,
          quantity: l.cantidad,
        })),
      },
    };
  }

  private async compensarTrasCancelacion(pedidoId: string): Promise<void> {
    await this.deps.usosCupon.liberar(pedidoId).catch(() => {});
    await this.deps.catalogo.devolverPorCancelacion?.(pedidoId).catch(() => {});
  }

  private async notificarCambio(pedido: Pedido, incluirCola: boolean): Promise<void> {
    const ocurridoEn = pedido.actualizadoEn.toISOString();
    await this.deps.tiempoReal
      .publicar({
        tipo: incluirCola ? 'cola' : 'estado',
        pedidoId: pedido.id,
        cuentaId: pedido.cuentaId,
        estado: pedido.estado,
        version: pedido.version,
        ocurridoEn,
        ...(incluirCola ? { cola: aPedidoCola(pedido) } : {}),
      })
      .catch(() => {});
  }
}
