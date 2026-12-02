// Puertos que Pedidos necesita de otros módulos y de infraestructura
// (specs/006-pedidos/contracts/puertos.md y pedidos-api.md). Constitución V.

import type { CotizacionEntrada, ProductoCatalogoVigente } from '../dominio/copia.js';
import type {
  CambioEstado,
  EstadoPedido,
  LineaPedido,
  NombreEventoPedido,
  Pedido,
  PedidoColaDto,
  RegistroIdempotencia,
} from '../dominio/tipos.js';

export interface CarritoParaConfirmar {
  readonly revision: number;
  readonly cupon: string | null;
  readonly lineas: readonly { readonly productoId: string; readonly cantidad: number }[];
}

/** Spec #4 Carrito (`CarritoApi`): BLOQUEADO(4) hasta integración en `main`. */
export interface CarritoParaPedidos {
  paraConfirmar(cuentaId: string): Promise<CarritoParaConfirmar>;
  /** Idempotente por `(cuentaId, pedidoId)`. */
  vaciarTrasPedido(cuentaId: string, pedidoId: string): Promise<void>;
}

export interface CotizacionConPromociones extends CotizacionEntrada {
  readonly promocionIdsAplicadas: readonly string[];
  readonly cuponInvalido?: string | undefined;
}

/** Spec #5 Promociones (`CotizadorPromociones`): cotiza líneas y cupón en servidor. */
export interface CotizadorParaPedidos {
  cotizar(solicitud: {
    readonly lineas: readonly {
      readonly productoId: string;
      readonly cantidad: number;
      readonly precioUnitarioCentavos: number;
      readonly categoriaIds: readonly string[];
      readonly menuIds: readonly string[];
    }[];
    readonly cupon: string | null;
    readonly sujeto: string;
  }): Promise<CotizacionConPromociones>;
}

/** Spec #5 Promociones (PR #35): consume y libera usos de cupón por `pedidoId`. */
export interface UsosCuponParaPedidos {
  registrar(
    pedidoId: string,
    sujeto: string,
    promocionIds: readonly string[],
  ): Promise<'ok' | 'agotado'>;
  liberar(pedidoId: string): Promise<void>;
}

export interface FaltanteProducto {
  readonly productoId: string;
  readonly disponibles: number;
}

export type ResultadoDescuentoCatalogo =
  { readonly ok: true } | { readonly ok: false; readonly faltantes: readonly FaltanteProducto[] };

/** Spec #3 Catálogo: consulta productos vigentes y descuenta existencias de forma idempotente. */
export interface CatalogoParaPedidos {
  productosVigentes(ids: readonly string[]): Promise<ReadonlyMap<string, ProductoCatalogoVigente>>;
  descontar(
    items: readonly { readonly productoId: string; readonly cantidad: number }[],
    pedidoId: string,
  ): Promise<ResultadoDescuentoCatalogo>;
  /** Opcional (COORD con Catálogo, T026): devuelve existencias al cancelar/caducar. */
  devolverPorCancelacion?(pedidoId: string): Promise<void>;
}

export interface EventoTiempoReal {
  readonly tipo: 'estado' | 'cola';
  readonly pedidoId: string;
  readonly cuentaId: string | null;
  readonly estado: EstadoPedido;
  readonly version: number;
  readonly ocurridoEn: string;
  readonly cola?: PedidoColaDto;
}

export interface PublicadorTiempoReal {
  publicar(evento: EventoTiempoReal): Promise<void>;
  suscribir(handler: (evento: EventoTiempoReal) => void): () => void;
}

export interface ResultadoIntentoCodigo {
  readonly bloqueado: boolean;
  readonly intentosRestantes: number;
  readonly reintentarEnSegundos?: number;
}

/** Límite de 5 intentos fallidos por pedido cada 15 min al verificar código de retiro (R2). */
export interface LimitadorCodigoRetiro {
  verificarBloqueo(pedidoId: string): Promise<ResultadoIntentoCodigo>;
  registrarFallo(pedidoId: string): Promise<ResultadoIntentoCodigo>;
  limpiar(pedidoId: string): Promise<void>;
}

