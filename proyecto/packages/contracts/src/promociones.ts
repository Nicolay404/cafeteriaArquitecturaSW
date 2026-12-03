// Contrato HTTP de la administración de promociones (Spec #5, contracts/admin-http.md).
// Lo comparten la API (`/api/admin/promociones`) y las pantallas de administración (T023).
// Dinero en centavos enteros; porcentajes en puntos básicos (2000 = 20 %); fechas locales de la
// cafetería en formato `AAAA-MM-DDTHH:mm`.

export type EstadoPromocion = 'activa' | 'pausada' | 'archivada';
export type AccionPromocion = 'pausar' | 'reanudar' | 'archivar';

export type ValorPromocionHttp =
  | { tipo: 'porcentaje'; puntosBasicos: number }
  | { tipo: 'monto_fijo'; centavos: number }
  | { tipo: 'nxm'; lleva: number; paga: number }
  | {
      tipo: 'combo';
      productos: { productoId: string; cantidad: number }[];
      precioCentavos: number;
    };

export type TipoPromocion = ValorPromocionHttp['tipo'];

export interface AlcanceHttp {
  productoIds: string[];
  categoriaIds: string[];
  menuIds: string[];
}

/** Cuerpo de `POST /api/admin/promociones` (y de `PUT`, con `revisionEsperada`). */
export interface PromocionEntradaHttp {
  nombre: string;
  valor: ValorPromocionHttp;
  alcance: AlcanceHttp;
  inicio: string;
  fin: string;
  etiquetaFestividad?: string;
  prioridad?: number;
  acumulable?: boolean;
  montoMinimoCentavos?: number;
  cupon?: { codigo: string; limiteUsos?: number };
}

export interface PromocionHttp {
  id: string;
  nombre: string;
  valor: ValorPromocionHttp;
  alcance: AlcanceHttp;
  /** Instantes UTC (ISO-8601). */
  inicio: string;
  fin: string;
  /** Las mismas fechas en hora local de la cafetería, `AAAA-MM-DDTHH:mm`. */
  inicioLocal: string;
  finLocal: string;
  etiquetaFestividad?: string;
  prioridad: number;
  acumulable: boolean;
  montoMinimoCentavos?: number;
  cupon?: { codigo: string; limiteUsos?: number };
  usos: number;
  estado: EstadoPromocion;
  version: number;
}

export interface CambioPromocionHttp {
  id: number;
  promocionId: string;
  actorId: string;
  accion: 'crear' | 'editar' | AccionPromocion;
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
  creadoEn: string;
}

export interface DetallePromocionHttp {
  promocion: PromocionHttp;
  historial: CambioPromocionHttp[];
}

export interface SimulacionEntradaHttp {
  instante: string;
  codigoCupon?: string;
  lineas: { productoId: string; cantidad: number }[];
}

export interface PromocionAplicadaHttp {
  promocionId: string;
  nombre: string;
  descuentoCentavos: number;
}

export type EstadoCuponHttp =
  | { estado: 'aplicado'; promocionId: string }
  | { estado: 'monto_minimo'; faltanteCentavos: number }
  | { estado: 'agotado' | 'no_vigente' | 'no_valido' | 'sin_efecto' };

export interface CotizacionHttp {
  instante: string;
  lineas: {
    productoId: string;
    cantidad: number;
    precioBaseCentavos: number;
    subtotalCentavos: number;
    descuentoCentavos: number;
    totalCentavos: number;
    promociones: PromocionAplicadaHttp[];
  }[];
  subtotalCentavos: number;
  descuentoCentavos: number;
  totalCentavos: number;
  promocionesAplicadas: PromocionAplicadaHttp[];
  cupon?: EstadoCuponHttp;
}
