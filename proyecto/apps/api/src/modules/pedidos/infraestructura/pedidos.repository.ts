import { randomUUID } from 'node:crypto';
import type { Db, TransactionalDb } from '../../../../../../packages/contracts/src/db.js';
import { formatoNumeroPedido } from '../dominio/codigo-retiro.js';
import { esFinal } from '../dominio/estados.js';
import type {
  CambioEstado,
  EstadoIdempotencia,
  EstadoPedido,
  LineaPedido,
  Pedido,
  PromocionEnLinea,
  RegistroIdempotencia,
} from '../dominio/tipos.js';
import { construirSobreEvento } from '../pedidos.deps.js';
import type {
  CrearPedidoInput,
  EventoOutboxEntrada,
  ListaPedidosPaginada,
  PedidoConHistorial,
  PedidosRepositoryPort,
  ResultadoReservaIdempotencia,
  TransicionPersistenciaInput,
} from '../aplicacion/puertos.js';

interface OrderRow {
  id: string;
  numero: string;
  codigo_retiro: string;
  cuenta_id: string | null;
  estado: EstadoPedido;
  version: number;
  subtotal_centavos: string | number;
  descuento_centavos: string | number;
  total_centavos: string | number;
  moneda: 'USD';
  cupon: string | null;
  forma_pago: string | null;
  pago_id: string | null;
  motivo_cancelacion: string | null;
  anonimizar_al_terminar: boolean;
  creado_en: Date | string;
  actualizado_en: Date | string;
  pagado_en: Date | string | null;
  anonimizado_en: Date | string | null;
}

interface OrderLineRow {
  pedido_id: string;
  posicion: number;
  producto_id: string;
  nombre: string;
  descripcion: string;
  cantidad: number;
  precio_unitario_centavos: string | number;
  descuento_centavos: string | number;
  total_centavos: string | number;
  menu_version: number;
  promociones: PromocionEnLinea[] | string;
}

interface StatusChangeRow {
  id: string | number;
  pedido_id: string;
  desde: EstadoPedido | null;
  hacia: EstadoPedido;
  autor_tipo: 'cliente' | 'personal' | 'sistema';
  autor_id: string | null;
  motivo: string | null;
  ocurrido_en: Date | string;
}