export interface EventoOutboxEntrada {
  readonly eventId?: string;
  readonly eventName: NombreEventoPedido;
  readonly aggregateId: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface CrearPedidoInput {
  readonly id: string;
  readonly codigoRetiro: string;
  readonly cuentaId: string;
  readonly claveIdempotencia: string;
  readonly subtotalCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly cupon: string | null;
  readonly lineas: readonly LineaPedido[];
  readonly eventoOutbox: EventoOutboxEntrada;
}

export interface TransicionPersistenciaInput {
  readonly pedidoId: string;
  readonly versionEsperada: number;
  readonly desde: EstadoPedido;
  readonly hacia: EstadoPedido;
  readonly autorTipo: 'cliente' | 'personal' | 'sistema';
  readonly autorId: string | null;
  readonly motivo: string | null;
  readonly formaPago?: string | null;
  readonly pagoId?: string | null;
  readonly pagadoEn?: Date | null;
  readonly motivoCancelacion?: string | null;
  readonly eventoOutbox: EventoOutboxEntrada;
  readonly eventIdProcesado?: { readonly eventId: string; readonly eventName: string };
}

export interface ResultadoReservaIdempotencia {
  readonly reservada: boolean;
  readonly registro: RegistroIdempotencia;
}

export interface PedidoConHistorial {
  readonly pedido: Pedido;
  readonly historial: readonly CambioEstado[];
}

export interface ListaPedidosPaginada {
  readonly pedidos: readonly Pedido[];
  readonly siguiente: string | null;
}

/** Contrato del repositorio transaccional de `orders` (T007, T010). */
export interface PedidosRepositoryPort {
  reservarIdempotencia(input: {
    cuentaId: string;
    clave: string;
    pedidoId: string;
    huella: string;
  }): Promise<ResultadoReservaIdempotencia>;

  marcarIdempotenciaFallida(
    cuentaId: string,
    clave: string,
    respuesta: Record<string, unknown>,
  ): Promise<void>;

  purgarIdempotenciaExpirada(antesDe: Date): Promise<number>;

  crearPedidoTransaccional(input: CrearPedidoInput): Promise<PedidoConHistorial>;

  obtenerPorId(pedidoId: string): Promise<PedidoConHistorial | null>;

  listarPorCuenta(
    cuentaId: string,
    opciones?: { cursor?: string | null; limite?: number },
  ): Promise<ListaPedidosPaginada>;

  tieneEnCurso(cuentaId: string): Promise<boolean>;

  listarCola(estados: readonly EstadoPedido[]): Promise<readonly Pedido[]>;

  aplicarTransicion(input: TransicionPersistenciaInput): Promise<PedidoConHistorial | null>;

  registrarEventoOutboxSinCambio(input: {
    evento: EventoOutboxEntrada;
    eventIdProcesado?: { readonly eventId: string; readonly eventName: string };
  }): Promise<boolean>;

  eventoYaProcesado(eventId: string): Promise<boolean>;

  cancelarCaducados(input: {
    antesDe: Date;
    lote: number;
    ahora: Date;
  }): Promise<readonly Pedido[]>;

  anonimizarPorCuenta(input: {
    eventId: string;
    cuentaId: string;
    ahora: Date;
  }): Promise<{ anonimizados: number; marcados: number }>;
}

/** Interfaz propuesta para Spec #7 Pagos (COORD, `contracts/pedidos-api.md`). */
export interface PedidosParaPagos {
  importeAPagar(
    orderId: string,
    cuentaId: string,
  ): Promise<{ readonly amountCents: number; readonly currency: 'USD' } | null>;
}

/** Operaciones idempotentes consumidas por el worker (`contracts/pedidos-api.md`). */
export interface PedidosWorkerApi {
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
