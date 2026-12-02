// T025, T027, T031 — Coordinador del worker de Pedidos (caducidad de pendientes y consumo de eventos).
// Sin acoplamiento a tablas ni clases internas de otros módulos (Constitución V).

export interface PedidosWorkerPort {
  registrarPago(evento: {
    readonly eventId: string;
    readonly orderId: string;
    readonly paymentId: string;
    readonly method: string;
    readonly amountCents: number;
    readonly confirmedAt: string;
  }): Promise<void>;
  cancelarCaducados(ahora: Date, lote?: number): Promise<number>;
  anonimizarCliente(evento: { readonly eventId: string; readonly cuentaId: string }): Promise<void>;
}

export interface SobreEventoEntrante {
  readonly eventId: string;
  readonly eventName: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface PedidosWorkerOpciones {
  readonly loteCaducidad?: number;
  readonly now?: () => Date;
  readonly onError?: (error: unknown) => void;
}

export class PedidosWorker {
  private readonly loteCaducidad: number;
  private readonly now: () => Date;
  private readonly onError: (error: unknown) => void;

  constructor(
    private readonly api: PedidosWorkerPort,
    opciones: PedidosWorkerOpciones = {},
  ) {
    this.loteCaducidad = opciones.loteCaducidad ?? 50;
    this.now = opciones.now ?? (() => new Date());
    this.onError = opciones.onError ?? (() => {});
  }

  /**
   * Despacha eventos consumidos desde la cola (entrega at-least-once, idempotentes en `api`).
   */
  async procesarEvento(sobre: SobreEventoEntrante): Promise<'procesado' | 'ignorado'> {
    if (sobre.eventName === 'pago.confirmado') {
      const p = sobre.payload;
      await this.api.registrarPago({
        eventId: sobre.eventId,
        orderId: String(p['orderId'] ?? ''),
        paymentId: String(p['paymentId'] ?? ''),
        method: String(p['method'] ?? 'card'),
        amountCents: Number(p['amountCents'] ?? 0),
        confirmedAt: String(p['confirmedAt'] ?? this.now().toISOString()),
      });
      return 'procesado';
    }

    if (sobre.eventName === 'pago.rechazado') {
      // R4 / contracts/eventos.md: el pedido permanece `pendiente_pago` hasta caducar o reintentar.
      return 'ignorado';
    }

    if (sobre.eventName === 'cliente.eliminado') {
      const p = sobre.payload;
      await this.api.anonimizarCliente({
        eventId: sobre.eventId,
        cuentaId: String(p['cuentaId'] ?? p['customerId'] ?? ''),
      });
      return 'procesado';
    }

    return 'ignorado';
  }

  async ejecutarCicloCaducidad(ahora: Date = this.now()): Promise<number> {
    try {
      return await this.api.cancelarCaducados(ahora, this.loteCaducidad);
    } catch (error) {
      this.onError(error);
      return 0;
    }
  }

  iniciarCaducidadPeriodica(intervaloMs = 60_000): { stop: () => void } {
    const timer = setInterval(() => {
      void this.ejecutarCicloCaducidad();
    }, intervaloMs);
    timer.unref();
    return {
      stop: () => clearInterval(timer),
    };
  }
}
