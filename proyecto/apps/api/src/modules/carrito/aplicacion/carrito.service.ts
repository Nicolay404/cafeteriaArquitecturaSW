// Casos de uso del Carrito (T006, T016). Une las reglas del dominio con Catálogo (estado y
// precio de cada producto) y Promociones (precio final), y guarda en el almacén con bloqueo
// optimista: si otro dispositivo guardó antes, relee y vuelve a aplicar el cambio (research R3).
// El precio siempre lo calcula el servidor (FR-005); el carrito solo guarda cantidades.

import type { EstadoCupon, PromocionAplicada } from '../../promociones/index.js';
import { evaluarCarrito } from '../dominio/avisos.js';
import {
  ProductoNoDisponible,
  agregar,
  aplicarCupon,
  carritoVacio,
  deshacer,
  fijarCantidad,
  quitar,
  quitarCupon,
  vaciar,
  vaciarPorPedido,
  vigente,
  type LineaPedida,
  type ResultadoCambio,
} from '../dominio/carrito.js';
import {
  LIMITES_POR_DEFECTO,
  type Ajuste,
  type AvisoCarrito,
  type Carrito,
  type Limites,
} from '../dominio/tipos.js';
import {
  ConflictoCarrito,
  type AlmacenCarritos,
  type CatalogoParaCarrito,
  type PreciosParaCarrito,
  type ProductoParaCarrito,
  type Reloj,
} from './puertos.js';

export interface DependenciasCarrito {
  readonly almacen: AlmacenCarritos;
  readonly catalogo: CatalogoParaCarrito;
  readonly precios: PreciosParaCarrito;
  readonly reloj?: Reloj;
  readonly limites?: Limites;
}

export interface LineaVistaCarrito {
  readonly productoId: string;
  /** Undefined si el producto ya no está publicado (aviso «retirado»). */
  readonly nombre: string | undefined;
  readonly cantidad: number;
  readonly precioBaseCentavos: number | undefined;
  readonly subtotalCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly promociones: readonly PromocionAplicada[];
  readonly avisos: readonly AvisoCarrito[];
}

export interface VistaCarrito {
  readonly lineas: readonly LineaVistaCarrito[];
  readonly subtotalCentavos: number;
  readonly descuentoCentavos: number;
  readonly totalCentavos: number;
  readonly avisos: readonly AvisoCarrito[];
  readonly confirmable: boolean;
  readonly puedeDeshacer: boolean;
  readonly version: number;
  readonly codigoCupon?: string;
  readonly cupon?: EstadoCupon;
  /** La última operación limitó la cantidad pedida, y por qué (FR-008). */
  readonly ajuste?: Ajuste;
}

/** Lo que Pedidos necesita para confirmar (contracts/carrito-api.md, T017). */
export interface CarritoParaConfirmar {
  readonly clienteId: string;
  readonly version: number;
  readonly lineas: readonly LineaPedida[];
  readonly codigoCupon?: string;
  readonly confirmable: boolean;
  /** Los que bloquean explican por qué no se puede confirmar. */
  readonly avisos: readonly AvisoCarrito[];
}

/** Interfaz pública del Carrito para Pedidos (spec 006). */
export interface CarritoApi {
  paraConfirmar(clienteId: string): Promise<CarritoParaConfirmar>;
  vaciarTrasPedido(
    clienteId: string,
    pedidoId: string,
    pedidas?: readonly LineaPedida[],
  ): Promise<void>;
}

const INTENTOS_ANTE_CONFLICTO = 3;

const disponibleAhora = (p: ProductoParaCarrito | undefined): p is ProductoParaCarrito =>
  p?.estado === 'disponible' && p.dentroDeHorario;

export class CarritoService implements CarritoApi {
  private readonly reloj: Reloj;
  private readonly limites: Limites;

  constructor(private readonly deps: DependenciasCarrito) {
    this.reloj = deps.reloj ?? (() => new Date());
    this.limites = deps.limites ?? LIMITES_POR_DEFECTO;
  }

  async ver(cuentaId: string): Promise<VistaCarrito> {
    const ahora = this.reloj();
    const guardado = await this.deps.almacen.obtener(cuentaId);
    let carrito = guardado ? vigente(guardado, ahora, this.limites) : carritoVacio(cuentaId, ahora);
    // Un carrito caducado se guarda vacío (minimización de datos, research R6).
    if (guardado && carrito !== guardado) carrito = await this.guardarSiPuede(carrito);
    return this.construirVista(carrito, ahora);
  }

