import { FINALIDADES_OPCIONALES } from '../../../../../packages/contracts/src/clientes.js';
import type {
  Consentimiento,
  ConsentimientoCambio,
} from '../../../../../packages/contracts/src/clientes.js';
import type { TransactionalDb } from '../../../../../packages/contracts/src/db.js';
import { POLITICA_VERSION } from './personas.repository.js';

// FR-013: cada cambio de un consentimiento queda como un registro nuevo con su fecha; el vigente es
// el último. La política de privacidad se muestra, pero no se retira aquí: para eso se elimina la
// cuenta.

export type FinalidadOpcional = (typeof FINALIDADES_OPCIONALES)[number];

const POLITICA = 'politica_privacidad';

export const esOpcional = (value: string): value is FinalidadOpcional =>
  (FINALIDADES_OPCIONALES as readonly string[]).includes(value);

export class ConsentsService {
  constructor(private readonly db: TransactionalDb) {}

  /** Del más antiguo al más reciente. */
  async history(personaId: string): Promise<ConsentimientoCambio[]> {
    const { rows } = await this.db.query<{
      finalidad: string;
      estado: ConsentimientoCambio['estado'];
      version_politica: string;
      cambiado_en: Date;
    }>(
      `SELECT finalidad, estado, version_politica, cambiado_en FROM customers.consentimiento
        WHERE persona_id = $1 ORDER BY cambiado_en, id`,
      [personaId],
    );
    return rows.map((row) => ({
      finalidad: row.finalidad,
      estado: row.estado,
      versionPolitica: row.version_politica,
      cambiadoEn: row.cambiado_en.toISOString(),
    }));
  }

  /** El estado vigente de cada finalidad; una opcional sin registro cuenta como no otorgada. */
  async current(
    personaId: string,
  ): Promise<{ consentimientos: Consentimiento[]; historial: ConsentimientoCambio[] }> {
    const historial = await this.history(personaId);
    const consentimientos = [POLITICA, ...FINALIDADES_OPCIONALES].map((finalidad) => {
      const last = historial.findLast((change) => change.finalidad === finalidad);
      return {
        finalidad,
        opcional: esOpcional(finalidad),
        estado: last?.estado ?? ('retirado' as const),
        cambiadoEn: last?.cambiadoEn ?? null,
      };
    });
    return { consentimientos, historial };
  }

  /** Registra el cambio solo si de verdad cambia algo. */
  async set(
    personaId: string,
    finalidad: FinalidadOpcional,
    estado: ConsentimientoCambio['estado'],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Dos cambios simultáneos de la misma persona se ponen en fila.
      await tx.query('SELECT 1 FROM customers.persona WHERE id = $1 FOR UPDATE', [personaId]);
      const { rows } = await tx.query<{ estado: string }>(
        `SELECT estado FROM customers.consentimiento
          WHERE persona_id = $1 AND finalidad = $2 ORDER BY cambiado_en DESC, id DESC LIMIT 1`,
        [personaId, finalidad],
      );
      if ((rows[0]?.estado ?? 'retirado') === estado) return;
      await tx.query(
        `INSERT INTO customers.consentimiento
           (persona_id, finalidad, estado, version_politica, cambiado_en)
         VALUES ($1, $2, $3, $4, clock_timestamp())`,
        [personaId, finalidad, estado, POLITICA_VERSION],
      );
    });
  }
}
