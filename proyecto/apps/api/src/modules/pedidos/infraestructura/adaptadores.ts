import type { PedidoResumen } from '../../../../../../packages/contracts/src/clientes.js';
import type { ConsultaCatalogo, DescuentoExistencias } from '../../catalogo/index.js';
import type { PedidosPorCliente } from '../../clientes/index.js';
import type { CotizadorPromociones } from '../../promociones/index.js';
import type { ProductoCatalogoVigente } from '../dominio/copia.js';
import { PedidosError, traducirEstadoAClientes } from '../pedidos.deps.js';
import type {
  CarritoParaConfirmar,
  CarritoParaPedidos,
  CatalogoParaPedidos,
  CotizacionConPromociones,
  CotizadorParaPedidos,
  PedidosRepositoryPort,
  ResultadoDescuentoCatalogo,
  UsosCuponParaPedidos,
} from '../aplicacion/puertos.js';

/**
 * T014 — Adaptador real de Catálogo usando exclusivamente sus interfaces públicas
 * (`ConsultaCatalogo` y `DescuentoExistencias`, Constitución V).
 * Resuelve `categoriaIds` mediante `obtenerVersion(menuId, numeroVersion)` sin tocar Catálogo.
 */
export class CatalogoPedidosAdapter implements CatalogoParaPedidos {
  constructor(
    private readonly consulta: ConsultaCatalogo,
    private readonly descuento: DescuentoExistencias,
  ) {}

  async productosVigentes(
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, ProductoCatalogoVigente>> {
    const unicos = [...new Set(ids)];
    const resultado = new Map<string, ProductoCatalogoVigente>();
    const versionesCache = new Map<string, Map<string, string[]>>();

    for (const productoId of unicos) {
      const snap = await this.consulta.obtenerProductoPublicado(productoId);
      if (!snap) continue;

      const cacheKey = `${snap.menuId}:${snap.numeroVersion}`;
      let mapaCategorias = versionesCache.get(cacheKey);
      if (!mapaCategorias) {
        mapaCategorias = new Map<string, string[]>();
        const version = await this.consulta.obtenerVersion(snap.menuId, snap.numeroVersion);
        if (version) {
          for (const cat of version.instantanea.categorias) {
            for (const prod of cat.productos) {
              const lista = mapaCategorias.get(prod.id) ?? [];
              lista.push(cat.id);
              mapaCategorias.set(prod.id, lista);
            }
          }
        }
        versionesCache.set(cacheKey, mapaCategorias);
      }

      resultado.set(productoId, {
        productoId: snap.productoId,
        nombre: snap.nombre,
        descripcion: snap.descripcion,
        precioCentavos: snap.precioCentavos,
        disponible: snap.disponible,
        categoriaIds: mapaCategorias.get(productoId) ?? [],
        menuIds: [snap.menuId],
        menuVersion: snap.numeroVersion,
      });
    }

    return resultado;
  }

  async descontar(
    items: readonly { readonly productoId: string; readonly cantidad: number }[],
    pedidoId: string,
  ): Promise<ResultadoDescuentoCatalogo> {
    try {
      await this.descuento.descontarPorVenta(items, pedidoId);
      return { ok: true };
    } catch (error: unknown) {
      const err = error as { codigo?: string; status?: number };
      if (
        err?.codigo === 'existencias_insuficientes' ||
        err?.codigo === 'producto_agotado' ||
        err?.codigo === 'producto_no_encontrado' ||
        err?.status === 409 ||
        err?.status === 404
      ) {
        const faltantes: { productoId: string; disponibles: number }[] = [];
        for (const item of items) {
          const snap = await this.consulta.obtenerProductoPublicado(item.productoId);
          const disponibles = !snap || !snap.disponible ? 0 : (snap.existencias ?? item.cantidad);
          if (disponibles < item.cantidad) {
            faltantes.push({ productoId: item.productoId, disponibles });
          }
        }
        if (faltantes.length === 0 && items[0]) {
          faltantes.push({ productoId: items[0].productoId, disponibles: 0 });
        }
        return { ok: false, faltantes };
      }
      throw error;
    }
  }
}

/**
 * Adaptador de cotización sobre `CotizadorPromociones` (ya en `main`) o cotización directa
 * sin promociones cuando el módulo Promociones completo (PR #35) aún no está integrado.
 */
export class CotizadorPedidosAdapter implements CotizadorParaPedidos {
  constructor(private readonly cotizador?: CotizadorPromociones) {}

