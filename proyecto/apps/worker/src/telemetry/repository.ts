import type { TransactionalDb } from '../../../../packages/contracts/src/db.js';
import { eventoEntrega } from '../../../../packages/contracts/src/telemetry.js';
import type {
  CursorFuente,
  EventoEntrega,
  Source,
} from '../../../../packages/contracts/src/telemetry.js';

// T070 — eventos y cursores durables. Reglas: persistir ANTES de enviar; el cursor solo avanza en la
// misma transacción que guarda el lote; repetir un evento (solapamiento) no lo duplica; un evento no
// entregado se reintenta con espera creciente y nunca se borra por haber fallado.

export interface PendingEvent extends EventoEntrega {
  id: number;
  retryCount: number;
}

const BACKOFF_BASE_SECONDS = 30;
export const BACKOFF_MAX_SECONDS = 3600;
export const DETAIL_RETENTION_DAYS = 90;

/** Espera antes del reintento número `retry` (1, 2, 3…): 30 s, 60 s, 2 min… hasta 1 hora. */
export const backoffSeconds = (retry: number) =>
  Math.min(BACKOFF_BASE_SECONDS * 2 ** Math.max(0, retry - 1), BACKOFF_MAX_SECONDS);

interface EventRow {
  id: string;
  source: Source;
  external_id: string;
  attempt: number;
  type: EventoEntrega['tipo'];
  occurred_at: Date;
  deployment_id: string | null;
  payload: EventoEntrega['payload'];
  retry_count: number;
}

/** El evento sin los datos de la cola (id y reintentos). */
export function toDelivery(pending: PendingEvent): EventoEntrega {
  const event: EventoEntrega & Partial<PendingEvent> = { ...pending };
  delete event.id;
  delete event.retryCount;
  return event;
}

const toEvent = (row: EventRow): PendingEvent => ({
  id: Number(row.id),
  source: row.source,
  externalId: row.external_id,
  attempt: row.attempt,
  tipo: row.type,
  occurredAt: row.occurred_at.toISOString(),
  ...(row.deployment_id ? { deploymentId: row.deployment_id } : {}),
  payload: row.payload,
  retryCount: row.retry_count,
});

export class TelemetryRepository {
  constructor(private readonly db: TransactionalDb) {}

  /**
   * Guarda un lote y avanza el cursor en una sola transacción. Todo evento se valida antes: si uno no
   * cumple el contrato (p. ej. trae un dato personal), no se guarda NADA y el cursor no avanza.
   */
  async saveBatch(
    events: readonly EventoEntrega[],
    cursor?: Pick<CursorFuente, 'source' | 'lastCursor' | 'watermark'>,
  ): Promise<{ inserted: number }> {
    const valid = events.map((event) => eventoEntrega.parse(event));
    return this.db.transaction(async (tx) => {
      let inserted = 0;
      for (const event of valid) {
        const { rowCount } = await tx.query(
          `INSERT INTO telemetry.event
             (source, external_id, attempt, type, occurred_at, deployment_id, payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
           ON CONFLICT (source, external_id, attempt, type) DO NOTHING`,
          [
            event.source,
            event.externalId,
            event.attempt,
            event.tipo,
            event.occurredAt,
            event.deploymentId ?? null,
            JSON.stringify(event.payload),
          ],
        );
        inserted += rowCount ?? 0;
      }
      if (cursor)
        // El cursor nunca retrocede: una ejecución atrasada no deshace el avance de otra.
        await tx.query(
          `INSERT INTO telemetry.cursor (source, last_cursor, watermark) VALUES ($1, $2, $3)
           ON CONFLICT (source) DO UPDATE
             SET last_cursor = EXCLUDED.last_cursor, watermark = EXCLUDED.watermark, updated_at = now()
           WHERE telemetry.cursor.watermark <= EXCLUDED.watermark`,
          [cursor.source, cursor.lastCursor, cursor.watermark],
        );
      return { inserted };
    });
  }