interface IdempotencyRow {
  cuenta_id: string;
  clave: string;
  pedido_id: string;
  huella: string;
  estado: EstadoIdempotencia;
  respuesta: Record<string, unknown> | null;
  creado_en: Date | string;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toNullableDate(value: Date | string | null): Date | null {
  return value === null ? null : toDate(value);
}

function parsePromociones(raw: PromocionEnLinea[] | string): PromocionEnLinea[] {
  if (typeof raw === 'string') return JSON.parse(raw) as PromocionEnLinea[];
  return raw;
}

function mapLine(row: OrderLineRow): LineaPedido {
  return {
    productoId: row.producto_id,
    nombre: row.nombre,
    descripcion: row.descripcion,
    cantidad: Number(row.cantidad),
    precioUnitarioCentavos: Number(row.precio_unitario_centavos),
    descuentoCentavos: Number(row.descuento_centavos),
    totalCentavos: Number(row.total_centavos),
    menuVersion: Number(row.menu_version),
    promociones: parsePromociones(row.promociones),
  };
}

function mapOrder(row: OrderRow, lineas: readonly LineaPedido[]): Pedido {
  return {
    id: row.id,
    numero: row.numero,
    codigoRetiro: row.codigo_retiro,
    cuentaId: row.cuenta_id,
    estado: row.estado,
    version: Number(row.version),
    subtotalCentavos: Number(row.subtotal_centavos),
    descuentoCentavos: Number(row.descuento_centavos),
    totalCentavos: Number(row.total_centavos),
    moneda: row.moneda,
    cupon: row.cupon,
    formaPago: row.forma_pago,
    pagoId: row.pago_id,
    motivoCancelacion: row.motivo_cancelacion,
    anonimizarAlTerminar: Boolean(row.anonimizar_al_terminar),
    creadoEn: toDate(row.creado_en),
    actualizadoEn: toDate(row.actualizado_en),
    pagadoEn: toNullableDate(row.pagado_en),
    anonimizadoEn: toNullableDate(row.anonimizado_en),
    lineas,
  };
}

function mapChange(row: StatusChangeRow): CambioEstado {
  return {
    id: Number(row.id),
    desde: row.desde,
    hacia: row.hacia,
    autorTipo: row.autor_tipo,
    autorId: row.autor_id,
    motivo: row.motivo,
    ocurridoEn: toDate(row.ocurrido_en),
  };
}

function mapIdempotency(row: IdempotencyRow): RegistroIdempotencia {
  return {
    cuentaId: row.cuenta_id,
    clave: row.clave,
    pedidoId: row.pedido_id,
    huella: row.huella,
    estado: row.estado,
    respuesta: row.respuesta,
    creadoEn: toDate(row.creado_en),
  };
}

async function insertarOutbox(tx: Db, evento: EventoOutboxEntrada): Promise<void> {
  const eventId = evento.eventId ?? randomUUID();
  const sobre = construirSobreEvento(evento.eventName, evento.aggregateId, evento.payload, eventId);
  await tx.query(
    `INSERT INTO orders.outbox (id, event_name, aggregate_type, aggregate_id, payload, status)
     VALUES ($1, $2, 'pedido', $3, $4::jsonb, 'pending')`,
    [eventId, evento.eventName, evento.aggregateId, JSON.stringify(sobre)],
  );
}

async function cargarLineasPorPedidos(
  db: Db,
  pedidoIds: readonly string[],
): Promise<Map<string, LineaPedido[]>> {
  const mapa = new Map<string, LineaPedido[]>();
  if (pedidoIds.length === 0) return mapa;
  const { rows } = await db.query<OrderLineRow>(
    `SELECT pedido_id, posicion, producto_id, nombre, descripcion, cantidad,
            precio_unitario_centavos, descuento_centavos, total_centavos,
            menu_version, promociones
     FROM orders.order_lines
     WHERE pedido_id = ANY($1::uuid[])
     ORDER BY pedido_id, posicion ASC`,
    [pedidoIds],
  );
  for (const row of rows) {
    const lista = mapa.get(row.pedido_id) ?? [];
    lista.push(mapLine(row));
    mapa.set(row.pedido_id, lista);
  }
  return mapa;
}

async function cargarHistorial(db: Db, pedidoId: string): Promise<CambioEstado[]> {
  const { rows } = await db.query<StatusChangeRow>(
    `SELECT id, pedido_id, desde, hacia, autor_tipo, autor_id, motivo, ocurrido_en
     FROM orders.status_changes
     WHERE pedido_id = $1
     ORDER BY ocurrido_en ASC, id ASC`,
    [pedidoId],
  );
  return rows.map(mapChange);
}

/**
 * Repositorio PostgreSQL del esquema `orders` (T007, T010, T025, T031).
 * Toda escritura de pedido o transición registra historial y outbox en la misma transacción.
 */
export class PedidosRepository implements PedidosRepositoryPort {
  constructor(private readonly db: TransactionalDb) {}

  async reservarIdempotencia(input: {
    cuentaId: string;
    clave: string;
    pedidoId: string;
    huella: string;
  }): Promise<ResultadoReservaIdempotencia> {
    return this.db.transaction(async (tx) => {
      const { rows: inserted } = await tx.query<IdempotencyRow>(
        `INSERT INTO orders.idempotency_keys (cuenta_id, clave, pedido_id, huella, estado)
         VALUES ($1, $2, $3, $4, 'en_curso')
         ON CONFLICT (cuenta_id, clave) DO NOTHING
         RETURNING cuenta_id, clave, pedido_id, huella, estado, respuesta, creado_en`,
        [input.cuentaId, input.clave, input.pedidoId, input.huella],
      );
      if (inserted[0]) {
        return { reservada: true, registro: mapIdempotency(inserted[0]) };
      }
      const { rows: existing } = await tx.query<IdempotencyRow>(
        `SELECT cuenta_id, clave, pedido_id, huella, estado, respuesta, creado_en
         FROM orders.idempotency_keys
         WHERE cuenta_id = $1 AND clave = $2`,
        [input.cuentaId, input.clave],
      );
      return { reservada: false, registro: mapIdempotency(existing[0]!) };
    });
  }

