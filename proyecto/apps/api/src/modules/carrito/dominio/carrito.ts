// Reglas del carrito (T003–T005; research R4–R6). Funciones puras e inmutables: reciben un
// carrito y el instante, y devuelven un carrito nuevo. Sin E/S ni reloj implícito.
// Los mensajes de error dicen cómo corregir (constitución I).

import type { Ajuste, Carrito, Limites, Linea, MotivoAjuste } from './tipos.js';

const MS_POR_DIA = 86_400_000;

export abstract class ErrorCarrito extends Error {
  abstract readonly codigo: string;
}

export class CantidadInvalida extends ErrorCarrito {
  readonly codigo = 'cantidad_invalida';
  constructor(mensaje = 'Indica una cantidad entera mayor que 0.') {
    super(mensaje);
    this.name = 'CantidadInvalida';
  }
}

export class LimiteCarrito extends ErrorCarrito {
  readonly codigo = 'limite_carrito';
  constructor(maximo: number) {
    super(
      `El carrito admite como máximo ${String(maximo)} unidades en total. Quita o reduce algún producto para añadir más.`,
    );
    this.name = 'LimiteCarrito';
  }
}

export class LineaNoEncontrada extends ErrorCarrito {
  readonly codigo = 'linea_no_encontrada';
  constructor(productoId: string) {
    super(`El producto «${productoId}» no está en tu carrito.`);
    this.name = 'LineaNoEncontrada';
  }
}

export class NadaQueDeshacer extends ErrorCarrito {
  readonly codigo = 'nada_que_deshacer';
  constructor() {
    super('No hay ninguna eliminación reciente que deshacer.');
    this.name = 'NadaQueDeshacer';
  }
}

export class ProductoNoDisponible extends ErrorCarrito {
  readonly codigo = 'producto_no_disponible';
  constructor(productoId: string) {
    super(`El producto «${productoId}» no está disponible ahora. Elige otro producto del menú.`);
    this.name = 'ProductoNoDisponible';
  }
}

export class CuponVacio extends ErrorCarrito {
  readonly codigo = 'cupon_vacio';
  constructor() {
    super('Escribe el código del cupón que quieres usar.');
    this.name = 'CuponVacio';
  }
}

export interface ResultadoCambio {
  readonly carrito: Carrito;
  readonly ajuste?: Ajuste;
}

/** Guarda el código normalizado como lo hace Promociones; su validez la decide `cotizar` (R9). */
export function aplicarCupon(c: Carrito, codigo: string, ahora: Date): Carrito {
  const normalizado = codigo.replace(/\s+/g, '').toUpperCase();
  if (normalizado === '') throw new CuponVacio();
  return { ...c, codigoCupon: normalizado, ultimaActividad: ahora };
}

export function quitarCupon(c: Carrito, ahora: Date): Carrito {
  const sinCupon: Carrito = {
    cuentaId: c.cuentaId,
    lineas: c.lineas,
    ultimaActividad: ahora,
    version: c.version,
    ...(c.ultimaEliminacion ? { ultimaEliminacion: c.ultimaEliminacion } : {}),
    ...conPedidos(c),
  };
  return sinCupon;
}

/** Conserva los pedidos atendidos al reconstruir el carrito. */
function conPedidos(c: Carrito): Pick<Carrito, 'pedidosAtendidos'> {
  return c.pedidosAtendidos === undefined ? {} : { pedidosAtendidos: c.pedidosAtendidos };
}

export function carritoVacio(cuentaId: string, ahora: Date): Carrito {
  return { cuentaId, lineas: [], ultimaActividad: ahora, version: 0 };
}

export const totalUnidades = (c: Carrito): number =>
  c.lineas.reduce((total, linea) => total + linea.cantidad, 0);