  async agregar(cuentaId: string, productoId: string, cantidad: number): Promise<VistaCarrito> {
    const producto = await this.producto(productoId);
    if (!disponibleAhora(producto)) throw new ProductoNoDisponible(productoId);
    return this.mutar(cuentaId, (c, ahora) =>
      agregar(
        c,
        producto.existencias === undefined
          ? { productoId, cantidad }
          : { productoId, cantidad, existencias: producto.existencias },
        ahora,
        this.limites,
      ),
    );
  }

  async fijarCantidad(
    cuentaId: string,
    productoId: string,
    cantidad: number,
  ): Promise<VistaCarrito> {
    const existencias = (await this.producto(productoId))?.existencias;
    return this.mutar(cuentaId, (c, ahora) =>
      fijarCantidad(
        c,
        productoId,
        cantidad,
        existencias === undefined ? {} : { existencias },
        ahora,
        this.limites,
      ),
    );
  }

  quitar(cuentaId: string, productoId: string): Promise<VistaCarrito> {
    return this.mutar(cuentaId, (c, ahora) => ({ carrito: quitar(c, productoId, ahora) }));
  }

  vaciar(cuentaId: string): Promise<VistaCarrito> {
    return this.mutar(cuentaId, (c, ahora) => ({ carrito: vaciar(c, ahora) }));
  }

  deshacer(cuentaId: string): Promise<VistaCarrito> {
    return this.mutar(cuentaId, (c, ahora) => ({ carrito: deshacer(c, ahora, this.limites) }));
  }

  aplicarCupon(cuentaId: string, codigo: string): Promise<VistaCarrito> {
    return this.mutar(cuentaId, (c, ahora) => ({ carrito: aplicarCupon(c, codigo, ahora) }));
  }

  quitarCupon(cuentaId: string): Promise<VistaCarrito> {
    return this.mutar(cuentaId, (c, ahora) => ({ carrito: quitarCupon(c, ahora) }));
  }

  /** Estado actual para confirmar; no modifica el carrito. Pedidos recalcula precios. */
  async paraConfirmar(clienteId: string): Promise<CarritoParaConfirmar> {
    const ahora = this.reloj();
    const guardado = await this.deps.almacen.obtener(clienteId);
    const carrito = guardado
      ? vigente(guardado, ahora, this.limites)
      : carritoVacio(clienteId, ahora);
    const vista = await this.construirVista(carrito, ahora, undefined, false);
    return {
      clienteId,
      version: carrito.version,
      lineas: carrito.lineas.map((l) => ({ productoId: l.productoId, cantidad: l.cantidad })),
      ...(carrito.codigoCupon === undefined ? {} : { codigoCupon: carrito.codigoCupon }),
      confirmable: vista.confirmable,
      avisos: vista.avisos,
    };
  }

  /**
   * Vacía el carrito tras crear el pedido; idempotente por `pedidoId`. Con `pedidas` solo
   * descuenta esas cantidades y conserva lo que el cliente añadió mientras tanto.
   */
  async vaciarTrasPedido(
    clienteId: string,
    pedidoId: string,
    pedidas?: readonly LineaPedida[],
  ): Promise<void> {
    await this.conReintentos(async () => {
      const ahora = this.reloj();
      const guardado = await this.deps.almacen.obtener(clienteId);
      if (!guardado) return;
      const { carrito, cambio } = vaciarPorPedido(
        vigente(guardado, ahora, this.limites),
        pedidoId,
        pedidas,
        ahora,
      );
      if (cambio) await this.deps.almacen.guardar(carrito);
    });
  }

  private async producto(productoId: string): Promise<ProductoParaCarrito | undefined> {
    const productos = await this.deps.catalogo.productos([productoId], this.reloj());
    return productos.get(productoId);
  }

  /** Aplica el cambio sobre el estado más reciente; si otro dispositivo guardó antes, reintenta. */
  private async mutar(
    cuentaId: string,
    cambio: (carrito: Carrito, ahora: Date) => ResultadoCambio,
  ): Promise<VistaCarrito> {
    return this.conReintentos(async () => {
      const ahora = this.reloj();
      const guardado = await this.deps.almacen.obtener(cuentaId);
      const actual = guardado
        ? vigente(guardado, ahora, this.limites)
        : carritoVacio(cuentaId, ahora);
      const { carrito, ajuste } = cambio(actual, ahora);
      const nuevo = await this.deps.almacen.guardar(carrito);
      return this.construirVista(nuevo, ahora, ajuste);
    });
  }