  async marcarIdempotenciaFallida(
    cuentaId: string,
    clave: string,
    respuesta: Record<string, unknown>,
  ): Promise<void> {
    await this.db.query(
      `UPDATE orders.idempotency_keys
       SET estado = 'fallida', respuesta = $3::jsonb
       WHERE cuenta_id = $1 AND clave = $2`,
      [cuentaId, clave, JSON.stringify(respuesta)],
    );
  }

  async purgarIdempotenciaExpirada(antesDe: Date): Promise<number> {
    const { rows } = await this.db.query<{ clave: string }>(
      `DELETE FROM orders.idempotency_keys WHERE creado_en < $1 RETURNING clave`,
      [antesDe.toISOString()],
    );
    return rows.length;
  }

  async crearPedidoTransaccional(input: CrearPedidoInput): Promise<PedidoConHistorial> {
    return this.db.transaction(async (tx) => {
      const { rows: seqRows } = await tx.query<{ seq: string }>(
        `SELECT nextval('orders.numero_pedido')::text AS seq`,
      );
      const numero = formatoNumeroPedido(BigInt(seqRows[0]!.seq));

      const { rows: orderRows } = await tx.query<OrderRow>(
        `INSERT INTO orders.orders (
           id, numero, codigo_retiro, cuenta_id, estado, version,
           subtotal_centavos, descuento_centavos, total_centavos, moneda, cupon
         ) VALUES ($1, $2, $3, $4, 'pendiente_pago', 1, $5, $6, $7, 'USD', $8)
         RETURNING id, numero, codigo_retiro, cuenta_id, estado, version,
                   subtotal_centavos, descuento_centavos, total_centavos, moneda, cupon,
                   forma_pago, pago_id, motivo_cancelacion, anonimizar_al_terminar,
                   creado_en, actualizado_en, pagado_en, anonimizado_en`,
        [
          input.id,
          numero,
          input.codigoRetiro,
          input.cuentaId,
          input.subtotalCentavos,
          input.descuentoCentavos,
          input.totalCentavos,
          input.cupon,
        ],
      );
      const orderRow = orderRows[0]!;

      for (let idx = 0; idx < input.lineas.length; idx += 1) {
        const linea = input.lineas[idx]!;
        await tx.query(
          `INSERT INTO orders.order_lines (
             pedido_id, posicion, producto_id, nombre, descripcion, cantidad,
             precio_unitario_centavos, descuento_centavos, total_centavos,
             menu_version, promociones
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)`,
          [
            input.id,
            idx,
            linea.productoId,
            linea.nombre,
            linea.descripcion,
            linea.cantidad,
            linea.precioUnitarioCentavos,
            linea.descuentoCentavos,
            linea.totalCentavos,
            linea.menuVersion,
            JSON.stringify(linea.promociones),
          ],
        );
      }

      const { rows: changeRows } = await tx.query<StatusChangeRow>(
        `INSERT INTO orders.status_changes (pedido_id, desde, hacia, autor_tipo, autor_id, motivo)
         VALUES ($1, NULL, 'pendiente_pago', 'cliente', $2, NULL)
         RETURNING id, pedido_id, desde, hacia, autor_tipo, autor_id, motivo, ocurrido_en`,
        [input.id, input.cuentaId],
      );

      await insertarOutbox(tx, {
        ...input.eventoOutbox,
        payload: { ...input.eventoOutbox.payload, numero },
      });

      await tx.query(
        `UPDATE orders.idempotency_keys
         SET estado = 'completada', respuesta = NULL
         WHERE cuenta_id = $1 AND clave = $2`,
        [input.cuentaId, input.claveIdempotencia],
      );

      return {
        pedido: mapOrder(orderRow, input.lineas),
        historial: changeRows.map(mapChange),
      };
    });
  }

