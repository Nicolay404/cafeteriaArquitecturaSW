import type {
  Disponibilidad,
  DisponibilidadPatchRequest,
  ProductoDisponibilidadPersonal,
} from '../../../../../packages/contracts/src/catalogo.js';
import type { TransactionalDb } from '../../../../../packages/contracts/src/db.js';
import type { CatalogoCache } from './catalogo.cache.js';
import { CatalogoError } from './catalogo.deps.js';
import type { DescuentoExistencias, ItemVenta, ResultadoDescuento } from './ports.js';

// Gestión operativa de disponibilidad y existencias (US4 / FR-008 / FR-009).
// Opera únicamente sobre `catalog.producto_operativo` (productos publicados), con bloqueo
// pesimista FOR UPDATE, verificación de revisión e idempotencia por pedidoId.

export interface DisponibilidadServiceDeps {
  db: TransactionalDb;
  cache: CatalogoCache;
}

interface OperativoRow {
  producto_id: string;
  menu_id: string;
  menu_nombre: string;
  categoria_nombre: string;
  nombre: string;
  disponibilidad: Disponibilidad;
  existencias: number | null;
  revision: number;
}

export class DisponibilidadService implements DescuentoExistencias {
  constructor(private readonly deps: DisponibilidadServiceDeps) {}

  async listarProductosPublicados(): Promise<ProductoDisponibilidadPersonal[]> {
    const { rows } = await this.deps.db.query<OperativoRow>(
      `SELECT o.producto_id, o.menu_id, o.menu_nombre, o.categoria_nombre,
              o.nombre, o.disponibilidad, o.existencias, o.revision
       FROM catalog.producto_operativo o
       JOIN catalog.menu m ON m.id = o.menu_id
       WHERE m.estado = 'publicado' AND o.activo = true
       ORDER BY o.menu_nombre, o.categoria_nombre, o.nombre`,
    );
    return rows.map((r) => ({
      id: r.producto_id,
      menuId: r.menu_id,
      menuNombre: r.menu_nombre,
      categoriaNombre: r.categoria_nombre,
      nombre: r.nombre,
      disponibilidad: r.disponibilidad,
      existencias: r.existencias,
      revision: r.revision,
    }));
  }