  async cursor(source: Source): Promise<CursorFuente | null> {
    const { rows } = await this.db.query<{
      source: Source;
      last_cursor: string;
      watermark: Date;
      updated_at: Date;
    }>(
      'SELECT source, last_cursor, watermark, updated_at FROM telemetry.cursor WHERE source = $1',
      [source],
    );
    const row = rows[0];
    return row
      ? {
          source: row.source,
          lastCursor: row.last_cursor,
          watermark: row.watermark.toISOString(),
          updatedAt: row.updated_at.toISOString(),
        }
      : null;
  }

  /**
   * Reclama eventos pendientes para enviarlos. Los reclamados quedan ocultos `leaseSeconds`; si el
   * proceso muere sin confirmar, vuelven a estar disponibles solos. Dos exportadores no reciben el mismo.
   */
  async claim(limit: number, leaseSeconds = 60): Promise<PendingEvent[]> {
    const { rows } = await this.db.query<EventRow>(
      `UPDATE telemetry.event
          SET next_attempt_at = now() + make_interval(secs => $2::double precision)
        WHERE id IN (
          SELECT id FROM telemetry.event
           WHERE delivered_at IS NULL AND next_attempt_at <= now()
           ORDER BY occurred_at, id
           LIMIT $1
           FOR UPDATE SKIP LOCKED
        )
        RETURNING id, source, external_id, attempt, type, occurred_at, deployment_id, payload, retry_count`,
      [limit, leaseSeconds],
    );
    return rows
      .map(toEvent)
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id - b.id);
  }

  async markDelivered(ids: readonly number[]): Promise<void> {
    if (ids.length === 0) return;
    await this.db.query(
      'UPDATE telemetry.event SET delivered_at = now() WHERE id = ANY($1::bigint[]) AND delivered_at IS NULL',
      [ids],
    );
  }

  async markFailed(events: readonly Pick<PendingEvent, 'id' | 'retryCount'>[]): Promise<void> {
    for (const event of events) {
      const retry = event.retryCount + 1;
      await this.db.query(
        `UPDATE telemetry.event
            SET retry_count = $2,
                next_attempt_at = now() + make_interval(secs => $3::double precision)
          WHERE id = $1 AND delivered_at IS NULL`,
        [event.id, retry, backoffSeconds(retry)],
      );
    }
  }

  async stats(): Promise<{ pendientes: number; entregados: number }> {
    const { rows } = await this.db.query<{ pendientes: string; entregados: string }>(
      `SELECT count(*) FILTER (WHERE delivered_at IS NULL) AS pendientes,
              count(*) FILTER (WHERE delivered_at IS NOT NULL) AS entregados
         FROM telemetry.event`,
    );
    return { pendientes: Number(rows[0]!.pendientes), entregados: Number(rows[0]!.entregados) };
  }

  /** Todos los eventos desde una fecha, para calcular métricas de equipo. */
  async since(from: string): Promise<EventoEntrega[]> {
    const { rows } = await this.db.query<EventRow>(
      `SELECT id, source, external_id, attempt, type, occurred_at, deployment_id, payload, retry_count
         FROM telemetry.event WHERE occurred_at >= $1 ORDER BY occurred_at, id`,
      [from],
    );
    return rows.map((row) => toDelivery(toEvent(row)));
  }

  /**
   * Derecho de eliminación de un miembro del equipo: quita su identificador de todos los eventos
   * guardados (el hecho se conserva, sin persona). En Loki se pide además el borrado del inquilino
   * individual (ver decisions/metrics-privacy.md).
   */
  async eraseActor(actorId: number): Promise<number> {
    const { rowCount } = await this.db.query(
      "UPDATE telemetry.event SET payload = payload - 'actorId' WHERE payload->>'actorId' = $1",
      [String(actorId)],
    );
    return rowCount ?? 0;
  }

  /**
   * Retención del detalle (propuesta de 90 días, pendiente de aprobación): borra solo eventos YA
   * entregados y más antiguos que el plazo. Lo no entregado nunca se borra por antigüedad.
   */
  async purge(days: number = DETAIL_RETENTION_DAYS): Promise<number> {
    if (!Number.isInteger(days) || days < 1)
      throw new Error('La retención debe ser de 1 día o más');
    const { rowCount } = await this.db.query(
      `DELETE FROM telemetry.event
        WHERE delivered_at IS NOT NULL AND occurred_at < now() - make_interval(days => $1)`,
      [days],
    );
    return rowCount ?? 0;
  }
}