  async obtenerPorId(pedidoId: string): Promise<PedidoConHistorial | null> {
    const { rows } = await this.db.query<OrderRow>(
      `SELECT id, numero, codigo_retiro, cuenta_id, estado, version,
              subtotal_centavos, descuento_centavos, total_centavos, moneda, cupon,
              forma_pago, pago_id, motivo_cancelacion, anonimizar_al_terminar,
              creado_en, actualizado_en, pagado_en, anonimizado_en
       FROM orders.orders
       WHERE id = $1`,
      [pedidoId],
    );
    const row = rows[0];
    if (!row) return null;
    const [lineasMapa, historial] = await Promise.all([
      cargarLineasPorPedidos(this.db, [pedidoId]),
      cargarHistorial(this.db, pedidoId),
    ]);
    return {
      pedido: mapOrder(row, lineasMapa.get(pedidoId) ?? []),
      historial,
    };
  }

  async listarPorCuenta(
    cuentaId: string,
    opciones: { cursor?: string | null; limite?: number } = {},
  ): Promise<ListaPedidosPaginada> {
    const limite = Math.max(1, Math.min(opciones.limite ?? 20, 50));
    const params: unknown[] = [cuentaId];
    let filtroCursor = '';
    if (opciones.cursor) {
      filtroCursor = ' AND creado_en < $2';
      params.push(opciones.cursor);
    }
    params.push(limite + 1);
    const limitIdx = params.length;

    const { rows } = await this.db.query<OrderRow>(
      `SELECT id, numero, codigo_retiro, cuenta_id, estado, version,
              subtotal_centavos, descuento_centavos, total_centavos, moneda, cupon,
              forma_pago, pago_id, motivo_cancelacion, anonimizar_al_terminar,
              creado_en, actualizado_en, pagado_en, anonimizado_en
       FROM orders.orders
       WHERE cuenta_id = $1${filtroCursor}
       ORDER BY creado_en DESC, id DESC
       LIMIT $${limitIdx}`,
      params,
    );

    const hayMas = rows.length > limite;
    const pagina = hayMas ? rows.slice(0, limite) : rows;
    const ids = pagina.map((r) => r.id);
    const lineasMapa = await cargarLineasPorPedidos(this.db, ids);
    const pedidos = pagina.map((r) => mapOrder(r, lineasMapa.get(r.id) ?? []));
    const ultimo = pedidos[pedidos.length - 1];
    return {
      pedidos,
      siguiente: hayMas && ultimo ? ultimo.creadoEn.toISOString() : null,
    };
  }

