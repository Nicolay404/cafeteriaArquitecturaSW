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
// Nunca permite modificar precios ni contenidos; invalida la caché versionada al instante.

export interface DisponibilidadServiceDeps {
  db: TransactionalDb;
  cache: CatalogoCache;
}

export class DisponibilidadService implements DescuentoExistencias {
  constructor(private readonly deps: DisponibilidadServiceDeps) {}

  async listarProductosPublicados(): Promise<ProductoDisponibilidadPersonal[]> {
    const { rows } = await this.deps.db.query<{
      id: string;
      menu_id: string;
      menu_nombre: string;
      categoria_nombre: string;
      nombre: string;
      disponibilidad: Disponibilidad;
      existencias: number | null;
      revision: number;
    }>(
      `SELECT p.id, p.menu_id, m.nombre AS menu_nombre, c.nombre AS categoria_nombre,
              p.nombre, p.disponibilidad, p.existencias, p.revision
       FROM catalog.producto p
       JOIN catalog.menu m ON m.id = p.menu_id
       JOIN catalog.categoria c ON c.id = p.categoria_id
       WHERE m.estado = 'publicado'
       ORDER BY m.nombre, c.orden, p.orden, p.nombre`,
    );
    return rows.map((r) => ({
      id: r.id,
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
      const { rows: prevRows } = await tx.query<{
        id: string;
        menu_id: string;
        menu_nombre: string;
        categoria_nombre: string;
        nombre: string;
        disponibilidad: Disponibilidad;
        existencias: number | null;
        revision: number;
      }>(
        `SELECT p.id, p.menu_id, m.nombre AS menu_nombre, c.nombre AS categoria_nombre,
                p.nombre, p.disponibilidad, p.existencias, p.revision
         FROM catalog.producto p
         JOIN catalog.menu m ON m.id = p.menu_id
         JOIN catalog.categoria c ON c.id = p.categoria_id
         WHERE p.id = $1`,
        [productoId],
      );
      const prev = prevRows[0];
      if (!prev) throw new CatalogoError(404, 'no_encontrado', 'No encontramos ese producto.');

      if (input.revisionEsperada !== undefined && prev.revision !== input.revisionEsperada) {
        throw new CatalogoError(
          409,
          'conflicto_edicion',
          `Otro miembro del equipo actualizó este producto (revisión actual: ${prev.revision}). Recarga la lista.`,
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
        `UPDATE catalog.producto
         SET disponibilidad = $1, existencias = $2, revision = revision + 1, actualizado_en = now()
         WHERE id = $3
         RETURNING revision`,
        [disponibilidad, existencias, productoId],
      );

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
        id: prev.id,
        menuId: prev.menu_id,
        menuNombre: prev.menu_nombre,
        categoriaNombre: prev.categoria_nombre,
        nombre: prev.nombre,
        disponibilidad,
        existencias,
        revision: updated[0]!.revision,
      };
    });

    await this.deps.cache.invalidar();
    return actualizado;
  }

  /** Puerto DescuentoExistencias (Spec #6 Pedidos): descuenta existencias al confirmar venta. */
  async descontarPorVenta(
    items: readonly ItemVenta[],
    pedidoId: string,
  ): Promise<ResultadoDescuento> {
    const aplicados: ResultadoDescuento['aplicados'] = [];
    await this.deps.db.transaction(async (tx) => {
      for (const item of items) {
        if (!Number.isInteger(item.cantidad) || item.cantidad <= 0) {
          throw new CatalogoError(400, 'datos_invalidos', 'La cantidad vendida debe ser positiva.');
        }
        const { rows } = await tx.query<{
          id: string;
          disponibilidad: Disponibilidad;
          existencias: number | null;
        }>(
          `SELECT id, disponibilidad, existencias
           FROM catalog.producto
           WHERE id = $1
           FOR UPDATE`,
          [item.productoId],
        );
        const prod = rows[0];
        if (!prod) continue;
        if (prod.existencias === null) {
          aplicados.push({
            productoId: prod.id,
            existenciasRestantes: null,
            agotado: prod.disponibilidad === 'agotado',
          });
          continue;
        }
        const restantes = Math.max(0, prod.existencias - item.cantidad);
        const nuevaDisp: Disponibilidad = restantes === 0 ? 'agotado' : prod.disponibilidad;
        await tx.query(
          `UPDATE catalog.producto
           SET existencias = $1, disponibilidad = $2, revision = revision + 1, actualizado_en = now()
           WHERE id = $3`,
          [restantes, nuevaDisp, prod.id],
        );
        await tx.query(
          `INSERT INTO catalog.auditoria (entidad, entidad_id, accion, actor_id, actor_rol, antes, despues)
           VALUES ('producto', $1, 'cambiar_existencias', $2, 'sistema', $3::jsonb, $4::jsonb)`,
          [
            prod.id,
            pedidoId,
            JSON.stringify({ disponibilidad: prod.disponibilidad, existencias: prod.existencias }),
            JSON.stringify({ disponibilidad: nuevaDisp, existencias: restantes, pedidoId }),
          ],
        );
        if (restantes === 0) {
          await tx.query(
            `INSERT INTO catalog.outbox_catalogo (tipo, carga)
             VALUES ('catalogo.producto_agotado', $1::jsonb)`,
            [JSON.stringify({ productoId: prod.id, pedidoId, existencias: 0 })],
          );
        }
        aplicados.push({
          productoId: prod.id,
          existenciasRestantes: restantes,
          agotado: nuevaDisp === 'agotado',
        });
      }
    });

    await this.deps.cache.invalidar();
    return { aplicados };
  }
}