/** Si pasaron los días de inactividad sin cambios, el carrito se trata como vacío (FR-003). */
export function vigente(c: Carrito, ahora: Date, limites: Limites): Carrito {
  const inactivo = ahora.getTime() - c.ultimaActividad.getTime();
  if (inactivo < limites.diasInactividad * MS_POR_DIA) return c;
  return {
    cuentaId: c.cuentaId,
    lineas: [],
    ultimaActividad: ahora,
    version: c.version,
    ...conPedidos(c),
  };
}

/** El mismo carrito sin eliminación pendiente de deshacer. */
function sinEliminacion(c: Carrito): Carrito {
  return {
    cuentaId: c.cuentaId,
    lineas: c.lineas,
    ultimaActividad: c.ultimaActividad,
    version: c.version,
    ...(c.codigoCupon === undefined ? {} : { codigoCupon: c.codigoCupon }),
    ...conPedidos(c),
  };
}

function validarCantidad(cantidad: number, minimo: number): void {
  if (!Number.isSafeInteger(cantidad) || cantidad < minimo)
    throw new CantidadInvalida(
      minimo === 0
        ? 'Indica una cantidad entera de 0 o más (0 quita el producto).'
        : 'Indica una cantidad entera mayor que 0.',
    );
}

/** Tope de un producto: el máximo configurable y, si se conocen, las existencias (R4). */
function limitar(
  productoId: string,
  pedida: number,
  existencias: number | undefined,
  limites: Limites,
): { cantidad: number; ajuste?: Ajuste } {
  if (existencias !== undefined && existencias <= 0) throw new ProductoNoDisponible(productoId);
  const porExistencias = existencias !== undefined && existencias < limites.maxPorProducto;
  const tope = porExistencias ? existencias : limites.maxPorProducto;
  if (pedida <= tope) return { cantidad: pedida };
  const motivo: MotivoAjuste = porExistencias ? 'existencias' : 'maximo_producto';
  return { cantidad: tope, ajuste: { productoId, cantidad: tope, motivo } };
}

function conLineas(c: Carrito, lineas: readonly Linea[], ahora: Date, limites: Limites): Carrito {
  const total = lineas.reduce((suma, linea) => suma + linea.cantidad, 0);
  if (total > limites.maxPorCarrito) throw new LimiteCarrito(limites.maxPorCarrito);
  return { ...c, lineas, ultimaActividad: ahora };
}

export function agregar(
  c: Carrito,
  pedido: { productoId: string; cantidad: number; existencias?: number },
  ahora: Date,
  limites: Limites,
): ResultadoCambio {
  if (pedido.productoId.trim() === '')
    throw new CantidadInvalida('Indica qué producto quieres añadir.');
  validarCantidad(pedido.cantidad, 1);
  const actual = c.lineas.find((l) => l.productoId === pedido.productoId);
  const { cantidad, ajuste } = limitar(
    pedido.productoId,
    (actual?.cantidad ?? 0) + pedido.cantidad,
    pedido.existencias,
    limites,
  );
  const lineas = actual
    ? c.lineas.map((l) => (l === actual ? { ...l, cantidad } : l))
    : [...c.lineas, { productoId: pedido.productoId, cantidad, agregadaEn: ahora }];
  const carrito = conLineas(c, lineas, ahora, limites);
  return ajuste ? { carrito, ajuste } : { carrito };
}

export function fijarCantidad(
  c: Carrito,
  productoId: string,
  cantidadPedida: number,
  opciones: { existencias?: number },
  ahora: Date,
  limites: Limites,
): ResultadoCambio {
  validarCantidad(cantidadPedida, 0);
  const actual = c.lineas.find((l) => l.productoId === productoId);
  if (!actual) throw new LineaNoEncontrada(productoId);
  if (cantidadPedida === 0) return { carrito: quitar(c, productoId, ahora) };
  const { cantidad, ajuste } = limitar(productoId, cantidadPedida, opciones.existencias, limites);
  const lineas = c.lineas.map((l) => (l === actual ? { ...l, cantidad } : l));
  const carrito = conLineas(c, lineas, ahora, limites);
  return ajuste ? { carrito, ajuste } : { carrito };
}

