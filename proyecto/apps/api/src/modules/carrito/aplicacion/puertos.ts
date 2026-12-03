// Puertos del Carrito (specs/004-carrito-compras/contracts/puertos.md). Los define el Carrito
// como consumidor; los adaptadores a Catálogo y Promociones viven en infraestructura/ (T010).
// Solo se importan tipos públicos de otros módulos, por su index.ts (constitución V).

import type { Cotizacion, SolicitudCotizacion } from '../../promociones/index.js';
import type { Carrito } from '../dominio/tipos.js';

/** Lo que el Carrito necesita saber de un producto en un instante. */
export interface ProductoParaCarrito {
  readonly productoId: string;
  readonly nombre: string;
  readonly estado: 'disponible' | 'agotado' | 'retirado';
  readonly precioBaseCentavos: number;
  readonly categoriaIds: readonly string[];
  readonly menuId: string;
  readonly dentroDeHorario: boolean;
  /** Solo si el producto gestiona existencias (spec 3, FR-008). */
  readonly existencias?: number;
}

export interface CatalogoParaCarrito {
  /** Los ids desconocidos o retirados aparecen con estado `retirado`. */
  productos(
    ids: readonly string[],
    instante: Date,
  ): Promise<ReadonlyMap<string, ProductoParaCarrito>>;
}

/** Coincide con `CotizadorPromociones.cotizar` de Promociones (spec 5). */
export interface PreciosParaCarrito {
  cotizar(solicitud: SolicitudCotizacion): Promise<Cotizacion>;
}

export class ConflictoCarrito extends Error {
  constructor() {
    super('El carrito cambió en otro dispositivo; se volvió a leer antes de aplicar el cambio.');
    this.name = 'ConflictoCarrito';
  }
}

export interface AlmacenCarritos {
  /** Carrito guardado del cliente, o undefined si no tiene. */
  obtener(cuentaId: string): Promise<Carrito | undefined>;
  /**
   * Guarda si la versión guardada sigue siendo `carrito.version` y devuelve el carrito con la
   * versión nueva. Si otro dispositivo guardó antes, lanza ConflictoCarrito (research R3).
   */
  guardar(carrito: Carrito): Promise<Carrito>;
  /**
   * Borra el carrito de la fuente de verdad y de la copia rápida; idempotente. Si no puede borrar
   * alguna de las dos, falla para que se reintente: un carrito olvidado no puede seguir guardado
   * (LOPDP, T014).
   */
  borrar(cuentaId: string): Promise<void>;
}

export type Reloj = () => Date;
