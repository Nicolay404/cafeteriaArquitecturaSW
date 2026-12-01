// Avisos del carrito (T015; research R7; FR-006, FR-007, US3). Función pura: compara cada
// línea con el estado actual del producto y con lo último que vio el cliente («vista»).
// - Bloquean la confirmación: retirado, agotado, fuera de horario, existencias insuficientes.
// - Informan sin bloquear: cambio de precio y fin de promoción. Aparecen una sola vez, porque
//   la vista se actualiza al evaluarlos. Actualizar la vista no es actividad del cliente.

import type { AvisoCarrito, Carrito, Linea, VistaLinea } from './tipos.js';

/** Lo mínimo que el dominio necesita saber de un producto. */
export interface EstadoProducto {
  readonly estado: 'disponible' | 'agotado' | 'retirado';
  readonly precioBaseCentavos: number;
  readonly dentroDeHorario: boolean;
  readonly existencias?: number;
}

export interface Evaluacion {
  /** El carrito con las vistas actualizadas (misma actividad y versión). */
  readonly carrito: Carrito;
  readonly avisos: readonly AvisoCarrito[];
  readonly confirmable: boolean;
  /** Si alguna vista cambió y conviene guardar el carrito. */
  readonly vistaCambio: boolean;
}

function avisoBloqueante(
  linea: Linea,
  producto: EstadoProducto | undefined,
): AvisoCarrito | undefined {
  const base = { productoId: linea.productoId, bloquea: true } as const;
  if (!producto || producto.estado === 'retirado') return { tipo: 'retirado', ...base };
  if (producto.estado === 'agotado') return { tipo: 'agotado', ...base };
  if (!producto.dentroDeHorario) return { tipo: 'fuera_de_horario', ...base };
  if (producto.existencias !== undefined && linea.cantidad > producto.existencias)
    return { tipo: 'existencias_insuficientes', ...base, cantidadMaxima: producto.existencias };
  return undefined;
}

function avisosInformativos(
  linea: Linea,
  producto: EstadoProducto,
  promocionesActuales: readonly string[],
): AvisoCarrito[] {
  const vista = linea.vista;
  if (!vista) return [];
  const avisos: AvisoCarrito[] = [];
  if (vista.precioBaseCentavos !== producto.precioBaseCentavos)
    avisos.push({
      tipo: 'cambio_precio',
      productoId: linea.productoId,
      bloquea: false,
      precioAnteriorCentavos: vista.precioBaseCentavos,
      precioNuevoCentavos: producto.precioBaseCentavos,
    });
  for (const promocionId of vista.promocionIds)
    if (!promocionesActuales.includes(promocionId))
      avisos.push({
        tipo: 'fin_promocion',
        productoId: linea.productoId,
        bloquea: false,
        promocionId,
      });
  return avisos;
}

const mismaVista = (a: VistaLinea | undefined, b: VistaLinea): boolean =>
  a !== undefined &&
  a.precioBaseCentavos === b.precioBaseCentavos &&
  a.promocionIds.length === b.promocionIds.length &&
  a.promocionIds.every((id, i) => id === b.promocionIds[i]);

/**
 * @param productos estado actual por productoId; los ausentes se tratan como retirados.
 * @param promociones ids de las promociones que aplica ahora la cotización, por productoId.
 */
export function evaluarCarrito(
  carrito: Carrito,
  productos: ReadonlyMap<string, EstadoProducto>,
  promociones: ReadonlyMap<string, readonly string[]>,
): Evaluacion {
  const avisos: AvisoCarrito[] = [];
  let vistaCambio = false;

  const lineas = carrito.lineas.map((linea) => {
    const producto = productos.get(linea.productoId);
    const bloqueante = avisoBloqueante(linea, producto);
    if (bloqueante) avisos.push(bloqueante);
    if (!producto || producto.estado === 'retirado') return linea;

    const actuales = promociones.get(linea.productoId) ?? [];
    avisos.push(...avisosInformativos(linea, producto, actuales));
    const vista: VistaLinea = {
      precioBaseCentavos: producto.precioBaseCentavos,
      promocionIds: [...actuales],
    };
    if (mismaVista(linea.vista, vista)) return linea;
    vistaCambio = true;
    return { ...linea, vista };
  });

  return {
    carrito: vistaCambio ? { ...carrito, lineas } : carrito,
    avisos,
    confirmable: carrito.lineas.length > 0 && !avisos.some((a) => a.bloquea),
    vistaCambio,
  };
}