export function quitar(c: Carrito, productoId: string, ahora: Date): Carrito {
  const posicion = c.lineas.findIndex((l) => l.productoId === productoId);
  const linea = c.lineas[posicion];
  if (!linea) throw new LineaNoEncontrada(productoId);
  return {
    ...c,
    lineas: c.lineas.filter((_l, i) => i !== posicion),
    ultimaEliminacion: { tipo: 'linea', linea, posicion },
    ultimaActividad: ahora,
  };
}

export function vaciar(c: Carrito, ahora: Date): Carrito {
  if (c.lineas.length === 0) return c;
  return {
    ...c,
    lineas: [],
    ultimaEliminacion: { tipo: 'vaciado', lineas: c.lineas },
    ultimaActividad: ahora,
  };
}

/** Restaura la última eliminación; si el producto se volvió a añadir, suma con el tope (R5). */
export function deshacer(c: Carrito, ahora: Date, limites: Limites): Carrito {
  const pendiente = c.ultimaEliminacion;
  if (!pendiente) throw new NadaQueDeshacer();
  const restaurar = pendiente.tipo === 'linea' ? [pendiente.linea] : pendiente.lineas;
  const sumar = (linea: Linea): Linea => {
    const actual = c.lineas.find((l) => l.productoId === linea.productoId);
    if (!actual) return linea;
    return {
      ...linea,
      cantidad: Math.min(actual.cantidad + linea.cantidad, limites.maxPorProducto),
    };
  };
  const restauradas = restaurar.map(sumar);
  const ids = new Set(restauradas.map((l) => l.productoId));
  const resto = c.lineas.filter((l) => !ids.has(l.productoId));

  let lineas: Linea[];
  if (pendiente.tipo === 'linea') {
    lineas = [...resto];
    lineas.splice(Math.min(pendiente.posicion, resto.length), 0, ...restauradas);
  } else {
    lineas = [...restauradas, ...resto];
  }
  return conLineas(sinEliminacion(c), lineas, ahora, limites);
}

/** Cuántos pedidos recientes se recuerdan para que vaciar tras un pedido sea idempotente. */
const PEDIDOS_RECORDADOS = 10;

export interface LineaPedida {
  readonly productoId: string;
  readonly cantidad: number;
}

/**
 * Vacía el carrito tras crear un pedido (contrato CarritoApi, T017). Sin `pedidas` quita todo;
 * con ellas solo descuenta esas cantidades y conserva lo que el cliente añadió mientras tanto.
 * El cupón se consumió en el pedido y lo vaciado no se puede deshacer. Repetirlo con el mismo
 * pedido no cambia nada (`cambio: false`).
 */
export function vaciarPorPedido(
  c: Carrito,
  pedidoId: string,
  pedidas: readonly LineaPedida[] | undefined,
  ahora: Date,
): { readonly carrito: Carrito; readonly cambio: boolean } {
  if (c.pedidosAtendidos?.includes(pedidoId)) return { carrito: c, cambio: false };
  const pedido = new Map<string, number>();
  for (const l of pedidas ?? [])
    pedido.set(l.productoId, (pedido.get(l.productoId) ?? 0) + l.cantidad);
  const lineas =
    pedidas === undefined
      ? []
      : c.lineas.flatMap((l) => {
          const resta = l.cantidad - (pedido.get(l.productoId) ?? 0);
          return resta > 0 ? [{ ...l, cantidad: resta }] : [];
        });
  return {
    carrito: {
      cuentaId: c.cuentaId,
      lineas,
      ultimaActividad: ahora,
      version: c.version,
      pedidosAtendidos: [...(c.pedidosAtendidos ?? []), pedidoId].slice(-PEDIDOS_RECORDADOS),
    },
    cambio: true,
  };
}