  /** Repite el paso (que relee el carrito) si otro dispositivo guardó antes, hasta el límite. */
  private async conReintentos<T>(paso: () => Promise<T>, intento = 1): Promise<T> {
    try {
      return await paso();
    } catch (error) {
      if (!(error instanceof ConflictoCarrito) || intento >= INTENTOS_ANTE_CONFLICTO) throw error;
      return this.conReintentos(paso, intento + 1);
    }
  }

  /** Guardar la vista o la caducidad es secundario: si otro dispositivo ganó, se deja. */
  private async guardarSiPuede(carrito: Carrito): Promise<Carrito> {
    try {
      return await this.deps.almacen.guardar(carrito);
    } catch (error) {
      if (error instanceof ConflictoCarrito) return carrito;
      throw error;
    }
  }

  private async construirVista(
    carritoInicial: Carrito,
    ahora: Date,
    ajuste?: Ajuste,
    guardarVista = true,
  ): Promise<VistaCarrito> {
    const ids = carritoInicial.lineas.map((l) => l.productoId);
    const productos =
      ids.length > 0
        ? await this.deps.catalogo.productos(ids, ahora)
        : new Map<string, ProductoParaCarrito>();
    const cotizables = carritoInicial.lineas.flatMap((l) => {
      const p = productos.get(l.productoId);
      return p && p.estado !== 'retirado' ? [{ linea: l, producto: p }] : [];
    });
    const cotizacion =
      cotizables.length > 0
        ? await this.deps.precios.cotizar({
            lineas: cotizables.map(({ linea, producto }) => ({
              productoId: linea.productoId,
              categoriaIds: producto.categoriaIds,
              menuId: producto.menuId,
              cantidad: linea.cantidad,
              precioBaseCentavos: producto.precioBaseCentavos,
            })),
            sujeto: carritoInicial.cuentaId,
            ...(carritoInicial.codigoCupon === undefined
              ? {}
              : { codigoCupon: carritoInicial.codigoCupon }),
          })
        : undefined;

    const porProducto = new Map(cotizacion?.lineas.map((l) => [l.productoId, l]) ?? []);
    const promociones = new Map(
      [...porProducto].map(([id, l]) => [id, l.promociones.map((p) => p.promocionId)]),
    );
    const evaluacion = evaluarCarrito(carritoInicial, productos, promociones);
    const carrito =
      evaluacion.vistaCambio && guardarVista
        ? await this.guardarSiPuede(evaluacion.carrito)
        : carritoInicial;

    const lineas: LineaVistaCarrito[] = carrito.lineas.map((linea) => {
      const cotizada = porProducto.get(linea.productoId);
      const producto = productos.get(linea.productoId);
      const vigenteEnCatalogo = producto && producto.estado !== 'retirado' ? producto : undefined;
      return {
        productoId: linea.productoId,
        nombre: vigenteEnCatalogo?.nombre,
        cantidad: linea.cantidad,
        precioBaseCentavos: vigenteEnCatalogo?.precioBaseCentavos,
        subtotalCentavos: cotizada?.subtotalCentavos ?? 0,
        descuentoCentavos: cotizada?.descuentoCentavos ?? 0,
        totalCentavos: cotizada?.totalCentavos ?? 0,
        promociones: cotizada?.promociones ?? [],
        avisos: evaluacion.avisos.filter((a) => a.productoId === linea.productoId),
      };
    });

    return {
      lineas,
      subtotalCentavos: cotizacion?.subtotalCentavos ?? 0,
      descuentoCentavos: cotizacion?.descuentoCentavos ?? 0,
      totalCentavos: cotizacion?.totalCentavos ?? 0,
      avisos: evaluacion.avisos,
      confirmable: evaluacion.confirmable,
      puedeDeshacer: carrito.ultimaEliminacion !== undefined,
      version: carrito.version,
      ...(carrito.codigoCupon === undefined ? {} : { codigoCupon: carrito.codigoCupon }),
      ...(cotizacion?.cupon ? { cupon: cotizacion.cupon } : {}),
      ...(ajuste ? { ajuste } : {}),
    };
  }
}