  async tieneEnCurso(cuentaId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ existe: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM orders.orders
         WHERE cuenta_id = $1 AND estado NOT IN ('entregado', 'cancelado')
       ) AS existe`,
      [cuentaId],
    );
    return Boolean(rows[0]?.existe);
  }

  async listarCola(estados: readonly EstadoPedido[]): Promise<readonly Pedido[]> {
    if (estados.length === 0) return [];
    const { rows } = await this.db.query<OrderRow>(
      `SELECT id, numero, codigo_retiro, cuenta_id, estado, version,
              subtotal_centavos, descuento_centavos, total_centavos, moneda, cupon,
              forma_pago, pago_id, motivo_cancelacion, anonimizar_al_terminar,
              creado_en, actualizado_en, pagado_en, anonimizado_en
       FROM orders.orders
       WHERE estado = ANY($1::text[])
       ORDER BY COALESCE(pagado_en, creado_en) ASC, id ASC`,
      [estados],
    );
    const lineasMapa = await cargarLineasPorPedidos(
      this.db,
      rows.map((r) => r.id),
    );
    return rows.map((r) => mapOrder(r, lineasMapa.get(r.id) ?? []));
  }

  async aplicarTransicion(input: TransicionPersistenciaInput): Promise<PedidoConHistorial | null> {
    return this.db.transaction(async (tx) => {
      if (input.eventIdProcesado) {
        const { rows: ev } = await tx.query<{ event_id: string }>(
          `INSERT INTO orders.eventos_procesados (event_id, event_name)
           VALUES ($1, $2)
           ON CONFLICT (event_id) DO NOTHING
           RETURNING event_id`,
          [input.eventIdProcesado.eventId, input.eventIdProcesado.eventName],
        );
        if (!ev[0]) return null;
      }

      const esEstadoFinal = esFinal(input.hacia);
      const { rows: updated } = await tx.query<OrderRow>(
        `UPDATE orders.orders
         SET estado = $1,
             version = version + 1,
             actualizado_en = now(),
             forma_pago = COALESCE($2, forma_pago),
             pago_id = COALESCE($3, pago_id),
             pagado_en = COALESCE($4, pagado_en),
             motivo_cancelacion = CASE WHEN $1 = 'cancelado' THEN $5 ELSE motivo_cancelacion END,
             cuenta_id = CASE WHEN $6 AND anonimizar_al_terminar THEN NULL ELSE cuenta_id END,
             anonimizado_en = CASE
               WHEN $6 AND anonimizar_al_terminar AND anonimizado_en IS NULL THEN now()
               ELSE anonimizado_en
             END
         WHERE id = $7 AND version = $8 AND estado = $9
         RETURNING id, numero, codigo_retiro, cuenta_id, estado, version,
                   subtotal_centavos, descuento_centavos, total_centavos, moneda, cupon,
                   forma_pago, pago_id, motivo_cancelacion, anonimizar_al_terminar,
                   creado_en, actualizado_en, pagado_en, anonimizado_en`,
        [
          input.hacia,
          input.formaPago ?? null,
          input.pagoId ?? null,
          input.pagadoEn ? input.pagadoEn.toISOString() : null,
          input.motivoCancelacion ?? input.motivo ?? null,
          esEstadoFinal,
          input.pedidoId,
          input.versionEsperada,
          input.desde,
        ],
      );

      const row = updated[0];
      if (!row) return null;

      await tx.query(
        `INSERT INTO orders.status_changes (pedido_id, desde, hacia, autor_tipo, autor_id, motivo)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [input.pedidoId, input.desde, input.hacia, input.autorTipo, input.autorId, input.motivo],
      );

      await insertarOutbox(tx, input.eventoOutbox);

