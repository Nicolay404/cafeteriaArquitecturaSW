// Tipos del dominio del Carrito (specs/004-carrito-compras/data-model.md).
// El carrito guarda solo productos, cantidades y lo último que vio el cliente; nunca un precio
// con el que se cobre (FR-005). Se identifica por el `cuentaId` de la sesión de Identidad.

export interface Limites {
  readonly maxPorProducto: number;
  readonly maxPorCarrito: number;
  readonly diasInactividad: number;
}

/** Valores por defecto del spec (Assumptions); configurables. */
export const LIMITES_POR_DEFECTO: Limites = {
  maxPorProducto: 20,
  maxPorCarrito: 50,
  diasInactividad: 30,
};

/** Lo último que se le mostró al cliente de una línea; base de los avisos (research R1, R7). */
export interface VistaLinea {
  readonly precioBaseCentavos: number;
  readonly promocionIds: readonly string[];
}

export interface Linea {
  readonly productoId: string;
  readonly cantidad: number;
  readonly agregadaEn: Date;
  readonly vista?: VistaLinea;
}

export type UltimaEliminacion =
  | { readonly tipo: 'linea'; readonly linea: Linea; readonly posicion: number }
  | { readonly tipo: 'vaciado'; readonly lineas: readonly Linea[] };

export interface Carrito {
  readonly cuentaId: string;
  readonly lineas: readonly Linea[];
  readonly codigoCupon?: string;
  readonly ultimaEliminacion?: UltimaEliminacion;
  readonly ultimaActividad: Date;
  /** Últimos pedidos que ya vaciaron este carrito; hacen idempotente vaciarTrasPedido (T017). */
  readonly pedidosAtendidos?: readonly string[];
  /** Bloqueo optimista; lo incrementa el almacén al guardar (research R3). */
  readonly version: number;
}

export type MotivoAjuste = 'existencias' | 'maximo_producto';

/** La cantidad pedida se limitó; la interfaz explica por qué (FR-008, casos límite). */
export interface Ajuste {
  readonly productoId: string;
  readonly cantidad: number;
  readonly motivo: MotivoAjuste;
}

export type TipoAviso =
  | 'agotado'
  | 'retirado'
  | 'fuera_de_horario'
  | 'existencias_insuficientes'
  | 'cambio_precio'
  | 'fin_promocion';

export interface AvisoCarrito {
  readonly tipo: TipoAviso;
  readonly productoId: string;
  /** Si es verdadero, el carrito no se puede confirmar hasta resolverlo (FR-007). */
  readonly bloquea: boolean;
  readonly precioAnteriorCentavos?: number;
  readonly precioNuevoCentavos?: number;
  readonly promocionId?: string;
  readonly cantidadMaxima?: number;
}
