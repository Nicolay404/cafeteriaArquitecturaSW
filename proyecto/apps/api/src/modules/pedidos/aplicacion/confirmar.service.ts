import { randomUUID } from 'node:crypto';
import { generarCodigoRetiro } from '../dominio/codigo-retiro.js';
import { calcularHuellaConfirmacion, construirCopiaInmutable } from '../dominio/copia.js';
import type { ProductoCatalogoVigente } from '../dominio/copia.js';
import type { PedidoDetalleDto } from '../dominio/tipos.js';
import { aPedidoDetalle, PedidosError } from '../pedidos.deps.js';
import type {
  CarritoParaPedidos,
  CatalogoParaPedidos,
  CotizadorParaPedidos,
  PedidosRepositoryPort,
  PublicadorTiempoReal,
  UsosCuponParaPedidos,
} from './puertos.js';

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface ConfirmarPedidoConfig {
  readonly maxSimultaneas?: number;
  readonly esperaSaturacionMs?: number;
  readonly retomarEnCursoTrasMs?: number;
  readonly now?: () => number;
  readonly generarId?: () => string;
  readonly generarCodigo?: () => string;
}

export interface ResultadoConfirmacion {
  readonly creado: boolean;
  readonly detalle: PedidoDetalleDto;
}

class SemaforoConcurrencia {
  private activos = 0;
  private readonly cola: Array<() => void> = [];

  constructor(
    private readonly limite: number,
    private readonly esperaMaxMs: number,
  ) {}

  async adquirir(): Promise<() => void> {
    if (this.activos < this.limite) {
      this.activos += 1;
      return () => this.liberar();
    }

    const adquirido = await new Promise<boolean>((resolve) => {
      let resuelto = false;
      const despertar = () => {
        if (resuelto) return;
        resuelto = true;
        clearTimeout(timer);
        this.activos += 1;
        resolve(true);
      };
      const timer = setTimeout(() => {
        if (resuelto) return;
        resuelto = true;
        const idx = this.cola.indexOf(despertar);
        if (idx >= 0) this.cola.splice(idx, 1);
        resolve(false);
      }, this.esperaMaxMs);
      this.cola.push(despertar);
    });

    if (!adquirido) {
      const segundos = Math.max(1, Math.ceil(this.esperaMaxMs / 1000) + 1);
      throw new PedidosError(
        503,
        'saturado',
        `Hay muchos pedidos en este momento; reintentaremos en ${segundos} segundos.`,
        { tiempoEsperaSegundos: segundos, retryAfter: segundos },
      );
    }

    return () => this.liberar();
  }

  private liberar(): void {
    this.activos = Math.max(0, this.activos - 1);
    const siguiente = this.cola.shift();
    if (siguiente) siguiente();
  }
}

/**
 * T009 — Saga de confirmación idempotente (R1, R8, US1.1–US1.5, FR-001–FR-003).
 * Cada paso externo es idempotente por `pedidoId` y compensa si falla una regla de negocio.
 */
export class ConfirmarPedidoService {
  private readonly semaforo: SemaforoConcurrencia;
  private readonly retomarEnCursoTrasMs: number;
  private readonly now: () => number;
  private readonly generarId: () => string;
  private readonly generarCodigo: () => string;

  constructor(
    private readonly deps: {
      readonly repo: PedidosRepositoryPort;
      readonly carrito: CarritoParaPedidos;
      readonly catalogo: CatalogoParaPedidos;
      readonly cotizador: CotizadorParaPedidos;
      readonly usosCupon: UsosCuponParaPedidos;
      readonly tiempoReal: PublicadorTiempoReal;
    },
    config: ConfirmarPedidoConfig = {},
  ) {
    this.semaforo = new SemaforoConcurrencia(
      config.maxSimultaneas ?? 50,
      config.esperaSaturacionMs ?? 2000,
    );
    this.retomarEnCursoTrasMs = config.retomarEnCursoTrasMs ?? 10_000;
    this.now = config.now ?? Date.now;
    this.generarId = config.generarId ?? randomUUID;
    this.generarCodigo = config.generarCodigo ?? generarCodigoRetiro;
  }

  async confirmar(cuentaId: string, claveIdempotencia: string): Promise<ResultadoConfirmacion> {
    if (!UUID_V4_RE.test(claveIdempotencia)) {
      throw new PedidosError(
        400,
        'datos_invalidos',
        'La cabecera Idempotency-Key es obligatoria y debe ser un UUID v4 válido.',
        undefined,
        [{ campo: 'Idempotency-Key', mensaje: 'Envía un identificador UUID v4.' }],
      );
    }

    const liberarSlot = await this.semaforo.adquirir();
    try {
      return await this.ejecutarSaga(cuentaId, claveIdempotencia);
    } finally {
      liberarSlot();
    }
  }