  async actualizarDisponibilidad(
    productoId: string,
    input: DisponibilidadPatchRequest,
    actorId: string,
    actorRol: 'personal' | 'admin',
  ): Promise<ProductoDisponibilidadPersonal> {
    const actualizado = await this.deps.db.transaction(async (tx) => {
      // Bloqueo FOR UPDATE para serializar contra descuentos de ventas concurrentes.
      const { rows: prevRows } = await tx.query<OperativoRow>(
        `SELECT o.producto_id, o.menu_id, o.menu_nombre, o.categoria_nombre,
                o.nombre, o.disponibilidad, o.existencias, o.revision
         FROM catalog.producto_operativo o
         JOIN catalog.menu m ON m.id = o.menu_id
         WHERE o.producto_id = $1 AND m.estado = 'publicado' AND o.activo = true
         FOR UPDATE OF o`,
        [productoId],
      );
      const prev = prevRows[0];
      if (!prev) {
        throw new CatalogoError(404, 'no_encontrado', 'No encontramos ese producto publicado.');
      }

      if (input.revisionEsperada !== undefined && prev.revision !== input.revisionEsperada) {
        throw new CatalogoError(
          409,
          'conflicto_edicion',
          `Otro cambio actualizó este producto (revisión actual: ${prev.revision}). Recarga la lista.`,
        );
      }

      const existencias = input.existencias === undefined ? prev.existencias : input.existencias;
      if (input.disponibilidad === 'disponible' && existencias === 0) {
        throw new CatalogoError(
          400,
          'existencias_en_cero',
          'No puedes marcar disponible un producto con 0 existencias. Repón existencias o quita el control numérico.',
          [{ campo: 'existencias', mensaje: 'Indica al menos 1 unidad o deja sin límite.' }],
        );
      }
      const disponibilidad: Disponibilidad = existencias === 0 ? 'agotado' : input.disponibilidad;

      const { rows: updated } = await tx.query<{ revision: number }>(
        `UPDATE catalog.producto_operativo
         SET disponibilidad = $1, existencias = $2, revision = revision + 1, actualizado_en = now()
         WHERE producto_id = $3 AND revision = $4
         RETURNING revision`,
        [disponibilidad, existencias, productoId, prev.revision],
      );
      if (!updated[0]) {
        throw new CatalogoError(
          409,
          'conflicto_edicion',
          'El estado del producto cambió al mismo tiempo. Recarga e inténtalo de nuevo.',
        );
      }

      const accion =
        input.existencias !== undefined && prev.existencias !== existencias
          ? 'cambiar_existencias'
          : 'cambiar_disponibilidad';

      await tx.query(
        `INSERT INTO catalog.auditoria (entidad, entidad_id, accion, actor_id, actor_rol, antes, despues)
         VALUES ('producto', $1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
        [
          productoId,
          accion,
          actorId,
          actorRol,
          JSON.stringify({ disponibilidad: prev.disponibilidad, existencias: prev.existencias }),
          JSON.stringify({ disponibilidad, existencias }),
        ],
      );

      const tipoEvento =
        disponibilidad === 'agotado'
          ? 'catalogo.producto_agotado'
          : 'catalogo.disponibilidad_cambiada';
      await tx.query(
        `INSERT INTO catalog.outbox_catalogo (tipo, carga)
         VALUES ($1, $2::jsonb)`,
        [tipoEvento, JSON.stringify({ productoId, disponibilidad, existencias })],
      );

      return {
        id: prev.producto_id,
        menuId: prev.menu_id,
        menuNombre: prev.menu_nombre,
        categoriaNombre: prev.categoria_nombre,
        nombre: prev.nombre,
        disponibilidad,
        existencias,
        revision: updated[0].revision,
      };
    });

    await this.deps.cache.invalidar();
    return actualizado;
  }

  /**
   * Puerto DescuentoExistencias (Spec #6 Pedidos):
   * - Idempotente por `pedidoId` (`catalog.descuento_venta`).
   * - Rechaza productos inexistentes/no publicados (404) y existencias insuficientes (409).
   * - Bloquea filas en orden determinista con FOR UPDATE para evitar carreras y deadlocks.
   */
  async descontarPorVenta(
    items: readonly ItemVenta[],
    pedidoId: string,
  ): Promise<ResultadoDescuento> {
    if (items.length === 0) return { aplicados: [] };

    const resultado = await this.deps.db.transaction(async (tx) => {
      // 1. Idempotencia por pedidoId.
      const { rows: previo } = await tx.query<{ resultado: ResultadoDescuento }>(
        `SELECT resultado FROM catalog.descuento_venta WHERE pedido_id = $1 FOR UPDATE`,
        [pedidoId],
      );
      if (previo[0]) return { resultado: previo[0].resultado, repetido: true };

      // Consolidar cantidades por productoId y ordenar para evitar deadlocks.
      const acumulado = new Map<string, number>();
      for (const item of items) {
        if (!Number.isInteger(item.cantidad) || item.cantidad <= 0) {
          throw new CatalogoError(400, 'datos_invalidos', 'La cantidad vendida debe ser positiva.');
        }
        acumulado.set(item.productoId, (acumulado.get(item.productoId) ?? 0) + item.cantidad);
      }
      const ordenados = [...acumulado.entries()].sort(([a], [b]) => a.localeCompare(b));

      const aplicados: ResultadoDescuento['aplicados'] = [];
      for (const [productoId, cantidad] of ordenados) {
        const { rows } = await tx.query<{
          producto_id: string;
          disponibilidad: Disponibilidad;
          existencias: number | null;
          revision: number;
        }>(
          `SELECT o.producto_id, o.disponibilidad, o.existencias, o.revision
           FROM catalog.producto_operativo o
           JOIN catalog.menu m ON m.id = o.menu_id
           WHERE o.producto_id = $1 AND m.estado = 'publicado' AND o.activo = true
           FOR UPDATE OF o`,
          [productoId],
        );
        const prod = rows[0];
        if (!prod) {
          throw new CatalogoError(
            404,
            'producto_no_encontrado',
            `El producto ${productoId} no existe o no está publicado.`,
          );
        }

        if (prod.existencias === null) {
          if (prod.disponibilidad === 'agotado') {
            throw new CatalogoError(
              409,
              'producto_agotado',
              `El producto ${productoId} está agotado y no se puede descontar.`,
            );
          }
          aplicados.push({
            productoId: prod.producto_id,
            existenciasRestantes: null,
            agotado: false,
          });
          continue;
        }

        if (prod.existencias < cantidad) {
          throw new CatalogoError(
            409,
            'existencias_insuficientes',
            `No hay existencias suficientes para el producto ${productoId} (disponibles: ${prod.existencias}, solicitadas: ${cantidad}).`,
          );
        }

        const restantes = prod.existencias - cantidad;
        const nuevaDisp: Disponibilidad = restantes === 0 ? 'agotado' : prod.disponibilidad;
        await tx.query(
          `UPDATE catalog.producto_operativo
           SET existencias = $1, disponibilidad = $2, revision = revision + 1, actualizado_en = now()
           WHERE producto_id = $3 AND revision = $4`,
          [restantes, nuevaDisp, prod.producto_id, prod.revision],
        );
        await tx.query(
          `INSERT INTO catalog.auditoria (entidad, entidad_id, accion, actor_id, actor_rol, antes, despues)
           VALUES ('producto', $1, 'cambiar_existencias', $2, 'sistema', $3::jsonb, $4::jsonb)`,
          [
            prod.producto_id,
            pedidoId,
            JSON.stringify({ disponibilidad: prod.disponibilidad, existencias: prod.existencias }),
            JSON.stringify({ disponibilidad: nuevaDisp, existencias: restantes, pedidoId }),
          ],
        );
        if (restantes === 0) {
          await tx.query(
            `INSERT INTO catalog.outbox_catalogo (tipo, carga)
             VALUES ('catalogo.producto_agotado', $1::jsonb)`,
            [JSON.stringify({ productoId: prod.producto_id, pedidoId, existencias: 0 })],
          );
        }
        aplicados.push({
          productoId: prod.producto_id,
          existenciasRestantes: restantes,
          agotado: nuevaDisp === 'agotado',
        });
      }

      const resFinal: ResultadoDescuento = { aplicados };
      await tx.query(
        `INSERT INTO catalog.descuento_venta (pedido_id, resultado) VALUES ($1, $2::jsonb)`,
        [pedidoId, JSON.stringify(resFinal)],
      );
      return { resultado: resFinal, repetido: false };
    });

    if (!resultado.repetido) await this.deps.cache.invalidar();
    return resultado.resultado;
  }
}