      const [lineasMapa, historial] = await Promise.all([
        cargarLineasPorPedidos(tx, [input.pedidoId]),
        cargarHistorial(tx, input.pedidoId),
      ]);
      return {
        pedido: mapOrder(row, lineasMapa.get(input.pedidoId) ?? []),
        historial,
      };
    });
  }

  async registrarEventoOutboxSinCambio(input: {
    evento: EventoOutboxEntrada;
    eventIdProcesado?: { readonly eventId: string; readonly eventName: string };
  }): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      if (input.eventIdProcesado) {
        const { rows: ev } = await tx.query<{ event_id: string }>(
          `INSERT INTO orders.eventos_procesados (event_id, event_name)
           VALUES ($1, $2)
           ON CONFLICT (event_id) DO NOTHING
           RETURNING event_id`,
          [input.eventIdProcesado.eventId, input.eventIdProcesado.eventName],
        );
        if (!ev[0]) return false;
      }
      await insertarOutbox(tx, input.evento);
      return true;
    });
  }

  async eventoYaProcesado(eventId: string): Promise<boolean> {
    const { rows } = await this.db.query<{ existe: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM orders.eventos_procesados WHERE event_id = $1) AS existe`,
      [eventId],
    );
    return Boolean(rows[0]?.existe);
  }

  async cancelarCaducados(input: {
    antesDe: Date;
    lote: number;
    ahora: Date;
  }): Promise<readonly Pedido[]> {
    return this.db.transaction(async (tx) => {
      const { rows: seleccionados } = await tx.query<OrderRow>(
        `SELECT id, numero, codigo_retiro, cuenta_id, estado, version,
                subtotal_centavos, descuento_centavos, total_centavos, moneda, cupon,
                forma_pago, pago_id, motivo_cancelacion, anonimizar_al_terminar,
                creado_en, actualizado_en, pagado_en, anonimizado_en
         FROM orders.orders
         WHERE estado = 'pendiente_pago' AND creado_en < $1
         ORDER BY creado_en ASC
         LIMIT $2
         FOR UPDATE SKIP LOCKED`,
        [input.antesDe.toISOString(), input.lote],
      );
      if (seleccionados.length === 0) return [];

      const ids = seleccionados.map((r) => r.id);
      const lineasMapa = await cargarLineasPorPedidos(tx, ids);
      const cancelados: Pedido[] = [];

      for (const row of seleccionados) {
        const { rows: updated } = await tx.query<OrderRow>(
          `UPDATE orders.orders
           SET estado = 'cancelado',
               version = version + 1,
               actualizado_en = $1,
               motivo_cancelacion = 'caducidad',
               cuenta_id = CASE WHEN anonimizar_al_terminar THEN NULL ELSE cuenta_id END,
               anonimizado_en = CASE
                 WHEN anonimizar_al_terminar AND anonimizado_en IS NULL THEN $1
                 ELSE anonimizado_en
               END
           WHERE id = $2 AND estado = 'pendiente_pago'
           RETURNING id, numero, codigo_retiro, cuenta_id, estado, version,
                     subtotal_centavos, descuento_centavos, total_centavos, moneda, cupon,
                     forma_pago, pago_id, motivo_cancelacion, anonimizar_al_terminar,
                     creado_en, actualizado_en, pagado_en, anonimizado_en`,
          [input.ahora.toISOString(), row.id],
        );
        const actualizado = updated[0];
        if (!actualizado) continue;

        const lineas = lineasMapa.get(row.id) ?? [];
        await tx.query(
          `INSERT INTO orders.status_changes (pedido_id, desde, hacia, autor_tipo, autor_id, motivo, ocurrido_en)
           VALUES ($1, 'pendiente_pago', 'cancelado', 'sistema', NULL, 'caducidad', $2)`,
          [row.id, input.ahora.toISOString()],
        );
        await insertarOutbox(tx, {
          eventName: 'pedido.cancelado',
          aggregateId: row.id,
          payload: {
            orderId: row.id,
            reason: 'caducidad',
            cancelledAt: input.ahora.toISOString(),
            wasPaid: false,
            items: lineas.map((l) => ({ productId: l.productoId, quantity: l.cantidad })),
          },
        });
        cancelados.push(mapOrder(actualizado, lineas));
      }

      return cancelados;
    });
  }

  async anonimizarPorCuenta(input: {
    eventId: string;
    cuentaId: string;
    ahora: Date;
  }): Promise<{ anonimizados: number; marcados: number }> {
    return this.db.transaction(async (tx) => {
      const { rows: ev } = await tx.query<{ event_id: string }>(
        `INSERT INTO orders.eventos_procesados (event_id, event_name)
         VALUES ($1, 'cliente.eliminado')
         ON CONFLICT (event_id) DO NOTHING
         RETURNING event_id`,
        [input.eventId],
      );
      if (!ev[0]) return { anonimizados: 0, marcados: 0 };

      const { rows: finales } = await tx.query<{ id: string }>(
        `UPDATE orders.orders
         SET cuenta_id = NULL, anonimizado_en = $2, actualizado_en = $2
         WHERE cuenta_id = $1 AND estado IN ('entregado', 'cancelado')
         RETURNING id`,
        [input.cuentaId, input.ahora.toISOString()],
      );

      const { rows: enCurso } = await tx.query<{ id: string }>(
        `UPDATE orders.orders
         SET anonimizar_al_terminar = true, actualizado_en = $2
         WHERE cuenta_id = $1 AND estado NOT IN ('entregado', 'cancelado')
         RETURNING id`,
        [input.cuentaId, input.ahora.toISOString()],
      );

      return { anonimizados: finales.length, marcados: enCurso.length };
    });
  }
}
