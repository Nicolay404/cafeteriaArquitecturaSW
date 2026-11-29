import type {
  Disponibilidad,
  TipoMimeImagen,
} from '../../../../../packages/contracts/src/catalogo.js';
import type { InstantaneaMenu } from './horarios.js';

// Puertos públicos del módulo Catálogo (Constitución V: comunicación entre módulos solo por interfaces).

export interface ImagenGuardada {
  id: string;
  nombreArchivo: string;
  tipoMime: TipoMimeImagen;
  tamanoBytes: number;
}

export interface ImagenBinaria {
  tipoMime: TipoMimeImagen;
  contenido: Buffer;
  sha256: string;
}

/** Almacenamiento desacoplado de imágenes (implementación actual: bytea en PostgreSQL, máx. 2 MiB). */
export interface AlmacenImagenes {
  guardar(input: {
    nombreArchivo: string;
    tipoMime: TipoMimeImagen;
    tamanoBytes: number;
    sha256: string;
    contenido: Buffer;
    subidaPor: string;
  }): Promise<ImagenGuardada>;
  leer(nombreArchivo: string): Promise<ImagenBinaria | null>;
}

export interface ProductoPublicadoSnapshot {
  productoId: string;
  menuId: string;
  menuVersionId: string;
  numeroVersion: number;
  nombre: string;
  descripcion: string;
  precioCentavos: number;
  disponible: boolean;
  disponibilidad: Disponibilidad;
  existencias: number | null;
}

export interface VersionInmutable {
  id: string;
  menuId: string;
  numero: number;
  publicadaPor: string;
  publicadaEn: string;
  restauradaDesdeVersion: number | null;
  instantanea: InstantaneaMenu;
}

/**
 * Interfaz de lectura para Carrito (Spec #4), Promociones (Spec #5) y Pedidos (Spec #6).
 * Permite consultar el precio vigente o una versión histórica inmutable sin leer tablas de `catalog`.
 */
export interface ConsultaCatalogo {
  obtenerProductoPublicado(productoId: string): Promise<ProductoPublicadoSnapshot | null>;
  obtenerVersion(menuId: string, numero: number): Promise<VersionInmutable | null>;
}

export interface ItemVenta {
  productoId: string;
  cantidad: number;
}

export interface ResultadoDescuento {
  aplicados: Array<{
    productoId: string;
    existenciasRestantes: number | null;
    agotado: boolean;
  }>;
}

/**
 * Interfaz para Pedidos (Spec #6): descuenta existencias al confirmar una venta.
 * Cuando llegan a 0, el producto pasa automáticamente a `agotado` e invalida la caché.
 */
export interface DescuentoExistencias {
  descontarPorVenta(items: readonly ItemVenta[], pedidoId: string): Promise<ResultadoDescuento>;
}
