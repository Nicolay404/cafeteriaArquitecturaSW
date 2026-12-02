// Conexión del módulo Promociones para la raíz de composición (app.ts). Construye el
// repositorio (Postgres), la caché de vigentes y el límite de intentos de cupón (Redis) y el
// cotizador, sin que nadie fuera del módulo conozca esas piezas internas (constitución V).
// - cotizador: para Carrito (spec 4) y Pedidos (spec 6).
// - usos: consumo y liberación de usos de cupón por pedido (spec 6).
// - administrar: altas, ediciones y estados; cada cambio invalida la caché al momento (R8),
//   así una promoción creada o pausada se nota enseguida en los precios. Incluye el historial
//   de auditoría para Reportes (spec 8).

import type { Pool } from 'pg';
import type { createClient } from 'redis';
import { CotizadorPromociones, type Reloj } from './aplicacion/cotizador.service.js';
import type { AccionEstado, DatosPromocion } from './dominio/promocion.js';
import type { EstadoPromocion, Promocion, ResultadoUsos } from './dominio/tipos.js';
import { CacheVigentes } from './infraestructura/cache-vigentes.js';
import {
  LIMITE_CUPONES,
  LimitadorIntentosRedis,
} from './infraestructura/limitador-intentos.redis.js';
import {
  RepositorioPromociones,
  type CambioPromocion,
} from './infraestructura/promociones.repository.js';

export interface DependenciasPromociones {
  readonly pool: Pool;
  /** Cliente ya conectado; la raíz de composición lo cierra al apagar la app. */
  readonly redis: ReturnType<typeof createClient>;
  /** Prefijo común de las claves Redis de la app; se le añade `:promociones`. */
  readonly prefijo: string;
  readonly reloj?: Reloj;
}

export interface AdministracionPromociones {
  crear(datos: DatosPromocion, actorId: string): Promise<Promocion>;
  actualizar(
    id: string,
    version: number,
    datos: DatosPromocion,
    actorId: string,
  ): Promise<Promocion>;
  cambiarEstado(
    id: string,
    version: number,
    accion: AccionEstado,
    actorId: string,
  ): Promise<Promocion>;
  obtener(id: string): Promise<Promocion | undefined>;
  listar(filtro?: { estado?: EstadoPromocion; etiquetaFestividad?: string }): Promise<Promocion[]>;
  historial(id: string): Promise<CambioPromocion[]>;
}

export interface UsosDeCupon {
  registrarUsos(pedidoId: string, promocionIds: readonly string[]): Promise<ResultadoUsos>;
  liberarUsos(pedidoId: string): Promise<void>;
}

export interface ModuloPromociones {
  readonly cotizador: CotizadorPromociones;
  readonly administrar: AdministracionPromociones;
  readonly usos: UsosDeCupon;
}

export function crearPromociones(deps: DependenciasPromociones): ModuloPromociones {
  const prefijo = `${deps.prefijo}:promociones`;
  const repositorio = new RepositorioPromociones(deps.pool);
  const cache = new CacheVigentes(repositorio, deps.redis, { prefijo });
  const limitador = new LimitadorIntentosRedis(deps.redis, { prefijo, ...LIMITE_CUPONES });
  const cotizador = new CotizadorPromociones(cache, {
    limitador,
    ...(deps.reloj ? { reloj: deps.reloj } : {}),
  });

  const yInvalidar = async (cambio: Promise<Promocion>): Promise<Promocion> => {
    const promocion = await cambio;
    await cache.invalidar();
    return promocion;
  };

  return {
    cotizador,
    administrar: {
      crear: (datos, actorId) => yInvalidar(repositorio.crear(datos, actorId)),
      actualizar: (id, version, datos, actorId) =>
        yInvalidar(repositorio.actualizar(id, version, datos, actorId)),
      cambiarEstado: (id, version, accion, actorId) =>
        yInvalidar(repositorio.cambiarEstado(id, version, accion, actorId)),
      obtener: (id) => repositorio.obtener(id),
      listar: (filtro) => repositorio.listar(filtro),
      historial: (id) => repositorio.historial(id),
    },
    usos: {
      registrarUsos: (pedidoId, promocionIds) => repositorio.registrarUsos(pedidoId, promocionIds),
      liberarUsos: (pedidoId) => repositorio.liberarUsos(pedidoId),
    },
  };
}
