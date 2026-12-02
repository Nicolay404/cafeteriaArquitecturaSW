// Contrato HTTP del Carrito (Spec #4, specs/004-carrito-compras/contracts/carrito-http.md).
// Forma de la respuesta de `api/carrito` que usa la web. Importes en centavos de USD.

export type TipoAvisoCarrito =
  | 'agotado'
  | 'retirado'
  | 'fuera_de_horario'
  | 'existencias_insuficientes'
  | 'cambio_precio'
  | 'fin_promocion';

export interface AvisoCarritoHttp {
  tipo: TipoAvisoCarrito;
  productoId: string;
  /** Si es verdadero, el carrito no se puede confirmar hasta resolverlo. */
  bloquea: boolean;
  precioAnteriorCentavos?: number;
  precioNuevoCentavos?: number;
  promocionId?: string;
  cantidadMaxima?: number;
}

export interface PromocionAplicadaHttp {
  promocionId: string;
  nombre: string;
  descuentoCentavos: number;
}

export interface LineaCarritoHttp {
  productoId: string;
  /** Ausente si el producto ya no está en el menú (aviso «retirado»). */
  nombre?: string;
  cantidad: number;
  precioBaseCentavos?: number;
  subtotalCentavos: number;
  descuentoCentavos: number;
  totalCentavos: number;
  promociones: PromocionAplicadaHttp[];
  avisos: AvisoCarritoHttp[];
}

export type EstadoCuponHttp =
  | { estado: 'aplicado'; promocionId: string }
  | { estado: 'monto_minimo'; faltanteCentavos: number }
  | { estado: 'agotado' | 'no_vigente' | 'no_valido' | 'sin_efecto' };

export interface AjusteCarritoHttp {
  productoId: string;
  cantidad: number;
  motivo: 'existencias' | 'maximo_producto';
}

export interface CarritoHttp {
  lineas: LineaCarritoHttp[];
  subtotalCentavos: number;
  descuentoCentavos: number;
  totalCentavos: number;
  avisos: AvisoCarritoHttp[];
  confirmable: boolean;
  puedeDeshacer: boolean;
  version: number;
  codigoCupon?: string;
  cupon?: EstadoCuponHttp;
  ajuste?: AjusteCarritoHttp;
}

export const unidadesEnCarrito = (carrito: Pick<CarritoHttp, 'lineas'>): number =>
  carrito.lineas.reduce((total, linea) => total + linea.cantidad, 0);