  async cotizar(solicitud: {
    readonly lineas: readonly {
      readonly productoId: string;
      readonly cantidad: number;
      readonly precioUnitarioCentavos: number;
      readonly categoriaIds: readonly string[];
      readonly menuIds: readonly string[];
    }[];
    readonly cupon: string | null;
    readonly sujeto: string;
  }): Promise<CotizacionConPromociones> {
    if (!this.cotizador) {
      let subtotal = 0;
      const lineas = solicitud.lineas.map((l) => {
        const sub = l.precioUnitarioCentavos * l.cantidad;
        subtotal += sub;
        return {
          productoId: l.productoId,
          cantidad: l.cantidad,
          precioBaseCentavos: l.precioUnitarioCentavos,
          subtotalCentavos: sub,
          descuentoCentavos: 0,
          totalCentavos: sub,
          promociones: [],
        };
      });
      return {
        lineas,
        subtotalCentavos: subtotal,
        descuentoCentavos: 0,
        totalCentavos: subtotal,
        promocionIdsAplicadas: [],
        ...(solicitud.cupon ? { cuponInvalido: 'no_valido' } : {}),
      };
    }

    const cot = await this.cotizador.cotizar({
      lineas: solicitud.lineas.map((l) => ({
        productoId: l.productoId,
        categoriaIds: l.categoriaIds,
        menuId: l.menuIds[0] ?? '',
        cantidad: l.cantidad,
        precioBaseCentavos: l.precioUnitarioCentavos,
      })),
      ...(solicitud.cupon ? { codigoCupon: solicitud.cupon, sujeto: solicitud.sujeto } : {}),
    });

    const cuponInvalido =
      cot.cupon && cot.cupon.estado !== 'aplicado' ? cot.cupon.estado : undefined;

    return {
      lineas: cot.lineas,
      subtotalCentavos: cot.subtotalCentavos,
      descuentoCentavos: cot.descuentoCentavos,
      totalCentavos: cot.totalCentavos,
      promocionIdsAplicadas: cot.promocionesAplicadas.map((p) => p.promocionId),
      ...(cuponInvalido ? { cuponInvalido } : {}),
    };
  }
}

/**
 * T013 — BLOQUEADO(5): adaptador en memoria para consumo/liberación de usos de cupón
 * hasta que PR #35 de Promociones esté fusionado en `main`.
 */
export class UsosCuponMemoriaAdapter implements UsosCuponParaPedidos {
  private readonly registrados = new Map<string, readonly string[]>();

  async registrar(
    pedidoId: string,
    _sujeto: string,
    promocionIds: readonly string[],
  ): Promise<'ok' | 'agotado'> {
    if (!this.registrados.has(pedidoId)) {
      this.registrados.set(pedidoId, [...promocionIds]);
    }
    return 'ok';
  }

  async liberar(pedidoId: string): Promise<void> {
    this.registrados.delete(pedidoId);
  }
}

/**
 * T012 — BLOQUEADO(4): adaptador por defecto mientras Carrito (`feature/spec-4`, T017)
 * no está integrado en `main`.
 */
export class CarritoNoConectadoAdapter implements CarritoParaPedidos {
  async paraConfirmar(): Promise<CarritoParaConfirmar> {
    throw new PedidosError(
      503,
      'carrito_no_disponible',
      'El servicio de carrito todavía no está conectado en este entorno.',
    );
  }

  async vaciarTrasPedido(): Promise<void> {
    // Sin efecto mientras Carrito no esté conectado.
  }
}

/**
 * T022 — Implementación real de `PedidosPorCliente` para el módulo Clientes (Spec #2, R9).
 * Traduce los estados de Pedidos al vocabulario visible de Clientes.
 */
export class PedidosPorClienteAdapter implements PedidosPorCliente {
  constructor(
    private readonly repo: PedidosRepositoryPort,
    private readonly cuentaDe: (personaId: string) => Promise<string | null>,
  ) {}

  async listar(personaId: string): Promise<PedidoResumen[]> {
    const cuentaId = await this.cuentaDe(personaId);
    if (!cuentaId) return [];
    const { pedidos } = await this.repo.listarPorCuenta(cuentaId, { limite: 50 });
    return pedidos.map((p) => ({
      id: p.id,
      fecha: p.creadoEn.toISOString(),
      totalCentavos: p.totalCentavos,
      estado: traducirEstadoAClientes(p.estado),
    }));
  }

  async hayEnCurso(personaId: string): Promise<boolean> {
    const cuentaId = await this.cuentaDe(personaId);
    if (!cuentaId) return false;
    return this.repo.tieneEnCurso(cuentaId);
  }
}