  private async ejecutarSaga(
    cuentaId: string,
    claveIdempotencia: string,
  ): Promise<ResultadoConfirmacion> {
    const carrito = await this.deps.carrito.paraConfirmar(cuentaId);
    if (carrito.lineas.length === 0) {
      throw new PedidosError(
        422,
        'carrito_vacio',
        'Tu carrito está vacío. Agrega al menos un producto antes de confirmar.',
      );
    }

    const huella = calcularHuellaConfirmacion(carrito.revision, carrito.cupon);
    const nuevoPedidoId = this.generarId();

    // Paso 1: reservar clave de idempotencia antes de cualquier efecto externo.
    const reserva = await this.deps.repo.reservarIdempotencia({
      cuentaId,
      clave: claveIdempotencia,
      pedidoId: nuevoPedidoId,
      huella,
    });

    if (!reserva.reservada) {
      const reg = reserva.registro;
      if (reg.huella !== huella) {
        throw new PedidosError(
          409,
          'clave_reutilizada',
          'Esta clave de confirmación ya se utilizó para un carrito diferente.',
        );
      }
      if (reg.estado === 'completada') {
        const existente = await this.deps.repo.obtenerPorId(reg.pedidoId);
        if (existente) {
          return {
            creado: false,
            detalle: aPedidoDetalle(existente.pedido, existente.historial),
          };
        }
      }
      if (reg.estado === 'fallida' && reg.respuesta) {
        const status = Number(reg.respuesta['status'] ?? 422);
        const codigo = String(reg.respuesta['error'] ?? 'confirmacion_fallida');
        const mensaje = String(reg.respuesta['mensaje'] ?? 'No se pudo confirmar el pedido.');
        const extras =
          (reg.respuesta['extras'] as Record<string, unknown> | undefined) ?? undefined;
        throw new PedidosError(status, codigo, mensaje, extras);
      }
      const antiguedadMs = this.now() - reg.creadoEn.getTime();
      if (reg.estado === 'en_curso' && antiguedadMs < this.retomarEnCursoTrasMs) {
        throw new PedidosError(
          409,
          'en_curso',
          'Ya estamos procesando tu confirmación. Reintenta en un segundo.',
          { retryAfter: 1 },
        );
      }
      // Si la reserva quedó colgada (caída a mitad de saga), retomamos con el mismo pedidoId.
      const yaCreado = await this.deps.repo.obtenerPorId(reg.pedidoId);
      if (yaCreado) {
        return {
          creado: false,
          detalle: aPedidoDetalle(yaCreado.pedido, yaCreado.historial),
        };
      }
    }

    const pedidoId = reserva.registro.pedidoId;

    // Paso 2: consultar catálogo vigente y verificar disponibilidad.
    const ids = carrito.lineas.map((l) => l.productoId);
    const catalogoMap = await this.deps.catalogo.productosVigentes(ids);

    const noDisponibles = this.detectarNoDisponibles(carrito.lineas, catalogoMap);
    if (noDisponibles.length > 0) {
      await this.registrarFallo(
        cuentaId,
        claveIdempotencia,
        422,
        'sin_existencias',
        'Algunos productos ya no están disponibles. Revisa tu carrito.',
        { productos: noDisponibles },
      );
      throw new PedidosError(
        422,
        'sin_existencias',
        'Algunos productos ya no están disponibles. Revisa tu carrito.',
        { productos: noDisponibles },
      );
    }

    // Paso 2b: cotizar en servidor y construir copia inmutable.
    const cotizacion = await this.deps.cotizador.cotizar({
      lineas: carrito.lineas.map((l) => {
        const prod = catalogoMap.get(l.productoId)!;
        return {
          productoId: l.productoId,
          cantidad: l.cantidad,
          precioUnitarioCentavos: prod.precioCentavos,
          categoriaIds: prod.categoriaIds,
          menuIds: prod.menuIds,
        };
      }),
      cupon: carrito.cupon,
      sujeto: cuentaId,
    });

    if (cotizacion.cuponInvalido) {
      await this.registrarFallo(
        cuentaId,
        claveIdempotencia,
        422,
        'cupon_no_valido',
        'El cupón indicado no es válido o ya no está vigente.',
        { estadoCupon: cotizacion.cuponInvalido },
      );
      throw new PedidosError(
        422,
        'cupon_no_valido',
        'El cupón indicado no es válido o ya no está vigente.',
        { estadoCupon: cotizacion.cuponInvalido },
      );
    }

    const copia = construirCopiaInmutable(cotizacion, catalogoMap);

    // Paso 3: registrar usos de cupón (idempotente por pedidoId).
    let cuponRegistrado = false;
    if (cotizacion.promocionIdsAplicadas.length > 0) {
      const resUsos = await this.deps.usosCupon.registrar(
        pedidoId,
        cuentaId,
        cotizacion.promocionIdsAplicadas,
      );
      if (resUsos === 'agotado') {
        await this.registrarFallo(
          cuentaId,
          claveIdempotencia,
          422,
          'cupon_no_valido',
          'El cupón alcanzó su límite de usos disponibles.',
          { estadoCupon: 'agotado' },
        );
        throw new PedidosError(
          422,
          'cupon_no_valido',
          'El cupón alcanzó su límite de usos disponibles.',
          { estadoCupon: 'agotado' },
        );
      }
      cuponRegistrado = true;
    }

    // Paso 4: descontar existencias (idempotente por pedidoId).
    const itemsDescuento = copia.lineas.map((l) => ({
      productoId: l.productoId,
      cantidad: l.cantidad,
    }));
    const resStock = await this.deps.catalogo.descontar(itemsDescuento, pedidoId);
    if (!resStock.ok) {
      if (cuponRegistrado) {
        await this.deps.usosCupon.liberar(pedidoId);
      }
      const productos = resStock.faltantes.map((f) => ({
        productoId: f.productoId,
        nombre: catalogoMap.get(f.productoId)?.nombre ?? f.productoId,
        disponibles: f.disponibles,
      }));
      await this.registrarFallo(
        cuentaId,
        claveIdempotencia,
        422,
        'sin_existencias',
        'No hay existencias suficientes para completar el pedido. Tu carrito se conserva.',
        { productos },
      );
      throw new PedidosError(
        422,
        'sin_existencias',
        'No hay existencias suficientes para completar el pedido. Tu carrito se conserva.',
        { productos },
      );
    }

    // Paso 5: persistir pedido + líneas + historial + outbox + clave completada en 1 transacción.
    const codigoRetiro = this.generarCodigo();
    const cuponNormalizado = carrito.cupon ? carrito.cupon.trim().toUpperCase() : null;
    const creadoEnIso = new Date(this.now()).toISOString();

    let persistido;
    try {
      persistido = await this.deps.repo.crearPedidoTransaccional({
        id: pedidoId,
        codigoRetiro,
        cuentaId,
        claveIdempotencia,
        subtotalCentavos: copia.subtotalCentavos,
        descuentoCentavos: copia.descuentoCentavos,
        totalCentavos: copia.totalCentavos,
        cupon: cuponNormalizado,
        lineas: copia.lineas,
        eventoOutbox: {
          eventName: 'pedido.creado',
          aggregateId: pedidoId,
          payload: {
            orderId: pedidoId,
            customerId: cuentaId,
            totalCents: copia.totalCentavos,
            currency: copia.moneda,
            items: copia.lineas.map((l) => ({ productId: l.productoId, quantity: l.cantidad })),
            createdAt: creadoEnIso,
          },
        },
      });
    } catch (error) {
      if (cuponRegistrado) {
        await this.deps.usosCupon.liberar(pedidoId).catch(() => {});
      }
      await this.deps.catalogo.devolverPorCancelacion?.(pedidoId).catch(() => {});
      throw error;
    }

    // Paso 6: vaciar carrito (idempotente; si falla, el pedido NO se deshace — R1).
    try {
      await this.deps.carrito.vaciarTrasPedido(cuentaId, pedidoId);
    } catch {
      // Se reintentará en la siguiente lectura del carrito sin revertir el pedido creado.
    }

    await this.deps.tiempoReal
      .publicar({
        tipo: 'estado',
        pedidoId: persistido.pedido.id,
        cuentaId: persistido.pedido.cuentaId,
        estado: persistido.pedido.estado,
        version: persistido.pedido.version,
        ocurridoEn: persistido.pedido.creadoEn.toISOString(),
      })
      .catch(() => {});

    return {
      creado: true,
      detalle: aPedidoDetalle(persistido.pedido, persistido.historial),
    };
  }

  private detectarNoDisponibles(
    lineas: readonly { readonly productoId: string; readonly cantidad: number }[],
    catalogo: ReadonlyMap<string, ProductoCatalogoVigente>,
  ): { productoId: string; nombre: string; disponibles: number }[] {
    const faltantes: { productoId: string; nombre: string; disponibles: number }[] = [];
    for (const linea of lineas) {
      const prod = catalogo.get(linea.productoId);
      if (!prod || !prod.disponible) {
        faltantes.push({
          productoId: linea.productoId,
          nombre: prod?.nombre ?? linea.productoId,
          disponibles: 0,
        });
      }
    }
    return faltantes;
  }

  private async registrarFallo(
    cuentaId: string,
    clave: string,
    status: number,
    error: string,
    mensaje: string,
    extras?: Record<string, unknown>,
  ): Promise<void> {
    await this.deps.repo.marcarIdempotenciaFallida(cuentaId, clave, {
      status,
      error,
      mensaje,
      ...(extras ? { extras } : {}),
    });
  }
}
