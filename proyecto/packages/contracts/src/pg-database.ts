import type { Db, TransactionalDb } from './db.js';

// Adaptador de un pool de Postgres (lo cumple pg.Pool) al contrato TransactionalDb. No importa `pg`:
// describe solo lo que usa, así la API y el worker lo comparten sin dependencias nuevas.
interface Result {
  rows: unknown[];
  rowCount: number | null;
}
export interface ClientLike {
  query(text: string, values?: unknown[]): Promise<Result>;
  release(): void;
}
export interface PoolLike {
  query(text: string, values?: unknown[]): Promise<Result>;
  connect(): Promise<ClientLike>;
}

export class PgDatabase implements TransactionalDb {
  constructor(private readonly pool: PoolLike) {}

  query<T = unknown>(text: string, values?: unknown[]) {
    return this.pool.query(text, values) as Promise<{ rows: T[]; rowCount: number | null }>;
  }

  /** Lo hecho dentro se confirma o se deshace entero. */
  async transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work({
        query: <R>(text: string, values?: unknown[]) =>
          client.query(text, values) as Promise<{ rows: R[]; rowCount: number | null }>,
      });
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
