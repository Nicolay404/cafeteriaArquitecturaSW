import { createHash } from 'node:crypto';
import { DominioPedidoError } from './tipos.js';
import type { LineaPedido, PromocionEnLinea } from './tipos.js';

// Construcción de copia inmutable de líneas y totales del pedido (FR-001, SC-005, R1).
// Todos los montos son centavos enteros (constitución VI, nunca coma flotante).

export interface ProductoCatalogoVigente {
  readonly productoId: string;
  readonly nombre: string;
  readonly descripcion: string;
  readonly precioCentavos: number;
  readonly disponible: boolean;
  readonly categoriaIds: readonly string[];
  readonly menuIds: readonly string[];
  readonly menuVersion: number;
}

export interface LineaCotizadaEntrada {
  readonly productoId: string;
  readonly cantidad: number;
  readonly precioBaseCentavos: number;
  readonly subtotalCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly promociones: readonly {
    readonly promocionId: string;
    readonly nombre: string;
    readonly descuentoCentavos: number;
  }[];
}

export interface CotizacionEntrada {
  readonly lineas: readonly LineaCotizadaEntrada[];
  readonly subtotalCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
}

export interface CopiaInmutablePedido {
  readonly lineas: readonly LineaPedido[];
  readonly subtotalCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly moneda: 'USD';
}

function assertEnteroNoNegativo(valor: number, campo: string): void {
  if (!Number.isSafeInteger(valor) || valor < 0) {
    throw new DominioPedidoError(
      'invariante_totales',
      `El campo ${campo} debe ser un entero en centavos mayor o igual a 0.`,
    );
  }
}

/**
 * Arma la copia inmutable de líneas y valida todas las invariantes monetarias:
 * - cantidad entera ≥ 1
 * - precioUnitario · cantidad === subtotalLinea
 * - subtotalLinea − descuentoLinea === totalLinea ≥ 0
 * - suma de líneas === totales globales y subtotal − descuento === total
 */
export function construirCopiaInmutable(
  cotizacion: CotizacionEntrada,
  catalogo: ReadonlyMap<string, ProductoCatalogoVigente>,
): CopiaInmutablePedido {
  if (cotizacion.lineas.length === 0) {
    throw new DominioPedidoError(
      'carrito_vacio',
      'El carrito no contiene productos para confirmar.',
    );
  }

  let sumaSubtotal = 0;
  let sumaDescuento = 0;
  let sumaTotal = 0;

  const lineas: LineaPedido[] = cotizacion.lineas.map((linea) => {
    if (!Number.isSafeInteger(linea.cantidad) || linea.cantidad < 1) {
      throw new DominioPedidoError(
        'invariante_totales',
        `La cantidad de ${linea.productoId} debe ser un entero positivo.`,
      );
    }

    const producto = catalogo.get(linea.productoId);
    if (!producto) {
      throw new DominioPedidoError(
        'producto_no_encontrado',
        `No encontramos el producto ${linea.productoId} en el catálogo publicado.`,
      );
    }

    assertEnteroNoNegativo(linea.precioBaseCentavos, 'precioUnitarioCentavos');
    assertEnteroNoNegativo(linea.subtotalCentavos, 'subtotalLinea');
    assertEnteroNoNegativo(linea.descuentoCentavos, 'descuentoLinea');
    assertEnteroNoNegativo(linea.totalCentavos, 'totalLinea');

    const subtotalEsperado = linea.precioBaseCentavos * linea.cantidad;
    if (linea.subtotalCentavos !== subtotalEsperado) {
      throw new DominioPedidoError(
        'invariante_totales',
        `Subtotal inconsistente en línea ${linea.productoId}.`,
      );
    }
    if (linea.subtotalCentavos - linea.descuentoCentavos !== linea.totalCentavos) {
      throw new DominioPedidoError(
        'invariante_totales',
        `Total inconsistente en línea ${linea.productoId}.`,
      );
    }

    const promociones: PromocionEnLinea[] = linea.promociones.map((p) => {
      assertEnteroNoNegativo(p.descuentoCentavos, 'descuentoPromocion');
      return Object.freeze({
        id: p.promocionId,
        nombre: p.nombre,
        descuentoCentavos: p.descuentoCentavos,
      });
    });

    sumaSubtotal += linea.subtotalCentavos;
    sumaDescuento += linea.descuentoCentavos;
    sumaTotal += linea.totalCentavos;

    return Object.freeze({
      productoId: linea.productoId,
      nombre: producto.nombre,
      descripcion: producto.descripcion,
      cantidad: linea.cantidad,
      precioUnitarioCentavos: linea.precioBaseCentavos,
      descuentoCentavos: linea.descuentoCentavos,
      totalCentavos: linea.totalCentavos,
      menuVersion: producto.menuVersion,
      promociones: Object.freeze(promociones),
    });
  });

  assertEnteroNoNegativo(cotizacion.subtotalCentavos, 'subtotalCentavos');
  assertEnteroNoNegativo(cotizacion.descuentoCentavos, 'descuentoCentavos');
  assertEnteroNoNegativo(cotizacion.totalCentavos, 'totalCentavos');

  if (
    sumaSubtotal !== cotizacion.subtotalCentavos ||
    sumaDescuento !== cotizacion.descuentoCentavos ||
    sumaTotal !== cotizacion.totalCentavos ||
    cotizacion.subtotalCentavos - cotizacion.descuentoCentavos !== cotizacion.totalCentavos
  ) {
    throw new DominioPedidoError(
      'invariante_totales',
      'Los totales del pedido no coinciden con la suma de sus líneas.',
    );
  }

  return Object.freeze({
    lineas: Object.freeze(lineas),
    subtotalCentavos: cotizacion.subtotalCentavos,
    descuentoCentavos: cotizacion.descuentoCentavos,
    totalCentavos: cotizacion.totalCentavos,
    moneda: 'USD',
  });
}

/**
 * Huella SHA-256 del contenido del carrito (revisión + cupón normalizado) para detectar
 * reutilización de una `Idempotency-Key` con un carrito distinto (R1).
 */
export function calcularHuellaConfirmacion(revision: number, cupon: string | null): string {
  const cuponNorm = cupon ? cupon.trim().toUpperCase() : '';
  return createHash('sha256').update(`${revision}:${cuponNorm}`).digest('hex');
}
